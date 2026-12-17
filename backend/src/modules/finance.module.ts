import { Module } from '@nestjs/common';
import { AccountsModule } from '../finance/accounts/accounts.module';
import { PurchasesModule } from '../finance/purchases/purchases.module';
import { CreditSalesModule } from '../finance/credit-sales/credit-sales.module';
import { CollectionsModule } from '../finance/collections/collections.module';
import { LubeSalesModule } from '../finance/lube-sales/lube-sales.module';
import { DirectSalesModule } from '../finance/direct-sales/direct-sales.module';
import { SupplyModule } from '../finance/supply/supply.module';
import { CashVouchersModule } from '../finance/cash-vouchers/cash-vouchers.module';
import { JournalVouchersModule } from '../finance/journal-vouchers/journal-vouchers.module';
import { DayCloseModule } from '../finance/day-close/day-close.module';
import { OpeningModule } from '../finance/opening/opening.module';

/** Aggregates finance feature modules (owned by the finance workstream). */
@Module({
  imports: [
    AccountsModule, PurchasesModule, CreditSalesModule, CollectionsModule, LubeSalesModule, DirectSalesModule, SupplyModule,
    CashVouchersModule, JournalVouchersModule, DayCloseModule, OpeningModule,
  ],
})
export class FinanceModule {}
