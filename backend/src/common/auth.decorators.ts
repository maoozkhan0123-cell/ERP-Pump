import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import { Role } from '@prisma/client';

export interface AuthUser {
  id: string;
  username: string;
  name: string;
  role: Role;
}

/** Request context available to every handler. */
export interface Ctx {
  user: AuthUser;
  stationId: string;
  ip?: string;
}

export const IS_PUBLIC = 'isPublic';
export const Public = () => SetMetadata(IS_PUBLIC, true);

export const NO_STATION = 'noStation';
/** Endpoint doesn't need an X-Station-Id header (e.g. station list, auth/me). */
export const NoStation = () => SetMetadata(NO_STATION, true);

export const ROLES = 'roles';
export const Roles = (...roles: Role[]) => SetMetadata(ROLES, roles);

export const PERMISSION = 'permission';
/** Module-level permission, e.g. @Perm('creditSales', 'add'). */
export const Perm = (module: string, action: 'view' | 'add' | 'edit' | 'delete' | 'print') =>
  SetMetadata(PERMISSION, { module, action });

export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser => ctx.switchToHttp().getRequest().user);

/** The selected station (validated by StationGuard). */
export const StationId = createParamDecorator((_: unknown, ctx: ExecutionContext): string => ctx.switchToHttp().getRequest().stationId);

/** Full context: user + station + ip. */
export const ReqCtx = createParamDecorator((_: unknown, ctx: ExecutionContext): Ctx => {
  const req = ctx.switchToHttp().getRequest();
  return { user: req.user, stationId: req.stationId, ip: req.ip };
});
