import { BadRequestException, Body, Controller, Get, Module, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../../core/audit.service';
import { Ctx, Perm, ReqCtx, Roles, StationId } from '../../common/auth.decorators';
import { ZodPipe, zDate, zDec, zDecNonNeg, zId } from '../../common/zod.pipe';
import { ShiftsService } from './shifts.service';

const HHMM = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'time must be HH:MM');

const templateSchema = z.object({
  name: z.string().trim().min(1),
  startTime: HHMM,
  endTime: HHMM,
  sequence: z.number().int().min(1).optional(),
  active: z.boolean().default(true),
});

const openSchema = z.object({
  templateId: zId,
  businessDate: zDate,
  assignments: z.array(z.object({ nozzleId: zId, employeeId: zId.nullable().optional() })).default([]),
});

const readingsSchema = z.object({
  readings: z
    .array(
      z.object({
        id: zId,
        closingMeter: z.union([zDecNonNeg, z.null(), z.literal('')]).optional(),
        testLiters: zDecNonNeg.optional(),
        employeeId: zId.nullable().optional(),
      }),
    )
    .min(1),
});

const closeSchema = z.object({
  counts: z.record(z.string(), z.union([zDec, z.number()])).default({}),
  remarks: z.string().trim().optional().nullable(),
  chargeEmployeeId: zId.optional().nullable(),
});

const reopenSchema = z.object({ reason: z.string().trim().min(3, 'reason is required') });

@ApiTags('shifts')
@Controller('shift-templates')
export class ShiftTemplatesController {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  @Perm('masters', 'view')
  @Get()
  list(@StationId() stationId: string) {
    return this.prisma.shiftTemplate.findMany({ where: { stationId }, orderBy: { sequence: 'asc' } });
  }

  @Perm('masters', 'edit')
  @Put(':id')
  async update(@StationId() stationId: string, @Param('id') id: string, @Body(new ZodPipe(templateSchema)) b: z.infer<typeof templateSchema>, @ReqCtx() ctx: Ctx) {
    return this.prisma.tx(async (tx) => {
      const before = await tx.shiftTemplate.findFirst({ where: { id, stationId } });
      if (!before) throw new NotFoundException('Shift template not found');
      if (b.startTime === b.endTime) throw new BadRequestException('Start and end time cannot be equal');
      if (!b.active) {
        const open = await tx.shift.count({ where: { templateId: id, status: 'OPEN' } });
        if (open) throw new BadRequestException('Cannot deactivate a template with an open shift');
      }
      const after = await tx.shiftTemplate.update({
        where: { id },
        data: { name: b.name, startTime: b.startTime, endTime: b.endTime, active: b.active, ...(b.sequence ? { sequence: b.sequence } : {}) },
      });
      await this.audit.log(tx, ctx, 'UPDATE', 'ShiftTemplate', id, before, after);
      return after;
    });
  }
}

@ApiTags('shifts')
@Controller('shifts')
export class ShiftsController {
  constructor(private svc: ShiftsService) {}

  @Perm('shifts', 'view')
  @Get()
  list(@StationId() stationId: string, @Query('from') from?: string, @Query('to') to?: string, @Query('status') status?: string) {
    return this.svc.list(stationId, { from, to, status });
  }

  @Perm('shifts', 'view')
  @Get('open')
  open(@StationId() stationId: string) {
    return this.svc.openShifts(stationId);
  }

  @Perm('shifts', 'view')
  @Get('next')
  next(@StationId() stationId: string) {
    return this.svc.next(stationId);
  }

  @Perm('shifts', 'add')
  @Post('open')
  openShift(@StationId() stationId: string, @Body(new ZodPipe(openSchema)) b: z.infer<typeof openSchema>, @ReqCtx() ctx: Ctx) {
    return this.svc.open(stationId, b, ctx);
  }

  @Perm('shifts', 'view')
  @Get(':id')
  detail(@StationId() stationId: string, @Param('id') id: string) {
    return this.svc.detail(stationId, id);
  }

  @Perm('meterReading', 'add')
  @Put(':id/readings')
  readings(@StationId() stationId: string, @Param('id') id: string, @Body(new ZodPipe(readingsSchema)) b: z.infer<typeof readingsSchema>, @ReqCtx() ctx: Ctx) {
    return this.svc.saveReadings(
      stationId,
      id,
      b.readings.map((r) => ({ ...r, closingMeter: r.closingMeter === '' ? null : r.closingMeter })),
      ctx,
    );
  }

  @Perm('shifts', 'view')
  @Get(':id/reconciliation')
  reconciliation(@StationId() stationId: string, @Param('id') id: string) {
    return this.svc.reconciliationById(stationId, id);
  }

  @Perm('shifts', 'add')
  @Post(':id/close')
  close(@StationId() stationId: string, @Param('id') id: string, @Body(new ZodPipe(closeSchema)) b: z.infer<typeof closeSchema>, @ReqCtx() ctx: Ctx) {
    return this.svc.close(stationId, id, b, ctx);
  }

  @Roles('ADMIN')
  @Perm('shifts', 'edit')
  @Post(':id/reopen')
  reopen(@StationId() stationId: string, @Param('id') id: string, @Body(new ZodPipe(reopenSchema)) b: z.infer<typeof reopenSchema>, @ReqCtx() ctx: Ctx) {
    return this.svc.reopen(stationId, id, b.reason, ctx);
  }
}

@Module({ controllers: [ShiftTemplatesController, ShiftsController], providers: [ShiftsService], exports: [ShiftsService] })
export class ShiftsModule {}
