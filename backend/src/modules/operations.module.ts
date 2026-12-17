import { Module } from '@nestjs/common';
import { ProductsModule } from '../operations/products/products.module';
import { TanksModule } from '../operations/tanks/tanks.module';
import { NozzlesModule } from '../operations/nozzles/nozzles.module';
import { EmployeesModule } from '../operations/employees/employees.module';
import { ShiftsModule } from '../operations/shifts/shifts.module';
import { TankDipsModule } from '../operations/dips/tank-dips.module';

/** Aggregates operational feature modules (owned by the operations workstream). */
@Module({ imports: [ProductsModule, TanksModule, NozzlesModule, EmployeesModule, ShiftsModule, TankDipsModule] })
export class OperationsModule {}
