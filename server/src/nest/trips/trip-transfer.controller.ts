import type { User } from '../../types';
import { RuntimeEnvService } from '../app-config/runtime-env.service';
import { CurrentUser } from '../auth-core/current-user.decorator';
import { JwtAuthGuard } from '../auth-core/jwt-auth.guard';
import { isDemoWriteBlocked } from '../common/demo-write';
import { ResponseContract } from '../common/response-contract';
import { TripAccessGuard } from '../permissions/trip-access.guard';
import { TripTransferService } from './trip-transfer.service';
import { TripsService } from './trips.service';
import { Body, Controller, Header, Headers, HttpCode, Param, ParseIntPipe, Post, UseGuards } from '@nestjs/common';
import {
  tripExportRequestSchema,
  tripExportResponseSchema,
  tripPreviewRequestSchema,
  tripPreviewResponseSchema,
  tripImportRequestSchema,
} from '@trek/shared';

import { createZodDto } from 'nestjs-zod';

export class TripExportDto extends createZodDto(tripExportRequestSchema) {}
export class TripPreviewDto extends createZodDto(tripPreviewRequestSchema) {}
export class TripImportDto extends createZodDto(tripImportRequestSchema) {}

@Controller('api/trips/:tripId/transfer')
@UseGuards(JwtAuthGuard, TripAccessGuard)
export class TripTransferController {
  constructor(
    private readonly transfers: TripTransferService,
    private readonly trips: TripsService,
    private readonly env: RuntimeEnvService,
  ) {}

  @Post('export')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ResponseContract(tripExportResponseSchema)
  exportTrip(@CurrentUser() user: User, @Param('tripId', ParseIntPipe) id: number, @Body() body: TripExportDto) {
    return this.transfers.exportTrip(id, user.id, body.sections, body.portable, body.photoRange);
  }

  @Post('preview')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ResponseContract(tripPreviewResponseSchema)
  preview(@CurrentUser() user: User, @Param('tripId', ParseIntPipe) id: number, @Body() body: TripPreviewDto) {
    return this.transfers.preview(id, user.id, body, user.role);
  }

  @Post('import')
  @HttpCode(200)
  @ResponseContract(tripPreviewResponseSchema)
  async apply(
    @CurrentUser() user: User,
    @Param('tripId', ParseIntPipe) id: number,
    @Body() body: TripImportDto,
    @Headers('x-socket-id') socketId?: string,
  ) {
    const result = await this.transfers.apply(id, user.id, body, isDemoWriteBlocked(this.env, user.email), user.role);
    const trip = await this.trips.get(id, user.id);
    if (trip) this.trips.broadcast(String(id), 'trip:updated', { trip, imported: true }, socketId);
    return result;
  }
}
