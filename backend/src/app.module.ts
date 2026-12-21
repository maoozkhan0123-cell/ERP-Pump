import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { PrismaModule } from './prisma/prisma.service';
import { CoreModule } from './core/core.module';
import { AuthGuard } from './common/guards';
import { PrismaExceptionFilter } from './common/prisma-exception.filter';
import { AuthModule } from './auth/auth.module';
import { StationsModule } from './stations/stations.module';
import { OperationsModule } from './modules/operations.module';
import { FinanceModule } from './modules/finance.module';
import { ReportsModule } from './modules/reports.module';
import { SetupModule } from './setup/setup.module';
import { OrganizationsModule } from './organizations/organizations.module';
import { AssistantModule } from './assistant/assistant.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    JwtModule.register({ global: true }),
    PrismaModule,
    CoreModule,
    AuthModule,
    StationsModule,
    OperationsModule, // masters, shifts, meter reading, tank dip   (src/operations/*)
    FinanceModule, // vouchers, sales, purchases, day close        (src/finance/*)
    ReportsModule, // reports, dashboard, PDF/Excel                 (src/reports/*)
    SetupModule,
    OrganizationsModule,
    AssistantModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_FILTER, useClass: PrismaExceptionFilter },
  ],
})
export class AppModule {}
