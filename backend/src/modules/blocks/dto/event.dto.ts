import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';

/** `EventCreate` schema. */
export class EventCreateDto {
  @ApiProperty({ type: [String], format: 'uuid', minItems: 1, maxItems: 50, uniqueItems: true })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  resource_ids: string[];

  @ApiProperty({ example: 'Campionatul universitar de baschet', maxLength: 500 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  reason: string;

  @ApiProperty({ format: 'date-time', example: '2027-03-20T09:00:00+02:00' })
  @IsISO8601({ strict: true })
  start: string;

  @ApiProperty({ format: 'date-time', example: '2027-03-20T18:00:00+02:00' })
  @IsISO8601({ strict: true })
  end: string;

  @ApiPropertyOptional({ default: false, description: '`true` anulează rezervările suprapuse.' })
  @IsOptional()
  @IsBoolean()
  confirm_conflicts?: boolean;
}

/** `Event` schema: the occupancy rows with the same name, interval and author, as one event. */
export class EventResponse {
  @ApiProperty({ format: 'uuid' }) id: string;
  @ApiProperty({ example: 'Campionatul universitar de baschet' }) reason: string;
  @ApiProperty({ type: [String], format: 'uuid' }) resource_ids: string[];
  @ApiProperty({ format: 'date-time' }) start: string;
  @ApiProperty({ format: 'date-time' }) end: string;
  @ApiProperty({ format: 'uuid' }) created_by: string;
}

/** `EventResult` schema. */
export class EventResultResponse {
  @ApiProperty({ type: EventResponse }) event: EventResponse;
  @ApiProperty({ example: 6 }) cancelled_bookings_count: number;
  @ApiProperty({ example: 6 }) notified_users_count: number;
}

export class EventPage {
  @ApiProperty() page: number;
  @ApiProperty() page_size: number;
  @ApiProperty() total: number;
  @ApiProperty({ type: [EventResponse] }) items: EventResponse[];
}
