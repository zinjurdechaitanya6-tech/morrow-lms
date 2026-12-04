import { randomUUID } from 'crypto';
import { ConflictException, Injectable, OnModuleInit, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService, JwtSignOptions } from '@nestjs/jwt';
import { Role } from '@prisma/client';
import { hashPassword, verifyPassword } from '../common/utils/password.util';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { LoginDto, RegisterDto } from './dto/auth.dto';
import { resolveJwtSecret } from './jwt-secrets.util';

interface RefreshTokenPayload {
  sub: string;
  jti: string;
  type: 'refresh';
}

const REFRESH_TTL_SECONDS = 7 * 24 * 60 * 60;

@Injectable()
export class AuthService implements OnModuleInit {
  private accessSecret!: string;
  private refreshSecret!: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) {}

  onModuleInit(): void {
    this.accessSecret = resolveJwtSecret(this.config, 'JWT_ACCESS_SECRET');
    this.refreshSecret = resolveJwtSecret(this.config, 'JWT_REFRESH_SECRET');
  }

  async register(dto: RegisterDto) {
    const email = dto.email.toLowerCase().trim();
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new ConflictException('An account with this email already exists');
    }

    const passwordHash = await hashPassword(dto.password);
    const user = await this.prisma.user.create({
      data: {
        email,
        passwordHash,
        name: dto.name.trim(),
        role: dto.role === 'INSTRUCTOR' ? Role.INSTRUCTOR : Role.STUDENT,
        interests: dto.interests ?? [],
      },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        interests: true,
        createdAt: true,
      },
    });

    const tokens = await this.issueTokenPair(user.id, user.email, user.role);
    return { user, ...tokens };
  }

  async login(dto: LoginDto) {
    const email = dto.email.toLowerCase().trim();
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const valid = await verifyPassword(dto.password, user.passwordHash);
    if (!valid) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const tokens = await this.issueTokenPair(user.id, user.email, user.role);
    return {
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        interests: user.interests,
        createdAt: user.createdAt,
      },
      ...tokens,
    };
  }

  async refresh(refreshToken: string) {
    const payload = await this.verifyRefreshToken(refreshToken);
    const storedUserId = await this.redis.consumeRefreshToken(payload.jti);
    if (!storedUserId || storedUserId !== payload.sub) {
      throw new UnauthorizedException('Refresh token has been revoked or expired');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      select: { id: true, email: true, role: true },
    });
    if (!user) {
      throw new UnauthorizedException('User not found');
    }

    return this.issueTokenPair(user.id, user.email, user.role);
  }

  async logout(refreshToken: string): Promise<void> {
    try {
      const payload = await this.verifyRefreshToken(refreshToken);
      await this.redis.revokeRefreshToken(payload.jti);
    } catch {
      // Logout is idempotent; invalid/expired tokens still succeed.
    }
  }

  async getMe(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        bio: true,
        headline: true,
        interests: true,
        createdAt: true,
        skills: {
          include: { skill: true },
          orderBy: { acquiredAt: 'desc' },
        },
      },
    });
    if (!user) {
      throw new UnauthorizedException('User not found');
    }
    return {
      ...user,
      skills: user.skills.map((us) => ({
        id: us.skill.id,
        slug: us.skill.slug,
        name: us.skill.name,
        source: us.source,
        proficiency: us.proficiency,
        acquiredAt: us.acquiredAt,
      })),
    };
  }

  private async issueTokenPair(userId: string, email: string, role: Role) {
    const accessSecret = this.accessSecret ?? resolveJwtSecret(this.config, 'JWT_ACCESS_SECRET');
    const refreshSecret = this.refreshSecret ?? resolveJwtSecret(this.config, 'JWT_REFRESH_SECRET');
    const accessExpiresIn = this.config.get<string>('JWT_ACCESS_EXPIRES_IN') || '15m';
    const refreshExpiresIn = this.config.get<string>('JWT_REFRESH_EXPIRES_IN') || '7d';

    const jti = randomUUID();
    const [accessToken, refreshToken] = await Promise.all([
      this.jwt.signAsync(
        { sub: userId, email, role },
        {
          secret: accessSecret,
          expiresIn: accessExpiresIn as JwtSignOptions['expiresIn'],
        },
      ),
      this.jwt.signAsync(
        { sub: userId, jti, type: 'refresh' },
        {
          secret: refreshSecret,
          expiresIn: refreshExpiresIn as JwtSignOptions['expiresIn'],
        },
      ),
    ]);

    await this.redis.setRefreshToken(jti, userId, REFRESH_TTL_SECONDS);
    return { accessToken, refreshToken };
  }

  private async verifyRefreshToken(token: string): Promise<RefreshTokenPayload> {
    const refreshSecret = this.refreshSecret ?? resolveJwtSecret(this.config, 'JWT_REFRESH_SECRET');
    try {
      const payload = await this.jwt.verifyAsync<RefreshTokenPayload>(token, {
        secret: refreshSecret,
      });
      if (payload.type !== 'refresh' || !payload.jti || !payload.sub) {
        throw new UnauthorizedException('Invalid refresh token');
      }
      return payload;
    } catch {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }
  }
}
