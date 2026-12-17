import { Controller, Get } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Perm, StationId } from '../common/auth.decorators';
import { DashboardService } from './dashboard.service';

@ApiTags('dashboard')
@Controller('dashboard')
export class DashboardController {
  constructor(private svc: DashboardService) {}

  @Perm('dashboard', 'view')
  @Get()
  get(@StationId() stationId: string) {
    return this.svc.get(stationId);
  }
}
