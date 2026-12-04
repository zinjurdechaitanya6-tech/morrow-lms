import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

const DEV_ACCESS_FALLBACK = 'dev_only_jwt_access_secret_not_for_production';
const DEV_REFRESH_FALLBACK = 'dev_only_jwt_refresh_secret_not_for_production';
const logger = new Logger('JwtConfig');

function isPlaceholderOrWeak(secret: string | undefined): boolean {
  if (!secret || secret.trim().length < 16) {
    return true;
  }
  const normalized = secret.trim().toLowerCase();
  return (
    normalized.startsWith('change_me') ||
    normalized.startsWith('dev_') ||
    normalized.includes('placeholder')
  );
}

export function resolveJwtSecret(
  config: ConfigService,
  key: 'JWT_ACCESS_SECRET' | 'JWT_REFRESH_SECRET',
): string {
  const nodeEnv = (config.get<string>('NODE_ENV') || 'development').toLowerCase();
  const value = config.get<string>(key)?.trim();

  if (nodeEnv === 'production') {
    if (isPlaceholderOrWeak(value)) {
      throw new Error(
        `${key} must be set to a non-placeholder secret (>= 16 chars) when NODE_ENV=production.`,
      );
    }
    return value!;
  }

  if (value && value.length > 0) {
    return value;
  }

  logger.warn(`${key} is not set; using development-only fallback secret.`);
  return key === 'JWT_ACCESS_SECRET' ? DEV_ACCESS_FALLBACK : DEV_REFRESH_FALLBACK;
}
