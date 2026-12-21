import { Body, Controller, Get, Injectable, Module, Param, Patch, Post, Put, Delete, BadRequestException, ForbiddenException, ConflictException } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import * as bcrypt from 'bcryptjs';
import { z } from 'zod';
import { PrismaService } from '../prisma/prisma.service';
import { AccountsSetupService } from '../core/accounts-setup.service';
import { AuditService } from '../core/audit.service';
import { CurrentUser, AuthUser, NoStation, Roles, ReqCtx, Ctx, StationId } from '../common/auth.decorators';
import { ZodPipe, zDec } from '../common/zod.pipe';
import { AuthModule, AuthService } from '../auth/auth.module';

const stationSchema = z.object({
  code: z.string().trim().min(1).max(20),
  name: z.string().trim().min(1),
  address: z.string().trim().optional().nullable(),
  phone: z.string().trim().optional().nullable(),
  ntn: z.string().trim().optional().nullable(),
});

const settingsSchema = z.object({
  shortExcessMode: z.enum(['SHORT_EXCESS_ACCOUNT', 'NOZZLE_MAN_ACCOUNT']).optional(),
  creditLimitMode: z.enum(['WARN', 'BLOCK']).optional(),
  dipFrequency: z.enum(['PER_SHIFT', 'PER_DAY']).optional(),
  dipTolerancePct: zDec.optional(),
  postDipVariance: z.boolean().optional(),
  name: z.string().trim().min(1).optional(),
  address: z.string().trim().optional().nullable(),
  phone: z.string().trim().optional().nullable(),
  ntn: z.string().trim().optional().nullable(),
});

const userSchema = z.object({
  username: z.string().trim().min(3).transform((s) => s.toLowerCase()),
  name: z.string().trim().min(1),
  password: z.string().min(6).optional(),
  role: z.enum(['ADMIN', 'MANAGER', 'ACCOUNTANT', 'OPERATOR']),
  active: z.boolean().default(true),
  stationIds: z.array(z.string().uuid()).default([]),
});

@Injectable()
export class StationsService {
  constructor(private prisma: PrismaService, private setup: AccountsSetupService, private audit: AuditService) {}

  /** Create a station with its chart of accounts, shift templates and grant access to all admins. */
  async create(data: z.infer<typeof stationSchema>, ctx: Partial<Ctx>) {
    return this.prisma.tx(async (tx) => {
      if (await tx.workspace.count()) throw new ConflictException('Add pump branches through the business workspace');
      if (await tx.station.findUnique({ where: { code: data.code } })) throw new BadRequestException('Station code already exists');
      const st = await tx.station.create({ data });
      await this.setup.seedStation(tx, st.id);
      await this.setup.seedShiftTemplates(tx, st.id);
      const admins = await tx.user.findMany({ where: { role: 'ADMIN' }, select: { id: true } });
      for (const a of admins) await tx.userStation.upsert({ where: { userId_stationId: { userId: a.id, stationId: st.id } }, update: {}, create: { userId: a.id, stationId: st.id } });
      if (ctx.user && !admins.find((a) => a.id === ctx.user!.id)) await tx.userStation.create({ data: { userId: ctx.user.id, stationId: st.id } });
      await this.audit.log(tx, { ...ctx, stationId: st.id }, 'CREATE', 'Station', st.id, null, st);
      return st;
    });
  }
}

@ApiTags('stations')
@Controller('stations')
export class StationsController {
  constructor(private prisma: PrismaService, private svc: StationsService, private audit: AuditService, private auth: AuthService) {}

  /** Stations the current user can access (station picker). */
  @NoStation()
  @Get()
  async mine(@CurrentUser() u: AuthUser) {
    const profile = await this.auth.profile(u.id);
    return profile.stations.map((entry) => entry.station).sort((a, b) => a.name.localeCompare(b.name));
  }

  @NoStation()
  @Roles('ADMIN')
  @Post()
  create(@Body(new ZodPipe(stationSchema)) body: z.infer<typeof stationSchema>, @ReqCtx() ctx: Ctx) {
    return this.svc.create(body, ctx);
  }

  /** Current station details + settings. */
  @Get('current')
  current(@StationId() stationId: string) {
    return this.prisma.station.findUniqueOrThrow({ where: { id: stationId } });
  }

  @Roles('ADMIN', 'MANAGER')
  @Patch('current/settings')
  async settings(@StationId() stationId: string, @Body(new ZodPipe(settingsSchema)) body: z.infer<typeof settingsSchema>, @ReqCtx() ctx: Ctx) {
    const before = await this.prisma.station.findUniqueOrThrow({ where: { id: stationId } });
    const after = await this.prisma.station.update({ where: { id: stationId }, data: body });
    await this.audit.log(null, ctx, 'UPDATE', 'Station', stationId, before, after);
    return after;
  }
}

@ApiTags('users')
@Controller('users')
export class UsersController {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  private async legacyUser(id: string) {
    if (await this.prisma.companyMembership.count({ where: { userId: id } }))
      throw new ForbiddenException('Manage this user within their business');
  }

  private async legacyStations(ids: string[]) {
    const rows = await this.prisma.station.findMany({ where: { id: { in: ids }, branchId: null }, select: { id: true } });
    if (rows.length !== new Set(ids).size) throw new ForbiddenException('Manage company branches within their business');
  }

  @NoStation()
  @Roles('ADMIN')
  @Get()
  async list() {
    return this.prisma.user.findMany({
      where: { companyMemberships: { none: {} } },
      orderBy: { username: 'asc' },
      select: { id: true, username: true, name: true, role: true, active: true, stations: { select: { stationId: true, permissions: true } } },
    });
  }

  @NoStation()
  @Roles('ADMIN')
  @Post()
  async create(@Body(new ZodPipe(userSchema)) b: z.infer<typeof userSchema>, @ReqCtx() ctx: Ctx) {
    await this.legacyStations(b.stationIds);
    if (!b.password) throw new BadRequestException('Password is required');
    if (await this.prisma.user.findUnique({ where: { username: b.username } })) throw new BadRequestException('Username already exists');
    const u = await this.prisma.user.create({
      data: {
        username: b.username, name: b.name, role: b.role, active: b.active, passwordHash: await bcrypt.hash(b.password, 10),
        stations: { create: b.stationIds.map((stationId) => ({ stationId })) },
      },
    });
    await this.audit.log(null, ctx, 'CREATE', 'User', u.id, null, { username: u.username, role: u.role, stationIds: b.stationIds });
    return { id: u.id };
  }

  @NoStation()
  @Roles('ADMIN')
  @Put(':id')
  async update(@Param('id') id: string, @Body(new ZodPipe(userSchema)) b: z.infer<typeof userSchema>, @ReqCtx() ctx: Ctx) {
    await this.legacyUser(id);
    await this.legacyStations(b.stationIds);
    const before = await this.prisma.user.findUniqueOrThrow({ where: { id }, include: { stations: true } });
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id },
        data: {
          username: b.username, name: b.name, role: b.role, active: b.active,
          ...(b.password ? { passwordHash: await bcrypt.hash(b.password, 10), tokenVersion: { increment: 1 } } : {}),
        },
      });
      await tx.userStation.deleteMany({ where: { userId: id, stationId: { notIn: b.stationIds } } });
      for (const stationId of b.stationIds) await tx.userStation.upsert({ where: { userId_stationId: { userId: id, stationId } }, update: {}, create: { userId: id, stationId } });
    });
    await this.audit.log(null, ctx, 'UPDATE', 'User', id, { username: before.username, role: before.role, stationIds: before.stations.map((s) => s.stationId) }, { username: b.username, role: b.role, stationIds: b.stationIds });
    return { ok: true };
  }

  @NoStation()
  @Roles('ADMIN')
  @Put(':id/permissions/:stationId')
  async permissions(@Param('id') id: string, @Param('stationId') stationId: string, @Body() body: Record<string, string[]>, @ReqCtx() ctx: Ctx) {
    await this.legacyUser(id);
    await this.legacyStations([stationId]);
    const r = await this.prisma.userStation.update({ where: { userId_stationId: { userId: id, stationId } }, data: { permissions: body } });
    await this.audit.log(null, { ...ctx, stationId }, 'UPDATE', 'UserPermissions', id, null, body);
    return r;
  }

  @NoStation()
  @Roles('ADMIN')
  @Delete(':id')
  async deactivate(@Param('id') id: string, @ReqCtx() ctx: Ctx) {
    await this.legacyUser(id);
    if (id === ctx.user.id) throw new ForbiddenException('You cannot deactivate yourself');
    await this.prisma.user.update({ where: { id }, data: { active: false, tokenVersion: { increment: 1 } } });
    await this.audit.log(null, ctx, 'DELETE', 'User', id);
    return { ok: true };
  }
}

@Module({ imports: [AuthModule], controllers: [StationsController, UsersController], providers: [StationsService], exports: [StationsService] })
export class StationsModule {}
