import { CalculationDefaultsController } from './calculation-defaults.controller.js';
import { Module } from '@nestjs/common';
import { EnginesController } from './engines.controller.js';
import { EnginesService } from './engines.service.js';
import { PayrollPiiCryptoService } from './payroll/pii-crypto.service.js';
@Module({controllers:[EnginesController,CalculationDefaultsController],providers:[EnginesService,PayrollPiiCryptoService],exports:[EnginesService]})
export class EnginesModule {}
