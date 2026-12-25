import { Body, Controller, Delete, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { AuthUser } from '../../common/auth/auth.types';
import { CurrentUser, Roles } from '../../common/auth/decorators';
import { notImplemented } from '../../common/errors/app.exception';
import { PageQueryDto } from '../../common/http/pagination';
import { UuidParamPipe } from '../../common/http/uuid.pipe';
import { BlocksService } from './blocks.service';
import {
  BlockCreateDto,
  BlockPage,
  BlockResultResponse,
  DeliveryStatusResponse,
  ListBlocksQueryDto,
} from './dto/block.dto';
import { EventCreateDto, EventPage, EventResultResponse } from './dto/event.dto';

@ApiTags('Blocări')
@ApiBearerAuth('bearerAuth')
@Roles('admin')
@Controller('admin')
export class BlocksController {
  constructor(private readonly blocks: BlocksService) {}

  @Get('blocks')
  @ApiOperation({ operationId: 'listBlocks', summary: 'Lista blocărilor' })
  @ApiOkResponse({ type: BlockPage })
  list(@Query() query: ListBlocksQueryDto) {
    return this.blocks.list(query);
  }

  @Post('blocks')
  @ApiOperation({ operationId: 'createBlock', summary: 'Blocare de urgență sau planificată' })
  @ApiCreatedResponse({ type: BlockResultResponse })
  @ApiConflictResponse({
    description: 'Există deja o blocare de același nivel pe interval (`BLOCK_CONFLICT`).',
  })
  create(@CurrentUser() actor: AuthUser, @Body() dto: BlockCreateDto): Promise<BlockResultResponse> {
    return this.blocks.create(actor, dto);
  }

  @Delete('blocks/:id')
  @HttpCode(204)
  @ApiOperation({ operationId: 'deleteBlock', summary: 'Deblocare' })
  @ApiNoContentResponse({ description: 'Resursă deblocată.' })
  remove(@CurrentUser() actor: AuthUser, @Param('id', UuidParamPipe) id: string): Promise<void> {
    return this.blocks.remove(actor, id);
  }

  @Get('blocks/:id/delivery')
  @ApiOperation({ operationId: 'getBlockDelivery', summary: 'Contorul „anunțați / livrați”' })
  @ApiOkResponse({ type: DeliveryStatusResponse })
  delivery(@Param('id', UuidParamPipe) id: string): Promise<DeliveryStatusResponse> {
    return this.blocks.delivery(id);
  }

  // ---------- University events (FR-21) ----------

  @Get('events')
  @ApiOperation({ operationId: 'listEvents', summary: 'Evenimentele în curs și viitoare' })
  @ApiOkResponse({ type: EventPage })
  listEvents(@Query() query: PageQueryDto) {
    return this.blocks.listEvents(query);
  }

  @Post('events')
  @ApiOperation({ operationId: 'createEvent', summary: 'Rezervare pentru un eveniment al universității' })
  @ApiCreatedResponse({ type: EventResultResponse })
  @ApiConflictResponse({
    description:
      'Rezervări suprapuse de confirmat (`CONFLICTS_NEED_CONFIRMATION`) sau altă blocare (`BLOCK_CONFLICT`).',
  })
  createEvent(@CurrentUser() actor: AuthUser, @Body() dto: EventCreateDto): Promise<EventResultResponse> {
    return this.blocks.createEvent(actor, dto);
  }

  @Delete('events/:id')
  @HttpCode(204)
  @ApiOperation({ operationId: 'deleteEvent', summary: 'Anulează un eveniment' })
  @ApiNoContentResponse({ description: 'Eveniment anulat.' })
  removeEvent(@CurrentUser() actor: AuthUser, @Param('id', UuidParamPipe) id: string): Promise<void> {
    return this.blocks.removeEvent(actor, id);
  }

  // ---------- PE schedule: stubbed (501) ----------

  @Post('schedule/import')
  @ApiOperation({ operationId: 'importSchedule', summary: 'Import orar EF (CSV/iCal) — neimplementat (501)' })
  importSchedule(): never {
    notImplemented();
  }

  @Post('schedule/import/:id/confirm')
  @ApiOperation({ operationId: 'confirmScheduleImport', summary: 'Confirmă importul — neimplementat (501)' })
  confirmImport(@Param('id', UuidParamPipe) _id: string): never {
    notImplemented();
  }

  @Post('schedule/classes')
  @ApiOperation({ operationId: 'createScheduleClass', summary: 'Oră EF recurentă — neimplementat (501)' })
  createClass(): never {
    notImplemented();
  }

  @Delete('schedule/recurrences/:id')
  @ApiOperation({
    operationId: 'deleteScheduleRecurrence',
    summary: 'Șterge o oră EF recurentă — neimplementat (501)',
  })
  deleteRecurrence(@Param('id', UuidParamPipe) _id: string): never {
    notImplemented();
  }
}
