import { Global, Module } from '@nestjs/common';
import { PostingService } from './posting.service';
import { InventoryService } from './inventory.service';
import { AuditService } from './audit.service';
import { AccountsSetupService } from './accounts-setup.service';
import { BalancesService } from './balances.service';

@Global()
@Module({
  providers: [PostingService, InventoryService, AuditService, AccountsSetupService, BalancesService],
  exports: [PostingService, InventoryService, AuditService, AccountsSetupService, BalancesService],
})
export class CoreModule {}
