import { Body, Controller, Delete, Get, Param, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { AuthUser, CurrentUser, Ctx, NoStation, ReqCtx } from '../common/auth.decorators';
import { ZodPipe } from '../common/zod.pipe';
import {
  accountSchema,
  BusinessErpService,
  itemSchema,
  jobEntrySchema,
  jobSchema,
  ledgerEntrySchema,
  orderSchema,
  orderStatusSchema,
  posBillSchema,
  progressSchema,
  stockMoveSchema,
} from './business-erp.service';

@ApiTags('business-erp')
@NoStation()
@Controller('organizations/companies/:id')
export class BusinessErpController {
  constructor(private erp: BusinessErpService) {}

  @Get('dashboard')
  dashboard(@Param('id') id: string, @Query('branchId') branchId: string | undefined, @CurrentUser() user: AuthUser) {
    return this.erp.getDashboard(id, user.id, branchId);
  }

  @Get('accounts')
  accounts(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.erp.listAccounts(id, user.id);
  }

  @Post('accounts')
  createAccount(@Param('id') id: string, @Body(new ZodPipe(accountSchema)) body: z.infer<typeof accountSchema>, @CurrentUser() user: AuthUser, @ReqCtx() ctx: Ctx) {
    return this.erp.createAccount(id, user.id, body, ctx);
  }

  @Get('accounts/:accountId')
  accountDetail(@Param('id') id: string, @Param('accountId') accountId: string, @CurrentUser() user: AuthUser) {
    return this.erp.getAccountDetail(id, accountId, user.id);
  }

  @Post('ledger')
  postLedger(@Param('id') id: string, @Body(new ZodPipe(ledgerEntrySchema)) body: z.infer<typeof ledgerEntrySchema>, @CurrentUser() user: AuthUser, @ReqCtx() ctx: Ctx) {
    return this.erp.postLedgerEntry(id, user.id, body, ctx);
  }

  @Delete('ledger/:docNo')
  deleteLedger(@Param('id') id: string, @Param('docNo') docNo: string, @CurrentUser() user: AuthUser, @ReqCtx() ctx: Ctx) {
    return this.erp.deleteLedgerByDoc(id, docNo, user.id, ctx);
  }

  @Get('items')
  items(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.erp.listItems(id, user.id);
  }

  @Post('items')
  createItem(@Param('id') id: string, @Body(new ZodPipe(itemSchema)) body: z.infer<typeof itemSchema>, @CurrentUser() user: AuthUser, @ReqCtx() ctx: Ctx) {
    return this.erp.createItem(id, user.id, body, ctx);
  }

  @Get('stock-moves')
  stockMoves(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.erp.listStockMoves(id, user.id);
  }

  @Post('stock-moves')
  createStockMove(@Param('id') id: string, @Body(new ZodPipe(stockMoveSchema)) body: z.infer<typeof stockMoveSchema>, @CurrentUser() user: AuthUser, @ReqCtx() ctx: Ctx) {
    return this.erp.createStockMove(id, user.id, body, ctx);
  }

  @Delete('stock-moves/:moveId')
  deleteStockMove(@Param('id') id: string, @Param('moveId') moveId: string, @CurrentUser() user: AuthUser, @ReqCtx() ctx: Ctx) {
    return this.erp.deleteStockMove(id, moveId, user.id, ctx);
  }

  @Post('pos-bill')
  createPosBill(@Param('id') id: string, @Body(new ZodPipe(posBillSchema)) body: z.infer<typeof posBillSchema>, @CurrentUser() user: AuthUser, @ReqCtx() ctx: Ctx) {
    return this.erp.createPosBill(id, user.id, body, ctx);
  }

  @Get('jobs')
  jobs(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.erp.listJobs(id, user.id);
  }

  @Get('orders')
  orders(@Param('id') id: string, @Query('branchId') branchId: string | undefined, @CurrentUser() user: AuthUser) {
    return this.erp.listOrders(id, user.id, branchId);
  }

  @Post('orders')
  createOrder(@Param('id') id: string, @Body(new ZodPipe(orderSchema)) body: z.infer<typeof orderSchema>, @CurrentUser() user: AuthUser, @ReqCtx() ctx: Ctx) {
    return this.erp.createOrder(id, user.id, body, ctx);
  }

  @Post('orders/:orderId/status')
  orderStatus(@Param('id') id: string, @Param('orderId') orderId: string, @Body(new ZodPipe(orderStatusSchema)) body: z.infer<typeof orderStatusSchema>, @CurrentUser() user: AuthUser, @ReqCtx() ctx: Ctx) {
    return this.erp.updateOrderStatus(id, orderId, user.id, body, ctx);
  }

  @Post('jobs/:jobId/progress')
  jobProgress(@Param('id') id: string, @Param('jobId') jobId: string, @Body(new ZodPipe(progressSchema)) body: z.infer<typeof progressSchema>, @CurrentUser() user: AuthUser, @ReqCtx() ctx: Ctx) {
    return this.erp.updateJobProgress(id, jobId, user.id, body, ctx);
  }

  @Post('jobs')
  createJob(@Param('id') id: string, @Body(new ZodPipe(jobSchema)) body: z.infer<typeof jobSchema>, @CurrentUser() user: AuthUser, @ReqCtx() ctx: Ctx) {
    return this.erp.createJob(id, user.id, body, ctx);
  }

  @Post('jobs/:jobId/entries')
  addJobEntry(@Param('id') id: string, @Param('jobId') jobId: string, @Body(new ZodPipe(jobEntrySchema)) body: z.infer<typeof jobEntrySchema>, @CurrentUser() user: AuthUser, @ReqCtx() ctx: Ctx) {
    return this.erp.addJobEntry(id, jobId, user.id, body, ctx);
  }

  @Delete('jobs/:jobId/entries/:entryId')
  deleteJobEntry(@Param('id') id: string, @Param('jobId') jobId: string, @Param('entryId') entryId: string, @CurrentUser() user: AuthUser, @ReqCtx() ctx: Ctx) {
    return this.erp.deleteJobEntry(id, jobId, entryId, user.id, ctx);
  }
}
