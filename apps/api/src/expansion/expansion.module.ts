import { Module } from '@nestjs/common';
import { BpoFinanceController } from './bpo-finance.controller.js';
import { BpoFinanceService } from './bpo-finance.service.js';
import { ExpansionController } from './expansion.controller.js';
import { ExpansionCryptoService } from './expansion-crypto.service.js';
import { ExpansionService } from './expansion.service.js';
import { IrpfController } from './irpf.controller.js';
import { IrpfService } from './irpf.service.js';

@Module({
  controllers: [ExpansionController, BpoFinanceController, IrpfController],
  providers: [ExpansionService, BpoFinanceService, IrpfService, ExpansionCryptoService],
  exports: [ExpansionService, BpoFinanceService, IrpfService]
})
export class ExpansionModule {}
