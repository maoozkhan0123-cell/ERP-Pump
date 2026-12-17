import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { IS_PUBLIC, NO_STATION, PERMISSION, ROLES } from './auth.decorators';

/** Role defaults when a UserStation has no explicit permission JSON. */
const ROLE_DEFAULTS: Record<Role, string[]> = {
  ADMIN: ['view', 'add', 'edit', 'delete', 'print'],
  MANAGER: ['view', 'add', 'edit', 'delete', 'print'],
  ACCOUNTANT: ['view', 'add', 'edit', 'print'],
  OPERATOR: ['view', 'add'],
};
/** Modules an OPERATOR may touch (shift data entry only). */
const OPERATOR_MODULES = new Set(['shifts', 'meterReading', 'tankDip', 'creditSales', 'collections', 'lubeSales', 'denomination', 'masters']);

/**
 * Global guard: JWT → station access → role → module permission.
 * The station comes from the X-Station-Id header; a user without access gets 403.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private reflector: Reflector, private jwt: JwtService, private prisma: PrismaService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const handlers = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, handlers)) return true;

    const req = ctx.switchToHttp().getRequest();
    const header: string | undefined = req.headers.authorization;
    const token = req.cookies?.access_token || (header?.startsWith('Bearer ') ? header.slice(7) : undefined);
    if (!token) throw new UnauthorizedException('Not logged in');

    let payload: any;
    try {
      payload = await this.jwt.verifyAsync(token, { secret: process.env.JWT_SECRET });
    } catch {
      throw new UnauthorizedException('Session expired');
    }
    const user = await this.prisma.user.findUnique({ where: { id: payload.sub } });
    if (!user || !user.active || user.tokenVersion !== payload.tv) throw new UnauthorizedException('Session revoked');
    req.user = { id: user.id, username: user.username, name: user.name, role: user.role };

    const roles = this.reflector.getAllAndOverride<Role[]>(ROLES, handlers);
    if (roles?.length && !roles.includes(user.role)) throw new ForbiddenException('Insufficient role');

    if (this.reflector.getAllAndOverride<boolean>(NO_STATION, handlers)) return true;

    const stationId = (req.headers['x-station-id'] as string) || (req.query?.stationId as string);
    if (!stationId) throw new ForbiddenException('No station selected (X-Station-Id header)');
    const access = await this.prisma.userStation.findUnique({ where: { userId_stationId: { userId: user.id, stationId } } });
    if (!access) throw new ForbiddenException('No access to this station');
    req.stationId = stationId;

    const perm = this.reflector.getAllAndOverride<{ module: string; action: string }>(PERMISSION, handlers);
    if (perm && user.role !== 'ADMIN') {
      if (user.role === 'OPERATOR' && !OPERATOR_MODULES.has(perm.module)) throw new ForbiddenException('Operators cannot access this module');
      const custom = (access.permissions as Record<string, string[]> | null)?.[perm.module];
      const allowed = custom ?? ROLE_DEFAULTS[user.role];
      if (!allowed.includes(perm.action)) throw new ForbiddenException(`No ${perm.action} permission on ${perm.module}`);
    }
    return true;
  }
}
