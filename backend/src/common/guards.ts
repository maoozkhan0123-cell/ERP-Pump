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
    if (this.reflector.getAllAndOverride<boolean>(NO_STATION, handlers)) {
      if (roles?.length && !roles.includes(user.role)) throw new ForbiddenException('Insufficient role');
      return true;
    }

    const stationId = (req.headers['x-station-id'] as string) || (req.query?.stationId as string);
    if (!stationId) throw new ForbiddenException('No station selected (X-Station-Id header)');
    const access = await this.prisma.userStation.findUnique({
      where: { userId_stationId: { userId: user.id, stationId } },
      include: { station: { select: { active: true, branch: { select: { id: true, companyId: true, active: true, company: { select: { active: true, businessType: true, enabledModules: true } } } } } } },
    });
    if (!access) throw new ForbiddenException('No access to this station');
    if (!access.station.active) throw new ForbiddenException('Station is inactive');
    // Legacy stations are deliberately unmapped until their legal owner is confirmed.
    // Once mapped, both company and branch grants become mandatory.
    const branch = access.station.branch;
    let role = user.role;
    let companyPermissions: Record<string, string[]> | null = null;
    let branchPermissions: Record<string, string[]> | null = null;
    if (branch) {
      if (!branch.active || !branch.company.active || branch.company.businessType !== 'PETROL_PUMP')
        throw new ForbiddenException('Station is not an active pump branch');
      const [companyGrant, branchGrant] = await Promise.all([
        this.prisma.companyMembership.findUnique({ where: { companyId_userId: { companyId: branch.companyId, userId: user.id } } }),
        this.prisma.branchMembership.findUnique({ where: { branchId_userId: { branchId: branch.id, userId: user.id } } }),
      ]);
      if (!companyGrant || !branchGrant) throw new ForbiddenException('No access to this company branch');
      if (!branch.company.enabledModules.includes('fuel')) throw new ForbiddenException('Fuel operations are disabled for this company');
      role = companyGrant.role;
      companyPermissions = companyGrant.permissions as Record<string, string[]> | null;
      branchPermissions = branchGrant.permissions as Record<string, string[]> | null;
      req.companyId = branch.companyId;
      req.branchId = branch.id;
    }
    req.stationId = stationId;
    req.user.role = role;
    if (roles?.length && !roles.includes(role)) throw new ForbiddenException('Insufficient role');

    const perm = this.reflector.getAllAndOverride<{ module: string; action: string }>(PERMISSION, handlers);
    if (perm && role !== 'ADMIN') {
      if (role === 'OPERATOR' && !OPERATOR_MODULES.has(perm.module)) throw new ForbiddenException('Operators cannot access this module');
      const custom = branchPermissions?.[perm.module] ?? companyPermissions?.[perm.module] ?? (access.permissions as Record<string, string[]> | null)?.[perm.module];
      const allowed = custom ?? ROLE_DEFAULTS[role];
      if (!allowed.includes(perm.action)) throw new ForbiddenException(`No ${perm.action} permission on ${perm.module}`);
    }
    return true;
  }
}
