import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Station } from '@prisma/client';
import { AuthUser } from '../common/auth.decorators';
import { PrismaService } from '../prisma/prisma.service';
import { accountingReports } from './defs/accounting.reports';
import { inventoryReports } from './defs/inventory.reports';
import { salesReports } from './defs/sales.reports';
import { ReportParams } from './report.params';
import { ReportCtx, ReportDef, ReportResult } from './report.types';

/** Print permission defaults per role (mirrors the global guard's role defaults). */
const ROLE_PRINT: Record<string, boolean> = { ADMIN: true, MANAGER: true, ACCOUNTANT: true, OPERATOR: false };

@Injectable()
export class ReportsService {
  private readonly defs = new Map<string, ReportDef>();

  constructor(private prisma: PrismaService) {
    for (const d of [...accountingReports, ...inventoryReports, ...salesReports]) this.defs.set(d.key, d);
  }

  catalogue() {
    return [...this.defs.values()].map((d) => ({ key: d.key, title: d.title, filters: d.filters }));
  }

  /** Consolidate only authorized branches of the selected station's legal company. */
  async context(user: AuthUser, stationId: string, consolidated: boolean): Promise<ReportCtx> {
    if (consolidated && user.role !== 'ADMIN') throw new ForbiddenException('Consolidated reports are available to Admin only');
    let stations: Station[];
    if (consolidated) {
      const selected = await this.prisma.station.findUnique({ where: { id: stationId }, select: { branch: { select: { companyId: true } } } });
      if (!selected?.branch) throw new ForbiddenException('Consolidated reports require a confirmed company and branch mapping');
      const grants = await this.prisma.userStation.findMany({
        where: {
          userId: user.id,
          station: { active: true, branch: {
            companyId: selected.branch.companyId, active: true,
            memberships: { some: { userId: user.id } },
            company: { active: true, memberships: { some: { userId: user.id } } },
          } },
        },
        include: { station: true },
      });
      stations = grants.map((grant) => grant.station);
      if (!stations.some((station) => station.id === stationId)) throw new ForbiddenException('No access to this company branch');
    } else {
      stations = await this.prisma.station.findMany({ where: { id: stationId } });
    }
    stations.sort((a, b) => a.name.localeCompare(b.name));
    return { prisma: this.prisma, user, stationIds: stations.map((s) => s.id), stations, consolidated };
  }

  async run(key: string, ctx: ReportCtx, query: Record<string, unknown>): Promise<ReportResult> {
    const def = this.defs.get(key);
    if (!def) throw new NotFoundException(`Unknown report: ${key}`);
    const result = await def.run(ctx, new ReportParams(query));
    if (ctx.consolidated) result.subtitle = `${result.subtitle} | Consolidated: ${ctx.stations.map((s) => s.code).join(', ')}`;
    return result;
  }

  /** The guard checks 'view'; file exports additionally need 'print'. */
  async assertPrint(user: AuthUser, stationId: string) {
    if (user.role === 'ADMIN') return;
    const access = await this.prisma.userStation.findUnique({ where: { userId_stationId: { userId: user.id, stationId } } });
    const custom = (access?.permissions as Record<string, string[]> | null)?.['reports'];
    const ok = custom ? custom.includes('print') : ROLE_PRINT[user.role];
    if (!ok) throw new ForbiddenException('No print permission on reports');
  }
}
