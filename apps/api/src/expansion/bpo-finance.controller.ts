import { z } from 'zod';
import { BadRequestException, Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator.js';
import { RequireFeatures } from '../common/decorators/require-features.decorator.js';
import type { AuthenticatedRequest } from '../common/interfaces/authenticated-request.interface.js';
import { BpoFinanceService } from './bpo-finance.service.js';

@RequireFeatures('bpo.finance')
@Controller('tenants/current/expansion/bpo')
export class BpoFinanceController {
  constructor(private readonly service: BpoFinanceService) {}

  @Get('dashboard') @RequirePermissions('expansion.read') dashboard(@Query('establishmentId') id?: string) { return this.service.dashboard(id); }
  @Get('payables') @RequirePermissions('expansion.read') payables(@Query('establishmentId') id?: string, @Query('status') status?: string, @Query('limit') limit?: string) { return this.service.listPayables({ establishmentId: id, status, limit: Number(limit ?? 50) }); }
  @Post('payables') @RequirePermissions('expansion.manage') createPayable(@Req() req: AuthenticatedRequest, @Body() body: any) { return this.service.createPayable(req.user!.id, body); }
  @Post('payables/:id/approve') @RequirePermissions('expansion.financial.approve') approvePayable(@Req() req: AuthenticatedRequest, @Param('id') id: string) { return this.service.approvePayable(req.user!.id, id); }
  @Post('payables/:id/payments') @RequirePermissions('expansion.manage') recordPayment(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: any) { return this.service.recordPayment(req.user!.id, id, body); }

  @Get('receivables') @RequirePermissions('expansion.read') receivables(@Query('establishmentId') id?: string, @Query('status') status?: string, @Query('limit') limit?: string) { return this.service.listReceivables({ establishmentId: id, status, limit: Number(limit ?? 50) }); }
  @Post('receivables') @RequirePermissions('expansion.manage') createReceivable(@Req() req: AuthenticatedRequest, @Body() body: any) { return this.service.createReceivable(req.user!.id, body); }
  @Post('receivables/:id/receipts') @RequirePermissions('expansion.manage') recordReceipt(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: any) { return this.service.recordReceipt(req.user!.id, id, body); }

  @Get('bank-accounts') @RequirePermissions('expansion.read') bankAccounts(@Query('establishmentId') id?: string) { return this.service.listBankAccounts(id); }
  @Post('bank-accounts') @RequirePermissions('expansion.manage') createBankAccount(@Req() req: AuthenticatedRequest, @Body() body: any) { return this.service.createBankAccount(req.user!.id, body); }
  @Post('bank-accounts/:id/import/ofx') @RequirePermissions('expansion.manage') importOfx(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: any) { return this.service.importOfx(req.user!.id, id, body); }
  @Post('bank-accounts/:id/import/csv') @RequirePermissions('expansion.manage') importCsv(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: any) { return this.service.importCsv(req.user!.id, id, body); }
  @Post('bank-accounts/:id/import/manual') @RequirePermissions('expansion.manage') importManual(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: any) { return this.service.importManual(req.user!.id, id, body); }
  @Get('bank-transactions') @RequirePermissions('expansion.read') bankTransactions(@Query('establishmentId') establishmentId?: string, @Query('accountId') accountId?: string, @Query('status') status?: string, @Query('limit') limit?: string) { return this.service.listBankTransactions({ establishmentId, accountId, status, limit: Number(limit ?? 100) }); }
  @Post('bank-transactions/:id/match') @RequirePermissions('expansion.manage') matchTransaction(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: any) { return this.service.matchTransaction(req.user!.id, id, body); }
  @Post('reconciliations/run') @RequirePermissions('expansion.manage') reconcile(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const parsed=z.object({accountId:z.string().uuid(),establishmentId:z.string().uuid().optional()}).strict().safeParse(body);
    if (!parsed.success) throw new BadRequestException('Confira a conta e a empresa para conciliar.');
    return this.service.runReconciliation(req.user!.id,parsed.data.accountId,parsed.data.establishmentId);
  }

  @Get('payment-batches') @RequirePermissions('expansion.read') paymentBatches(@Query('limit') limit?: string, @Query('establishmentId') establishmentId?: string) { return this.service.listPaymentBatches(Number(limit ?? 50), establishmentId); }
  @Get('payment-batches/:id') @RequirePermissions('expansion.read') paymentBatch(@Param('id') id: string, @Query('establishmentId') establishmentId?: string) { return this.service.getPaymentBatch(id, establishmentId); }
  @Post('payment-batches') @RequirePermissions('expansion.manage') createPaymentBatch(@Req() req: AuthenticatedRequest, @Body() body: any) { return this.service.createPaymentBatch(req.user!.id, body); }
  @Post('payment-batches/:id/approve') @RequirePermissions('expansion.financial.approve') approvePaymentBatch(@Req() req: AuthenticatedRequest, @Param('id') id: string) { return this.service.approvePaymentBatch(req.user!.id, id); }
  @Post('payment-batches/:id/export') @RequirePermissions('expansion.financial.approve') exportPaymentBatch(@Req() req: AuthenticatedRequest, @Param('id') id: string) { return this.service.exportPaymentBatch(req.user!.id, id); }
  @Post('payment-batches/:id/execution') @RequirePermissions('expansion.financial.approve') recordExecution(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: any) { return this.service.recordPaymentBatchExecution(req.user!.id, id, body); }

  @Get('cash-forecasts') @RequirePermissions('expansion.read') forecasts(@Query('establishmentId') id?: string, @Query('limit') limit?: string) { return this.service.listCashForecasts(id, Number(limit ?? 30)); }
  @Post('cash-forecasts') @RequirePermissions('expansion.manage') createForecast(@Req() req: AuthenticatedRequest, @Body() body: any) { return this.service.createCashForecast(req.user!.id, body); }
}
