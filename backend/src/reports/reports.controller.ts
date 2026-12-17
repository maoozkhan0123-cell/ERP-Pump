import { BadRequestException, Controller, Get, Param, Query, StreamableFile } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Ctx, Perm, ReqCtx } from '../common/auth.decorators';
import { ymd } from '../common/dates';
import { renderPdf } from './renderers/pdf.renderer';
import { renderXlsx } from './renderers/xlsx.renderer';
import { ReportsService } from './reports.service';

@ApiTags('reports')
@Controller('reports')
export class ReportsController {
  constructor(private svc: ReportsService) {}

  @Perm('reports', 'view')
  @Get()
  catalogue() {
    return this.svc.catalogue();
  }

  @Perm('reports', 'view')
  @Get(':key')
  async run(@Param('key') key: string, @Query() query: Record<string, unknown>, @ReqCtx() ctx: Ctx) {
    const format = String(query.format ?? 'json');
    if (!['json', 'pdf', 'xlsx'].includes(format)) throw new BadRequestException('format must be json, pdf or xlsx');
    if (format !== 'json') await this.svc.assertPrint(ctx.user, ctx.stationId);
    const rctx = await this.svc.context(ctx.user, ctx.stationId, String(query.consolidated) === 'true');
    const result = await this.svc.run(key, rctx, query);
    if (format === 'json') return result;

    const fileBase = `${key}-${ymd(new Date())}`;
    if (format === 'pdf') {
      const buf = await renderPdf(result, rctx);
      return new StreamableFile(buf, { type: 'application/pdf', disposition: `attachment; filename="${fileBase}.pdf"`, length: buf.length });
    }
    const buf = await renderXlsx(result, rctx);
    return new StreamableFile(buf, {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      disposition: `attachment; filename="${fileBase}.xlsx"`,
      length: buf.length,
    });
  }
}
