import { Body, Controller, Delete, Get, Module, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../../core/audit.service';
import { AccountsSetupService, SYS } from '../../core/accounts-setup.service';
import { Ctx, Perm, ReqCtx, StationId } from '../../common/auth.decorators';
import { ZodPipe, zOptStr } from '../../common/zod.pipe';

const employeeSchema = z.object({
  name: z.string().trim().min(1),
  phone: zOptStr,
  cnic: zOptStr,
  designation: z.string().trim().min(1).default('Nozzle Man'),
  active: z.boolean().default(true),
});

const ACCOUNT_SELECT = { select: { id: true, code: true, name: true } } as const;

@ApiTags('masters')
@Controller('employees')
export class EmployeesController {
  constructor(private prisma: PrismaService, private audit: AuditService, private accounts: AccountsSetupService) {}

  @Perm('masters', 'view')
  @Get()
  list(@StationId() stationId: string, @Query('active') active?: string) {
    const where: Prisma.EmployeeWhereInput = { stationId };
    if (active === 'true') where.active = true;
    return this.prisma.employee.findMany({ where, include: { account: ACCOUNT_SELECT }, orderBy: { name: 'asc' } });
  }

  /** Creates the employee and its EMPLOYEE ledger (advances, salary, shortages) under Employees. */
  @Perm('masters', 'add')
  @Post()
  create(@StationId() stationId: string, @Body(new ZodPipe(employeeSchema)) b: z.infer<typeof employeeSchema>, @ReqCtx() ctx: Ctx) {
    return this.prisma.tx(async (tx) => {
      const parent = await this.accounts.sys(tx, stationId, SYS.GRP_EMPLOYEES);
      const account = await tx.account.create({
        data: {
          stationId, code: await this.accounts.nextCode(tx, stationId, parent.id), name: b.name, nature: 'ASSET', type: 'EMPLOYEE',
          parentId: parent.id, phone: b.phone, cnic: b.cnic, active: b.active,
        },
      });
      const e = await tx.employee.create({
        data: { stationId, name: b.name, phone: b.phone, cnic: b.cnic, designation: b.designation, active: b.active, accountId: account.id },
        include: { account: ACCOUNT_SELECT },
      });
      await this.audit.log(tx, ctx, 'CREATE', 'Employee', e.id, null, e);
      return e;
    });
  }

  @Perm('masters', 'edit')
  @Put(':id')
  update(@StationId() stationId: string, @Param('id') id: string, @Body(new ZodPipe(employeeSchema)) b: z.infer<typeof employeeSchema>, @ReqCtx() ctx: Ctx) {
    return this.prisma.tx(async (tx) => {
      const before = await tx.employee.findFirst({ where: { id, stationId } });
      if (!before) throw new NotFoundException('Employee not found');
      await tx.account.update({ where: { id: before.accountId }, data: { name: b.name, phone: b.phone, cnic: b.cnic, active: b.active } });
      const after = await tx.employee.update({
        where: { id },
        data: { name: b.name, phone: b.phone, cnic: b.cnic, designation: b.designation, active: b.active },
        include: { account: ACCOUNT_SELECT },
      });
      await this.audit.log(tx, ctx, 'UPDATE', 'Employee', id, before, after);
      return after;
    });
  }

  /** Deactivates when the employee has readings or ledger postings; hard delete otherwise. */
  @Perm('masters', 'delete')
  @Delete(':id')
  remove(@StationId() stationId: string, @Param('id') id: string, @ReqCtx() ctx: Ctx) {
    return this.prisma.tx(async (tx) => {
      const before = await tx.employee.findFirst({ where: { id, stationId } });
      if (!before) throw new NotFoundException('Employee not found');
      const used =
        (await tx.nozzleReading.count({ where: { employeeId: id } })) +
        (await tx.journalLine.count({ where: { accountId: before.accountId } })) +
        (await tx.accountAttachment.count({ where: { accountId: before.accountId } })) +
        (await tx.creditSale.count({ where: { employeeId: id } })) +
        (await tx.shift.count({ where: { chargedEmployeeId: id } }));
      const acct = await tx.account.findUniqueOrThrow({ where: { id: before.accountId } });
      if (used || !acct.openingBalance.isZero()) {
        const after = await tx.employee.update({ where: { id }, data: { active: false } });
        await tx.account.update({ where: { id: before.accountId }, data: { active: false } });
        await this.audit.log(tx, ctx, 'UPDATE', 'Employee', id, before, after);
        return { id, deleted: false, deactivated: true };
      }
      await tx.employee.delete({ where: { id } });
      await tx.account.delete({ where: { id: before.accountId } });
      await this.audit.log(tx, ctx, 'DELETE', 'Employee', id, before, null);
      return { id, deleted: true, deactivated: false };
    });
  }
}

@Module({ controllers: [EmployeesController] })
export class EmployeesModule {}
