import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsISO8601, IsOptional, Matches } from 'class-validator';
import { ROLES } from '../../../database/enums';
import type { Role } from '../../../database/enums';
import { WaitlistEntryResponse } from './waitlist.dto';

export class AdminWaitlistQueryDto {
  @ApiPropertyOptional({
    format: 'date',
    example: '2026-11-12',
    description: 'Implicit toate zilele de azi încolo.',
  })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsISO8601({ strict: true })
  date?: string;
}

/** `AdminWaitlistEntry` schema: an entry with the person who waits. */
export class AdminWaitlistEntryResponse extends WaitlistEntryResponse {
  @ApiProperty({ example: 'Ion Popescu' }) user_name: string;
  @ApiProperty({ enum: ROLES }) user_role: Role;
  @ApiProperty({ format: 'date-time' }) created_at: string;
}
