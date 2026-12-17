import { Station } from '@prisma/client';
import { AuthUser } from '../common/auth.decorators';
import { PrismaService } from '../prisma/prisma.service';
import { ReportParams } from './report.params';

export type ColumnType = 'text' | 'money' | 'qty' | 'date';

export interface ReportColumn {
  key: string;
  label: string;
  align: 'left' | 'right' | 'center';
  type: ColumnType;
}

/** One output row. Values are pre-formatted strings (money 2dp, qty 3dp, dates DD-MM-YYYY). `_bold` marks headings / subtotals. */
export type ReportRow = Record<string, string | boolean | null | undefined> & { _bold?: boolean };

export interface ReportResult {
  title: string;
  subtitle: string;
  columns: ReportColumn[];
  rows: ReportRow[];
  totals?: Record<string, string>;
}

export type FilterType = 'date' | 'account' | 'customer' | 'supplier' | 'product' | 'tank' | 'shift' | 'employee' | 'text' | 'select';

export interface ReportFilter {
  key: string;
  label: string;
  type: FilterType;
  required?: boolean;
  options?: { value: string; label: string }[];
}

export interface ReportCtx {
  prisma: PrismaService;
  user: AuthUser;
  /** Stations included in this run (one, or all accessible stations when consolidated). */
  stationIds: string[];
  stations: Station[];
  consolidated: boolean;
}

export interface ReportDef {
  key: string;
  title: string;
  filters: ReportFilter[];
  run(ctx: ReportCtx, p: ReportParams): Promise<ReportResult>;
}
