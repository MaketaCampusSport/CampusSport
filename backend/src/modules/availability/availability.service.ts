import { Inject, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import type { AuthUser } from '../../common/auth/auth.types';
import { AppException } from '../../common/errors/app.exception';
import { dayBounds } from '../../common/time';
import { APP_CONFIG } from '../../config/configuration';
import type { AppConfig } from '../../config/configuration';
import { Resource } from '../../database/entities';
import { hasQuota, mayOverlapOwnBookings } from '../bookings/booking-rules';
import type { QuotaCounters } from '../bookings/booking-rules';
import { CatalogService } from '../catalog/catalog.service';
import { QuotaService } from '../quota/quota.service';
import { SettingsService } from '../settings/settings.service';
import type { Interval } from './slots';
import { buildGrid, GridOccupancy, ResourceAvailabilityView } from './grid';

export interface AvailabilityView {
  date: string;
  resources: ResourceAvailabilityView[];
}

@Injectable()
export class AvailabilityService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly catalog: CatalogService,
    private readonly quota: QuotaService,
    private readonly settings: SettingsService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** `resource` (SDD route) or `sport` (all compatible resources, FR-11); neither is a 400. */
  async getAvailability(
    query: { resource?: string; sport?: string; date: string },
    caller?: AuthUser,
    now = new Date(),
  ): Promise<AvailabilityView> {
    const resources = await this.resolveResources(query, caller);
    return { date: query.date, resources: await this.gridFor(resources, query.date, caller, now) };
  }

  /** The slot grid of the given resources for one day, as `GET /availability` shows it to `caller`. */
  async gridFor(
    resources: Resource[],
    date: string,
    caller?: AuthUser,
    now = new Date(),
  ): Promise<ResourceAvailabilityView[]> {
    const zone = this.config.facilityTimezone;
    const { start, end } = dayBounds(date, zone);
    const [occupancies, rules, parentNames] = await Promise.all([
      this.loadOccupancies(resources, start, end),
      this.settings.rules(),
      this.loadParentNames(resources),
    ]);

    let quota: QuotaCounters = { used: 0, refunded: 0 };
    let activeBookings = 0;
    let ownBookings: Interval[] = [];
    if (caller) {
      [quota, activeBookings, ownBookings] = await Promise.all([
        hasQuota(caller.role) ? this.quota.counters(caller.id, `${date.slice(0, 7)}-01`) : quota,
        this.quota.activeBookings(caller.id, now),
        mayOverlapOwnBookings(caller.role) ? [] : this.quota.bookingsBetween(caller.id, start, end),
      ]);
    }

    return buildGrid({
      resources,
      parentNames,
      occupancies,
      date,
      zone,
      now,
      rules,
      caller,
      quota,
      activeBookings,
      ownBookings,
    });
  }

  private async resolveResources(
    query: { resource?: string; sport?: string },
    caller?: AuthUser,
  ): Promise<Resource[]> {
    if (query.resource) {
      const resource = await this.catalog.getResource(query.resource, caller);
      // A pool is not bookable as a whole: asking for it returns the grids of its lanes.
      const lanes = await this.dataSource.getRepository(Resource).find({
        where: { parentId: resource.id, active: true },
        relations: { sports: true },
        order: { laneNumber: 'ASC' },
      });
      return lanes.length ? lanes : [resource];
    }
    if (query.sport) {
      await this.catalog.getSport(query.sport);
      return this.catalog.findResources({ sportId: query.sport });
    }
    throw new AppException('BAD_REQUEST', {
      message_ro: 'Alege o resursă sau un sport.',
      message_en: 'Choose a resource or a sport.',
    });
  }

  /** Names of the pools whose lanes are in the grid, so the app can group the lanes under their pool. */
  private async loadParentNames(resources: Resource[]): Promise<Map<string, string>> {
    const ids = [...new Set(resources.map((r) => r.parentId).filter((id): id is string => !!id))];
    if (!ids.length) return new Map();
    const rows: { id: string; name: string }[] = await this.dataSource.query(
      `SELECT id, name FROM resources WHERE id = ANY($1::uuid[])`,
      [ids],
    );
    return new Map(rows.map((r) => [r.id, r.name]));
  }

  private async loadOccupancies(resources: Resource[], start: Date, end: Date): Promise<GridOccupancy[]> {
    if (!resources.length) return [];
    const rows: {
      id: string;
      resource_id: string;
      start: Date;
      end: Date | null;
      kind: GridOccupancy['kind'];
      user_id: string | null;
      full_name: string | null;
      role: GridOccupancy['holderRole'];
      reason: string | null;
    }[] = await this.dataSource.query(
      `SELECT o.id, o.resource_id, lower(o.period) AS start, upper(o.period) AS "end", o.kind, o.user_id,
              u.full_name, u.role, o.reason
       FROM occupancy o LEFT JOIN users u ON u.id = o.user_id
       WHERE o.resource_id = ANY($1::uuid[]) AND o.status = 'active' AND o.period && tstzrange($2, $3)
       ORDER BY lower(o.period)`,
      [resources.map((r) => r.id), start, end],
    );
    return rows.map((r) => ({
      id: r.id,
      resourceId: r.resource_id,
      start: r.start,
      end: r.end,
      kind: r.kind,
      userId: r.user_id,
      holderName: r.full_name,
      holderRole: r.role,
      eventName: r.kind === 'event' ? r.reason : null,
    }));
  }

  /** For SSE: the resource must exist (404 otherwise). */
  async assertResource(id: string, caller?: AuthUser): Promise<void> {
    await this.catalog.getResource(id, caller);
  }
}
