import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

@Injectable()
export class RedisService implements OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private readonly client: Redis;

  constructor(private readonly config: ConfigService) {
    const url = this.config.get<string>('REDIS_URL') || 'redis://localhost:6379';
    this.client = new Redis(url, {
      lazyConnect: true,
      maxRetriesPerRequest: 2,
    });
    this.client.on('error', (err) => {
      this.logger.warn(`Redis connection warning: ${err.message}`);
    });
  }

  async setRefreshToken(jti: string, userId: string, ttlSeconds: number): Promise<void> {
    await this.client.set(`auth:refresh:${jti}`, userId, 'EX', ttlSeconds);
  }

  async getRefreshTokenUser(jti: string): Promise<string | null> {
    return this.client.get(`auth:refresh:${jti}`);
  }

  async consumeRefreshToken(jti: string): Promise<string | null> {
    return this.client.getdel(`auth:refresh:${jti}`);
  }

  async revokeRefreshToken(jti: string): Promise<void> {
    await this.client.del(`auth:refresh:${jti}`);
  }

  async getJson<T>(key: string): Promise<T | null> {
    try {
      const raw = await this.client.get(key);
      return raw ? (JSON.parse(raw) as T) : null;
    } catch (err) {
      this.logger.warn(`Failed to read cache key ${key}: ${(err as Error).message}`);
      return null;
    }
  }

  async setJson(key: string, value: unknown, ttlSeconds: number): Promise<void> {
    try {
      await this.client.set(key, JSON.stringify(value), 'EX', ttlSeconds);
    } catch (err) {
      this.logger.warn(`Failed to write cache key ${key}: ${(err as Error).message}`);
    }
  }

  async delCacheKeys(...keys: string[]): Promise<void> {
    if (keys.length === 0) return;
    try {
      await this.client.del(...keys);
    } catch (err) {
      this.logger.warn(`Failed to invalidate cache keys: ${(err as Error).message}`);
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.client.quit();
  }
}
