import { Inject, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import type { AuthUser } from '../../common/auth/auth.types';
import { AppException } from '../../common/errors/app.exception';
import { isTransientPgError } from '../../common/db/transient';
import { pgErrorCode, PG_EXCLUSION_VIOLATION } from '../../common/errors/all-exceptions.filter';
import { Page, PageQueryDto, pageOf, pageOffset } from '../../common/http/pagination';
import { addHours, monthOf, toIsoInZone, toIsoOrNull } from '../../common/time';
import { APP_CONFIG } from '../../config/configuration';
import type { AppConfig } from '../../config/configuration';
import { BLOCK_LEVEL } from '../../database/enums';
import type { BlockKind, OccupancyKind, Role } from '../../database/enums';
import { AuditService } from '../audit/audit.service';
import { hasQuota } from '../bookings/booking-rules';
import { OccupancyEventsService } from '../events/occupancy-events.service';
import type { CancelledBooking } from '../jobs/queues';
import { QuotaService } from '../quota/quota.service';
import { SettingsService } from '../settings/settings.service';
import {
  BlockCreateDto,
  BlockResponse,
  BlockResultResponse,
  DeliveryStatusResponse,
  ListBlocksQueryDto,
} from './dto/block.dto';
import { EventCreateDto, EventResponse, EventResultResponse } from './dto/event.dto';

interface BlockRow {
  id: string;
  resource_id: string;
  kind: BlockKind;
  start: Date;
  end: Date | null;
  reason: string | null;
  recurrence_id: string | null;
  created_by: string | null;
}

interface OverlapRow {
  id: string;
  kind: OccupancyKind;
  user_id: string | null;
  role: Role | null;
  start: Date;
  end: Date | null;
}

interface EventRow {
  id: string;
  reason: string | null;
  start: Date;
  end: Date;
  created_by: string | null;
  resources: { id: string; parent_id: string | null }[];
}

/** What one occupancy row of a block or an event needs. */
interface BlockInput {
  resource_id: string;
  kind: BlockKind;
  reason: string;
}

const BLOCK_SELECT = `SELECT id, resource_id, kind, lower(period) AS start, upper(period) AS "end", reason, recurrence_id, created_by
  FROM occupancy`;
const MAX_ATTEMPTS = 3;

/** SDD module "Blocări" (FR-22, FR-40 – FR-42, SDD 7.3). */
@Injectable()
export class BlocksService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly quota: QuotaService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly events: OccupancyEventsService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  private get zone(): string {
    return this.config.facilityTimezone;
  }

  toResponse(row: BlockRow): BlockResponse {
    return {
      id: row.id,
      resource_id: row.resource_id,
      kind: row.kind,
      start: toIsoInZone(row.start, this.zone),
      end: toIsoOrNull(row.end, this.zone),
      reason: row.reason ?? '',
      recurrence_id: row.recurrence_id,
      created_by: row.created_by ?? '',
    };
  }

  async list(query: ListBlocksQueryDto): Promise<Page<BlockResponse>> {
    const where = [`kind <> 'booking'`, `status = 'active'`];
    const params: unknown[] = [];
    if (query.resource) where.push(`resource_id = $${params.push(query.resource)}`);
    if (query.kind) where.push(`kind = $${params.push(query.kind)}`);
    if (query.from || query.to) {
      where.push(
        `period && tstzrange($${params.push(query.from ?? null)}, $${params.push(query.to ?? null)}, '[)')`,
      );
    }
    const { skip, take } = pageOffset(query);
    const sqlWhere = where.join(' AND ');
    const [rows, count]: [BlockRow[], { n: string }[]] = await Promise.all([
      this.dataSource.query(
        `${BLOCK_SELECT} WHERE ${sqlWhere} ORDER BY lower(period) DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, take, skip],
      ),
      this.dataSource.query(`SELECT count(*) AS n FROM occupancy WHERE ${sqlWhere}`, params),
    ]);
    return pageOf(
      query,
      rows.map((r) => this.toResponse(r)),
      Number(count[0].n),
    );
  }

  /**
   * SDD 7.3 in one transaction: lock overlapping rows, refuse a same/higher-level block (409), supersede
   * lower-level blocks (SRS 9.1), cancel overlapping bookings with a quota refund, insert the block.
   * Notifications with alternatives are sent by the worker after commit.
   */
  async create(actor: AuthUser, dto: BlockCreateDto, now = new Date()): Promise<BlockResultResponse> {
    if (dto.recurrence) {
      throw new AppException('NOT_IMPLEMENTED', {
        message_ro: 'Blocările recurente nu sunt încă disponibile.',
        message_en: 'Recurring blocks are not available yet.',
      });
    }
    const start = dto.start ? new Date(dto.start) : now;
    const end = dto.end ? new Date(dto.end) : null;
    if (end && end <= start) {
      throw new AppException('VALIDATION_FAILED', { details: { fields: { end: ['must be after start'] } } });
    }
    const targets = await this.withLanes([dto.resource_id]);
    const result = await this.occupy(actor, targets, dto, start, end);
    return {
      block: this.toResponse(result.block),
      cancelled_bookings_count: result.cancelled.length,
      superseded_blocks_count: result.superseded,
      notified_users_count: result.notified,
    };
  }

  /** The resources plus the lanes of the pools among them: a pool (group) has no bookings of its own. */
  private async withLanes(ids: string[]): Promise<string[]> {
    const found: { id: string }[] = await this.dataSource.query(
      `SELECT id FROM resources WHERE id = ANY($1::uuid[])`,
      [ids],
    );
    if (found.length < new Set(ids).size) throw new AppException('NOT_FOUND');
    const lanes: { id: string }[] = await this.dataSource.query(
      `SELECT l.id FROM resources l WHERE l.parent_id = ANY($1::uuid[]) ORDER BY l.parent_id, l.lane_number`,
      [ids],
    );
    return [...new Set([...ids, ...lanes.map((l) => l.id)])];
  }

  /**
   * One occupancy row on every target, all or none, then the notifications. `check` runs first in the same
   * transaction; `block` is the row of the first target.
   */
  private async occupy(
    actor: AuthUser,
    targets: string[],
    input: Omit<BlockInput, 'resource_id'>,
    start: Date,
    end: Date | null,
    check?: (em: EntityManager) => Promise<void>,
  ): Promise<{ block: BlockRow; cancelled: CancelledBooking[]; superseded: number; notified: number }> {
    for (let attempt = 1; ; attempt++) {
      try {
        const result = await this.dataSource.transaction(async (em) => {
          await check?.(em);
          const parts: Awaited<ReturnType<BlocksService['createInTransaction']>>[] = [];
          for (const resourceId of targets) {
            const row = { resource_id: resourceId, kind: input.kind, reason: input.reason };
            parts.push(await this.createInTransaction(em, actor, row, start, end));
          }
          // An event is one entry, whatever the number of resources; every other block has its own.
          if (input.kind === 'event') {
            await this.audit.record(
              {
                actorId: actor.id,
                action: 'event.create',
                entity: 'occupancy',
                entityId: parts[0].block.id,
                after: {
                  resource_ids: targets,
                  kind: input.kind,
                  start: start.toISOString(),
                  end: end?.toISOString() ?? null,
                  reason: input.reason,
                  cancelled_booking_ids: parts.flatMap((p) => p.cancelled.map((b) => b.id)),
                },
              },
              em,
            );
          }
          return {
            block: parts[0].block,
            cancelled: parts.flatMap((p) => p.cancelled),
            superseded: parts.reduce((n, p) => n + p.superseded, 0),
          };
        });
        await this.events.bookingsCancelled(
          result.cancelled,
          { source: input.kind, reason: input.reason, blockId: result.block.id },
          false,
        );
        await this.events.slotsChanged(
          targets.map((resourceId) => ({ resourceId, start, end, status: 'blocked' as const })),
        );
        return { ...result, notified: new Set(result.cancelled.map((b) => b.userId).filter(Boolean)).size };
      } catch (err) {
        // A booking committed (or was being inserted) between our lock and the insert: run the algorithm again.
        const retryable = pgErrorCode(err) === PG_EXCLUSION_VIOLATION || isTransientPgError(err);
        if (!retryable || attempt >= MAX_ATTEMPTS) throw err;
      }
    }
  }

  private async createInTransaction(
    em: EntityManager,
    actor: AuthUser,
    dto: BlockInput,
    start: Date,
    end: Date | null,
  ): Promise<{ block: BlockRow; cancelled: CancelledBooking[]; superseded: number }> {
    const overlapping: OverlapRow[] = await em.query(
      `SELECT o.id, o.kind, o.user_id, u.role, lower(o.period) AS start, upper(o.period) AS "end"
       FROM occupancy o LEFT JOIN users u ON u.id = o.user_id
       WHERE o.resource_id = $1 AND o.status = 'active' AND o.period && tstzrange($2, $3, '[)')
       FOR UPDATE OF o`,
      [dto.resource_id, start, end],
    );
    const level = BLOCK_LEVEL[dto.kind];
    const blocks = overlapping.filter((o) => o.kind !== 'booking');
    if (blocks.some((b) => BLOCK_LEVEL[b.kind as BlockKind] >= level))
      throw new AppException('BLOCK_CONFLICT');
    const bookings = overlapping.filter((o) => o.kind === 'booking');

    if (blocks.length) {
      await em.query(
        `UPDATE occupancy SET status = 'cancelled', cancel_source = $2 WHERE id = ANY($1::uuid[])`,
        [blocks.map((b) => b.id), dto.kind],
      );
    }
    if (bookings.length) {
      await em.query(
        `UPDATE occupancy SET status = 'cancelled', cancel_source = $2, reason = $3 WHERE id = ANY($1::uuid[])`,
        [bookings.map((b) => b.id), dto.kind, dto.reason],
      );
      // FR-27: entries cancelled by the facility are always returned.
      for (const b of bookings) {
        if (hasQuota(b.role) && b.user_id)
          await this.quota.refund(b.user_id, monthOf(b.start, this.zone), em);
      }
    }

    const [block]: BlockRow[] = await em.query(
      `INSERT INTO occupancy (resource_id, period, kind, created_by, reason)
       VALUES ($1, tstzrange($2, $3, '[)'), $4, $5, $6)
       RETURNING id, resource_id, kind, lower(period) AS start, upper(period) AS "end", reason, recurrence_id, created_by`,
      [dto.resource_id, start, end, dto.kind, actor.id, dto.reason],
    );
    // `occupy` writes the entry of an event.
    if (dto.kind !== 'event')
      await this.audit.record(
        {
          actorId: actor.id,
          action: 'block.create',
          entity: 'occupancy',
          entityId: block.id,
          after: {
            resource_id: dto.resource_id,
            kind: dto.kind,
            start: start.toISOString(),
            end: end?.toISOString() ?? null,
            reason: dto.reason,
            cancelled_booking_ids: bookings.map((b) => b.id),
            superseded_block_ids: blocks.map((b) => b.id),
          },
        },
        em,
      );
    return {
      block,
      superseded: blocks.length,
      cancelled: bookings.map((b) => ({
        id: b.id,
        userId: b.user_id,
        resourceId: dto.resource_id,
        start: b.start,
        end: b.end!,
      })),
    };
  }

  /** FR-21: current and upcoming events, soonest first; the rows of one event are grouped together. */
  async listEvents(query: PageQueryDto, now = new Date()): Promise<Page<EventResponse>> {
    const { skip, take } = pageOffset(query);
    const from = `FROM occupancy o JOIN resources r ON r.id = o.resource_id
      WHERE o.kind = 'event' AND o.status = 'active' AND upper(o.period) > $1
      GROUP BY o.reason, o.period, o.created_by`;
    const [rows, count]: [EventRow[], { n: string }[]] = await Promise.all([
      this.dataSource.query(
        `SELECT (array_agg(o.id ORDER BY o.id))[1] AS id, o.reason, lower(o.period) AS start, upper(o.period) AS "end",
                o.created_by, json_agg(json_build_object('id', r.id, 'parent_id', r.parent_id) ORDER BY r.name) AS resources
         ${from} ORDER BY lower(o.period), o.reason, id LIMIT $2 OFFSET $3`,
        [now, take, skip],
      ),
      this.dataSource.query(`SELECT count(*) AS n FROM (SELECT 1 ${from}) e`, [now]),
    ]);
    return pageOf(
      query,
      rows.map((r) => {
        const ids = new Set(r.resources.map((x) => x.id));
        return {
          id: r.id,
          reason: r.reason ?? '',
          // The lanes of a chosen pool are implied.
          resource_ids: r.resources.filter((x) => !x.parent_id || !ids.has(x.parent_id)).map((x) => x.id),
          start: toIsoInZone(r.start, this.zone),
          end: toIsoInZone(r.end, this.zone),
          created_by: r.created_by ?? '',
        };
      }),
      Number(count[0].n),
    );
  }

  /**
   * FR-21/FR-22: an event on one or more resources, any time ahead. Nothing is cancelled until the admin has
   * seen the overlapping bookings and sends `confirm_conflicts`. A PE class, another event or a block refuses it.
   */
  async createEvent(actor: AuthUser, dto: EventCreateDto, now = new Date()): Promise<EventResultResponse> {
    const start = new Date(dto.start);
    const end = new Date(dto.end);
    const fields: Record<string, string[]> = {};
    if (start <= now) fields.start = ['must be in the future'];
    if (end <= start) fields.end = ['must be after start'];
    if (Object.keys(fields).length) throw new AppException('VALIDATION_FAILED', { details: { fields } });

    const targets = await this.withLanes(dto.resource_ids);
    const result = await this.occupy(
      actor,
      targets,
      { kind: 'event', reason: dto.reason },
      start,
      end,
      async (em) => {
        const rows: (OverlapRow & { resource_id: string; holder_name: string | null })[] = await em.query(
          `SELECT o.id, o.kind, o.user_id, o.resource_id, u.full_name AS holder_name,
                  lower(o.period) AS start, upper(o.period) AS "end"
           FROM occupancy o LEFT JOIN users u ON u.id = o.user_id
           WHERE o.resource_id = ANY($1::uuid[]) AND o.status = 'active' AND o.period && tstzrange($2, $3, '[)')
           ORDER BY lower(o.period), o.id
           FOR UPDATE OF o`,
          [targets, start, end],
        );
        const block = rows.find((r) => r.kind !== 'booking');
        if (block)
          throw new AppException('BLOCK_CONFLICT', {
            details: { resource_id: block.resource_id, kind: block.kind },
          });
        if (rows.length && !dto.confirm_conflicts)
          throw new AppException('CONFLICTS_NEED_CONFIRMATION', {
            extra: {
              conflicts: rows.map((r) => ({
                booking_id: r.id,
                resource_id: r.resource_id,
                start: toIsoInZone(r.start, this.zone),
                end: toIsoInZone(r.end!, this.zone),
                ...(r.holder_name ? { holder_name: r.holder_name } : {}),
              })),
            },
          });
      },
    );
    return {
      event: {
        id: result.block.id,
        reason: dto.reason,
        resource_ids: dto.resource_ids,
        start: toIsoInZone(start, this.zone),
        end: toIsoInZone(end, this.zone),
        created_by: actor.id,
      },
      cancelled_bookings_count: result.cancelled.length,
      notified_users_count: result.notified,
    };
  }

  /** Cancels an event on all its resources; one that has already ended is not found. */
  removeEvent(actor: AuthUser, id: string, now = new Date()): Promise<void> {
    return this.end(actor, id, now, true);
  }

  /**
   * Ends the block (or removes it if it has not started) and offers the freed time to the waitlist.
   * Bookings it cancelled are not restored (spec).
   */
  remove(actor: AuthUser, id: string, now = new Date()): Promise<void> {
    return this.end(actor, id, now, false);
  }

  private async end(actor: AuthUser, id: string, now: Date, wholeEvent: boolean): Promise<void> {
    const affected: string[] = [];
    const { block, freedFrom } = await this.dataSource.transaction(async (em) => {
      const rows: BlockRow[] = await em.query(
        `${BLOCK_SELECT} WHERE id = $1 AND kind <> 'booking' AND status = 'active' FOR UPDATE`,
        [id],
      );
      const current = rows[0];
      if (!current) throw new AppException('NOT_FOUND');
      if (wholeEvent && (current.kind !== 'event' || !current.end || current.end <= now))
        throw new AppException('NOT_FOUND');
      // Block on a pool: the identical blocks created on its lanes are ended together with it.
      // A whole event also takes its other resources.
      const peers: { id: string; resource_id: string }[] = await em.query(
        `SELECT o.id, o.resource_id FROM occupancy o JOIN resources r ON r.id = o.resource_id
         WHERE ${wholeEvent ? 'o.resource_id <> $1' : 'r.parent_id = $1'} AND o.kind = $2 AND o.status = 'active'
           AND lower(o.period) = $3 AND upper(o.period) IS NOT DISTINCT FROM $4
           AND o.created_by IS NOT DISTINCT FROM $5 AND o.reason IS NOT DISTINCT FROM $6
         FOR UPDATE OF o`,
        [current.resource_id, current.kind, current.start, current.end, current.created_by, current.reason],
      );
      affected.push(...peers.map((p) => p.resource_id));
      const ids = [id, ...peers.map((p) => p.id)];
      if (current.start > now) {
        await em.query(
          `UPDATE occupancy SET status = 'cancelled', cancel_source = 'admin' WHERE id = ANY($1::uuid[])`,
          [ids],
        );
      } else {
        await em.query(
          `UPDATE occupancy SET period = tstzrange(lower(period), $2, '[)') WHERE id = ANY($1::uuid[])`,
          [ids, now],
        );
      }
      await this.audit.record(
        {
          actorId: actor.id,
          action: wholeEvent ? 'event.delete' : 'block.delete',
          entity: 'occupancy',
          entityId: id,
          before: {
            start: current.start.toISOString(),
            end: current.end?.toISOString() ?? null,
            kind: current.kind,
            reason: current.reason,
            resource_ids: [current.resource_id, ...peers.map((p) => p.resource_id)],
          },
        },
        em,
      );
      return { block: current, freedFrom: current.start > now ? current.start : now };
    });
    // An open-ended block frees everything up to the longest booking window.
    const rules = await this.settings.rules();
    const freedTo = block.end ?? addHours(now, rules.booking_window_days_teacher * 24);
    if (freedTo > freedFrom) {
      for (const resourceId of [block.resource_id, ...affected])
        await this.events.periodFreed(resourceId, freedFrom, freedTo);
    }
  }

  /** "Anunțați / livrați" counter (FR-41, NFR-03), from the worker's `notifications` rows. */
  async delivery(id: string): Promise<DeliveryStatusResponse> {
    const exists: unknown[] = await this.dataSource.query(
      `SELECT 1 FROM occupancy WHERE id = $1 AND kind <> 'booking'`,
      [id],
    );
    if (!exists.length) throw new AppException('NOT_FOUND');
    const [totals]: { notified: string; delivered: string }[] = await this.dataSource.query(
      `SELECT count(DISTINCT user_id) AS notified,
              count(DISTINCT user_id) FILTER (WHERE delivered_at IS NOT NULL) AS delivered
       FROM notifications WHERE block_id = $1`,
      [id],
    );
    const channels: { channel: 'push' | 'email' | 'sms'; n: string }[] = await this.dataSource.query(
      `SELECT channel, count(*) AS n FROM notifications WHERE block_id = $1 AND delivered_at IS NOT NULL GROUP BY channel`,
      [id],
    );
    const notified = Number(totals?.notified ?? 0);
    const delivered = Number(totals?.delivered ?? 0);
    const by = { push: 0, email: 0, sms: 0 };
    for (const c of channels) by[c.channel] = Number(c.n);
    return {
      notified,
      delivered,
      // Reached on no channel; a user without push who got the email is not a failure.
      failed: notified - delivered,
      by_channel: by,
    };
  }
}
