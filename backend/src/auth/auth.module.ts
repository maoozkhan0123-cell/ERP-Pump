import { Body, Controller, Get, Injectable, Module, Post, Req, Res, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ApiTags } from '@nestjs/swagger';
import * as bcrypt from 'bcryptjs';
import { Request, Response } from 'express';
import { z } from 'zod';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../core/audit.service';
import { AuthUser, CurrentUser, NoStation, Public } from '../common/auth.decorators';
import { ZodPipe } from '../common/zod.pipe';

const loginSchema = z.object({ username: z.string().min(1), password: z.string().min(1) });

const ACCESS_TTL = 60 * 60 * 8; // 8 h (a full shift)
const REFRESH_TTL = 60 * 60 * 24 * 14; // 14 days

@Injectable()
export class AuthService {
  constructor(private prisma: PrismaService, private jwt: JwtService, private audit: AuditService) {}

  async issue(res: Response, user: { id: string; tokenVersion: number }) {
    const access = await this.jwt.signAsync({ sub: user.id, tv: user.tokenVersion }, { secret: process.env.JWT_SECRET, expiresIn: ACCESS_TTL });
    const refresh = await this.jwt.signAsync({ sub: user.id, tv: user.tokenVersion }, { secret: process.env.JWT_REFRESH_SECRET, expiresIn: REFRESH_TTL });
    const base = { httpOnly: true, sameSite: 'lax' as const, secure: process.env.COOKIE_SECURE === 'true', path: '/' };
    res.cookie('access_token', access, { ...base, maxAge: ACCESS_TTL * 1000 });
    res.cookie('refresh_token', refresh, { ...base, maxAge: REFRESH_TTL * 1000, path: '/api/auth' });
    return access;
  }

  profile(userId: string) {
    return this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: {
        id: true, username: true, name: true, role: true,
        stations: { select: { permissions: true, station: { select: { id: true, code: true, name: true, address: true, phone: true } } } },
      },
    });
  }
}

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private svc: AuthService, private prisma: PrismaService, private jwt: JwtService, private audit: AuditService) {}

  @Public()
  @Post('login')
  async login(@Body(new ZodPipe(loginSchema)) body: z.infer<typeof loginSchema>, @Res({ passthrough: true }) res: Response, @Req() req: Request) {
    const user = await this.prisma.user.findUnique({ where: { username: body.username.toLowerCase() } });
    if (!user || !user.active || !(await bcrypt.compare(body.password, user.passwordHash))) throw new UnauthorizedException('Invalid username or password');
    const accessToken = await this.svc.issue(res, user);
    await this.audit.log(null, { user: { id: user.id } as AuthUser, ip: req.ip }, 'LOGIN', 'User', user.id);
    return { accessToken, user: await this.svc.profile(user.id) };
  }

  @Public()
  @Post('refresh')
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const token = req.cookies?.refresh_token;
    if (!token) throw new UnauthorizedException('No refresh token');
    let payload: any;
    try {
      payload = await this.jwt.verifyAsync(token, { secret: process.env.JWT_REFRESH_SECRET });
    } catch {
      throw new UnauthorizedException('Refresh token expired');
    }
    const user = await this.prisma.user.findUnique({ where: { id: payload.sub } });
    if (!user || !user.active || user.tokenVersion !== payload.tv) throw new UnauthorizedException('Session revoked');
    const accessToken = await this.svc.issue(res, user);
    return { accessToken };
  }

  @NoStation()
  @Post('logout')
  async logout(@CurrentUser() u: AuthUser, @Res({ passthrough: true }) res: Response) {
    // bump token version → all existing tokens of this user become invalid
    await this.prisma.user.update({ where: { id: u.id }, data: { tokenVersion: { increment: 1 } } });
    res.clearCookie('access_token', { path: '/' });
    res.clearCookie('refresh_token', { path: '/api/auth' });
    return { ok: true };
  }

  @NoStation()
  @Get('me')
  me(@CurrentUser() u: AuthUser) {
    return this.svc.profile(u.id);
  }
}

@Module({ controllers: [AuthController], providers: [AuthService], exports: [AuthService] })
export class AuthModule {}
