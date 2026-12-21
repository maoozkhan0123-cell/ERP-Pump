import { BadRequestException, Body, Controller, ForbiddenException, Get, Injectable, Module, Param, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../core/audit.service';
import { AccountsSetupService } from '../core/accounts-setup.service';
import { AuthUser, CurrentUser, NoStation, ReqCtx, Ctx } from '../common/auth.decorators';
import { ZodPipe } from '../common/zod.pipe';
import { BUSINESS_PROFILES, DEFAULT_MODULES, MODULES, validatedModules } from './module-registry';
import { BusinessErpService } from './business-erp.service';
import { BusinessErpController } from './business-erp.controller';

const workspaceBody = z.object({ name: z.string().trim().min(2).max(120) });
const branchBody = z.object({
  code: z.string().trim().min(2).max(20).regex(/^[A-Za-z0-9_-]+$/),
  name: z.string().trim().min(2).max(120),
  address: z.string().trim().max(500).optional(),
  phone: z.string().trim().max(50).optional(),
});
const companyBody = z.object({
  workspaceId: z.string().uuid(),
  businessType: z.enum(['PETROL_PUMP', 'AUTO_PARTS', 'CONTRACTOR', 'ASPHALT_PLANT', 'RETAIL', 'WHOLESALE', 'SERVICES']),
  name: z.string().trim().min(2).max(120),
  legalName: z.string().trim().min(2).max(160),
  registrationNo: z.string().trim().max(80).optional(),
  taxRegistrationNo: z.string().trim().max(80).optional(),
  address: z.string().trim().max(500).optional(),
  phone: z.string().trim().max(50).optional(),
  email: z.string().trim().email().optional(),
  currency: z.string().regex(/^[A-Z]{3}$/).default('PKR'),
  timezone: z.string().trim().min(3).max(80).default('Asia/Karachi'),
  fiscalStartMonth: z.number().int().min(1).max(12).default(7),
  enabledModules: z.array(z.string()).optional(),
  branch: branchBody,
});
const staffBody = z.object({
  username: z.string().trim().min(3).max(80).transform((value) => value.toLowerCase()),
  name: z.string().trim().min(2).max(120),
  password: z.string().min(8).max(128),
  role: z.enum(['ADMIN', 'MANAGER', 'ACCOUNTANT', 'OPERATOR']),
  branchIds: z.array(z.string().uuid()).min(1),
});

@Injectable()
export class OrganizationsService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private setup: AccountsSetupService,
    private businessErp: BusinessErpService,
  ) {}

  async requireCompany(userId: string, companyId: string) {
    const membership = await this.prisma.companyMembership.findUnique({
      where: { companyId_userId: { companyId, userId } },
      include: { company: { include: { workspace: true } } },
    });
    if (!membership || !membership.company.active) throw new ForbiddenException('No access to this company');
    return membership;
  }

  async createWorkspace(body: z.infer<typeof workspaceBody>, ctx: Ctx) {
    return this.prisma.tx(async (tx) => {
      const row = await tx.workspace.create({ data: { name: body.name, ownerId: ctx.user.id } });
      await this.audit.log(tx, ctx, 'CREATE', 'Workspace', row.id, null, { name: row.name });
      return row;
    });
  }

  async createCompany(body: z.infer<typeof companyBody>, ctx: Ctx) {
    const workspace = await this.prisma.workspace.findUnique({ where: { id: body.workspaceId } });
    if (!workspace || workspace.ownerId !== ctx.user.id) throw new ForbiddenException('Only the workspace owner can add a business');
    let modules: string[];
    try { modules = validatedModules(body.businessType, body.enabledModules); }
    catch (e) { throw new BadRequestException((e as Error).message); }
    try { new Intl.DateTimeFormat('en', { timeZone: body.timezone }); }
    catch { throw new BadRequestException('Invalid timezone'); }
    return this.prisma.tx(async (tx) => {
      const company = await tx.company.create({ data: {
        workspaceId: body.workspaceId, businessType: body.businessType,
        name: body.name, legalName: body.legalName, registrationNo: body.registrationNo,
        taxRegistrationNo: body.taxRegistrationNo, address: body.address,
        phone: body.phone, email: body.email, currency: body.currency,
        timezone: body.timezone, fiscalStartMonth: body.fiscalStartMonth,
        enabledModules: modules,
      } });
      const branch = await tx.branch.create({ data: { companyId: company.id, ...body.branch } });
      await tx.companyMembership.create({ data: { companyId: company.id, userId: ctx.user.id, role: 'ADMIN' } });
      await tx.branchMembership.create({ data: { branchId: branch.id, userId: ctx.user.id } });
      await this.businessErp.seedCompanyAccounts(tx, company.id, company.businessType);
      if (company.businessType === 'PETROL_PUMP') {
        const stationCode = `${company.id.slice(0, 8)}-${branch.code}`;
        const station = await tx.station.create({ data: {
          code: stationCode, name: branch.name, address: branch.address,
          phone: branch.phone, branchId: branch.id,
        } });
        await this.setup.seedStation(tx, station.id);
        await this.setup.seedShiftTemplates(tx, station.id);
        await tx.userStation.create({ data: { userId: ctx.user.id, stationId: station.id } });
      }
      await this.audit.log(tx, ctx, 'CREATE', 'Company', company.id, null, {
        workspaceId: company.workspaceId, name: company.name, businessType: company.businessType, branchId: branch.id,
      });
      return { ...company, branches: [branch] };
    });
  }

  async createBranch(companyId: string, body: z.infer<typeof branchBody>, ctx: Ctx) {
    const grant = await this.requireCompany(ctx.user.id, companyId);
    if (!['ADMIN', 'MANAGER'].includes(grant.role)) throw new ForbiddenException('Company administrator access required');
    return this.prisma.tx(async (tx) => {
      const branch = await tx.branch.create({ data: { companyId, ...body } });
      await tx.branchMembership.create({ data: { branchId: branch.id, userId: ctx.user.id } });
      if (grant.company.businessType === 'PETROL_PUMP') {
        const station = await tx.station.create({ data: {
          code: `${companyId.slice(0, 8)}-${branch.code}`, name: branch.name,
          address: branch.address, phone: branch.phone, branchId: branch.id,
        } });
        await this.setup.seedStation(tx, station.id);
        await this.setup.seedShiftTemplates(tx, station.id);
        await tx.userStation.create({ data: { userId: ctx.user.id, stationId: station.id } });
      }
      await this.audit.log(tx, ctx, 'CREATE', 'Branch', branch.id, null, { companyId, name: branch.name });
      return branch;
    });
  }

  async createStaff(companyId: string, body: z.infer<typeof staffBody>, ctx: Ctx) {
    const grant = await this.requireCompany(ctx.user.id, companyId);
    if (grant.role !== 'ADMIN') throw new ForbiddenException('Company administrator access required');
    const uniqueIds = [...new Set(body.branchIds)];
    const branches = await this.prisma.branch.findMany({
      where: { companyId, id: { in: uniqueIds }, active: true },
      include: { station: { select: { id: true } } },
    });
    if (branches.length !== uniqueIds.length) throw new BadRequestException('Every branch must belong to this company');
    return this.prisma.tx(async (tx) => {
      if (await tx.user.findUnique({ where: { username: body.username } })) throw new BadRequestException('Username already exists');
      const user = await tx.user.create({ data: {
        username: body.username, name: body.name, passwordHash: await bcrypt.hash(body.password, 12),
        role: 'OPERATOR',
      } });
      await tx.companyMembership.create({ data: { companyId, userId: user.id, role: body.role } });
      for (const branch of branches) {
        await tx.branchMembership.create({ data: { branchId: branch.id, userId: user.id } });
        if (branch.station) await tx.userStation.create({ data: { stationId: branch.station.id, userId: user.id } });
      }
      await this.audit.log(tx, ctx, 'CREATE', 'CompanyStaff', user.id, null, {
        companyId, username: user.username, role: body.role, branchIds: uniqueIds,
      });
      return { id: user.id, username: user.username, name: user.name, role: body.role, branchIds: uniqueIds };
    });
  }

  async list(userId: string) {
    const memberships = await this.prisma.companyMembership.findMany({
      where: { userId, company: { active: true } },
      include: { company: { include: { workspace: { select: { id: true, name: true } }, branches: { where: { active: true }, include: { station: { select: { id: true, code: true, name: true } } } } } } },
      orderBy: { company: { name: 'asc' } },
    });
    const grants = await this.prisma.branchMembership.findMany({ where: { userId }, select: { branchId: true } });
    const allowed = new Set(grants.map((g) => g.branchId));
    return memberships.map(({ company, role, permissions }) => ({
      ...company, branches: company.branches.filter((b) => allowed.has(b.id)), role, permissions,
    }));
  }

  async listLaunchers(userId: string) {
    const companies = await this.list(userId);
    return companies.map((company) => ({
      id: company.id,
      name: company.name,
      businessType: company.businessType,
      workspaceName: company.workspace.name,
      branchCount: company.branches.length,
      currency: company.currency,
      role: company.role,
      active: company.active,
    }));
  }
}

@ApiTags('organizations')
@NoStation()
@Controller('organizations')
export class OrganizationsController {
  constructor(private prisma: PrismaService, private svc: OrganizationsService) {}

  @Get('modules')
  modules() { return { registry: MODULES, defaults: DEFAULT_MODULES, profiles: BUSINESS_PROFILES }; }

  @Get('workspaces')
  workspaces(@CurrentUser() user: AuthUser) {
    return this.prisma.workspace.findMany({
      where: { OR: [{ ownerId: user.id }, { companies: { some: { memberships: { some: { userId: user.id } } } } }] },
      select: { id: true, name: true, ownerId: true }, orderBy: { name: 'asc' },
    });
  }

  @Post('workspaces')
  createWorkspace(@Body(new ZodPipe(workspaceBody)) body: z.infer<typeof workspaceBody>, @ReqCtx() ctx: Ctx) {
    return this.svc.createWorkspace(body, ctx);
  }

  @Get('hub')
  hub(@CurrentUser() user: AuthUser) { return this.svc.listLaunchers(user.id); }

  @Get('companies')
  companies(@CurrentUser() user: AuthUser) { return this.svc.listLaunchers(user.id); }

  @Get('companies/:id')
  async company(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    await this.svc.requireCompany(user.id, id);
    return (await this.svc.list(user.id)).find((c) => c.id === id);
  }

  @Post('companies')
  createCompany(@Body(new ZodPipe(companyBody)) body: z.infer<typeof companyBody>, @ReqCtx() ctx: Ctx) {
    return this.svc.createCompany(body, ctx);
  }

  @Post('companies/:id/branches')
  addBranch(@Param('id') id: string, @Body(new ZodPipe(branchBody)) body: z.infer<typeof branchBody>, @ReqCtx() ctx: Ctx) {
    return this.svc.createBranch(id, body, ctx);
  }

  @Get('companies/:id/staff')
  async staff(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    const grant = await this.svc.requireCompany(user.id, id);
    if (!['ADMIN', 'MANAGER'].includes(grant.role)) throw new ForbiddenException('Company administrator access required');
    return this.prisma.companyMembership.findMany({
      where: { companyId: id },
      select: { role: true, user: { select: { id: true, username: true, name: true, active: true } } },
    });
  }

  @Post('companies/:id/staff')
  addStaff(@Param('id') id: string, @Body(new ZodPipe(staffBody)) body: z.infer<typeof staffBody>, @ReqCtx() ctx: Ctx) {
    return this.svc.createStaff(id, body, ctx);
  }
}

@Module({
  controllers: [OrganizationsController, BusinessErpController],
  providers: [OrganizationsService, BusinessErpService],
  exports: [OrganizationsService, BusinessErpService],
})
export class OrganizationsModule {}
