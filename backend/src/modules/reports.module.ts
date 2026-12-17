import { Module } from '@nestjs/common';
import { DashboardController } from '../reports/dashboard.controller';
import { DashboardService } from '../reports/dashboard.service';
import { ReportsController } from '../reports/reports.controller';
import { ReportsService } from '../reports/reports.service';

/** Reports, dashboard and PDF/Excel exports (owned by the reports workstream). */
@Module({
  controllers: [ReportsController, DashboardController],
  providers: [ReportsService, DashboardService],
})
export class ReportsModule {}
