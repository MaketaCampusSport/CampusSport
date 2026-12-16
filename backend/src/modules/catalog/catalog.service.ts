import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import type { AuthUser } from '../../common/auth/auth.types';
import { AppException } from '../../common/errors/app.exception';
import { Resource, Sport } from '../../database/entities';
import type { WeeklyHours } from '../../database/entities';
import { AuditService } from '../audit/audit.service';
import { invalidRanges } from '../availability/slots';
import { SettingsService } from '../settings/settings.service';
import {
  EquipmentResponse,
  ResourceCreateDto,
  ResourcePatchDto,
  ResourceResponse,
  SportInputDto,
  SportResponse,
  toResourceResponse,
  toSportResponse,
} from './dto/catalog.dto';

function validationError(fields: Record<string, string[]>): AppException {
  return new AppException('VALIDATION_FAILED', { details: { fields } });
}

/** SDD module "Catalog": sports, resources, equipment, opening hours (FR-04, FR-06 – FR-08, FR-39). */
/** Every pool gets this many lanes when it is created (v1.0 decision). */
export const POOL_LANES = 4;

/** A resource whose type is a swimming pool ("bazin", case and spaces ignored). */
export function isPoolType(type: string | null | undefined): boolean {
  return (type ?? '').trim().toLowerCase() === 'bazin';
}

@Injectable()
export class CatalogService {
  constructor(
    @InjectRepository(Sport) private readonly sports: Repository<Sport>,
    @InjectRepository(Resource) private readonly resources: Repository<Resource>,
    private readonly dataSource: DataSource,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
  ) {}

  // ---------- Sports ----------

  async listSports(): Promise<SportResponse[]> {
    const rows = await this.sports.find({ order: { nameRo: 'ASC' } });
    return rows.map(toSportResponse);
  }

  async getSport(id: string): Promise<Sport> {
    const sport = await this.sports.findOneBy({ id });
    if (!sport) throw new AppException('NOT_FOUND');
    return sport;
  }

  /** The equipment catalog, in display order (`GET /equipment`). */
  listEquipment(): Promise<EquipmentResponse[]> {
    return this.dataSource.query(`SELECT code, name_ro, name_en FROM equipment ORDER BY position, code`);
  }

  async createSport(actor: AuthUser, dto: SportInputDto): Promise<SportResponse> {
    return this.dataSource.transaction(async (em) => {
      await this.checkEquipment(em, 'required_equipment', dto.required_equipment);
      const sport = await em.getRepository(Sport).save({
        nameRo: dto.name_ro,
        nameEn: dto.name_en,
        icon: dto.icon,
        requiredEquipment: dto.required_equipment,
      });
      const after = toSportResponse(sport);
      await this.audit.record(
        {
          actorId: actor.id,
          action: 'sport.create',
          entity: 'sport',
          entityId: sport.id,
          after: { ...after },
        },
        em,
      );
      return after;
    });
  }

  async updateSport(actor: AuthUser, id: string, dto: SportInputDto): Promise<SportResponse> {
    return this.dataSource.transaction(async (em) => {
      const repo = em.getRepository(Sport);
      const sport = await repo.findOneBy({ id });
      if (!sport) throw new AppException('NOT_FOUND');
      await this.checkEquipment(em, 'required_equipment', dto.required_equipment);
      const before = toSportResponse(sport);
      Object.assign(sport, {
        nameRo: dto.name_ro,
        nameEn: dto.name_en,
        icon: dto.icon,
        requiredEquipment: dto.required_equipment,
      });
      const after = toSportResponse(await repo.save(sport));
      await this.audit.record(
        {
          actorId: actor.id,
          action: 'sport.update',
          entity: 'sport',
          entityId: id,
          before: { ...before },
          after: { ...after },
        },
        em,
      );
      return after;
    });
  }

  // ---------- Resources ----------

  /** With `sportId`, only resources allowed for the sport AND having all its required equipment (SRS 9.5). */
  async findResources(options: {
    sportId?: string;
    includeInactive?: boolean;
    ids?: string[];
  }): Promise<Resource[]> {
    const qb = this.resources
      .createQueryBuilder('r')
      .leftJoinAndSelect('r.sports', 's')
      .orderBy('r.name', 'ASC')
      .addOrderBy('s.id', 'ASC');
    if (!options.includeInactive) qb.andWhere('r.active = true');
    if (options.ids) qb.andWhere('r.id IN (:...ids)', { ids: options.ids.length ? options.ids : [null] });
    if (options.sportId) {
      qb.andWhere(
        `EXISTS (SELECT 1 FROM resource_sports rs JOIN sports sp ON sp.id = rs.sport_id
                 WHERE rs.resource_id = r.id AND rs.sport_id = :sportId AND r.equipment @> sp.required_equipment)`,
        { sportId: options.sportId },
      );
    }
    return qb.getMany();
  }

  async listResources(
    caller: AuthUser | undefined,
    sportId?: string,
    includeInactive?: boolean,
  ): Promise<ResourceResponse[]> {
    const rows = await this.findResources({
      sportId,
      includeInactive: includeInactive && caller?.role === 'admin',
    });
    return rows.map(toResourceResponse);
  }

  /** Inactive resources are visible only to administrators. */
  async getResource(id: string, caller?: AuthUser): Promise<Resource> {
    const resource = await this.resources.findOne({ where: { id }, relations: { sports: true } });
    if (!resource || (!resource.active && caller?.role !== 'admin')) throw new AppException('NOT_FOUND');
    return resource;
  }

  async createResource(actor: AuthUser, dto: ResourceCreateDto): Promise<ResourceResponse> {
    const rules = await this.settings.rules();
    const externalAccess = dto.external_access ?? 'leftover';
    this.checkSchedules(
      dto.opening_hours as WeeklyHours,
      externalAccess,
      dto.external_access_windows as WeeklyHours | null | undefined,
    );
    return this.dataSource.transaction(async (em) => {
      const sports = await this.loadSports(em.getRepository(Sport), dto.sport_ids);
      await this.checkLane(em, null, dto.parent_id ?? null, dto.lane_number ?? null);
      await this.checkEquipment(em, 'equipment', dto.equipment ?? []);
      // A new pool is a group: its sports go to the lanes created with it, the pool itself is not bookable.
      const pool = isPoolType(dto.type) && !dto.parent_id;
      const repo = em.getRepository(Resource);
      const common = {
        location: dto.location,
        photoUrl: dto.photo_url ?? null,
        openingHours: dto.opening_hours as WeeklyHours,
        slotMinutes: dto.slot_minutes ?? rules.default_slot_minutes,
        externalAccess,
        externalAccessWindows: (dto.external_access_windows as WeeklyHours | null | undefined) ?? null,
        active: dto.active ?? true,
      };
      const saved = await repo.save(
        repo.create({
          ...common,
          name: dto.name,
          type: dto.type,
          capacity: dto.capacity,
          equipment: dto.equipment ?? [],
          parentId: dto.parent_id ?? null,
          laneNumber: dto.lane_number ?? null,
          sports: pool ? [] : sports,
        }),
      );
      if (pool) {
        for (let n = 1; n <= POOL_LANES; n++) {
          const lane = await repo.save(
            repo.create({
              ...common,
              name: `${dto.name} · Culoar ${n}`,
              type: 'culoar',
              capacity: Math.max(1, Math.ceil(dto.capacity / POOL_LANES)),
              equipment: ['culoar'],
              parentId: saved.id,
              laneNumber: n,
              sports,
            }),
          );
          await this.audit.record(
            {
              actorId: actor.id,
              action: 'resource.create',
              entity: 'resource',
              entityId: lane.id,
              after: { ...toResourceResponse(lane) },
            },
            em,
          );
        }
      }
      const after = toResourceResponse(saved);
      await this.audit.record(
        {
          actorId: actor.id,
          action: 'resource.create',
          entity: 'resource',
          entityId: saved.id,
          after: { ...after },
        },
        em,
      );
      return after;
    });
  }

  /** Deactivation is `active = false`; future bookings are handled separately with a block (spec). */
  async updateResource(actor: AuthUser, id: string, dto: ResourcePatchDto): Promise<ResourceResponse> {
    return this.dataSource.transaction(async (em) => {
      const repo = em.getRepository(Resource);
      const resource = await repo.findOne({ where: { id }, relations: { sports: true } });
      if (!resource) throw new AppException('NOT_FOUND');
      const before = toResourceResponse(resource);

      const patch: Partial<Resource> = {};
      if (dto.name !== undefined) patch.name = dto.name;
      if (dto.type !== undefined) patch.type = dto.type;
      if (dto.location !== undefined) patch.location = dto.location;
      if (dto.photo_url !== undefined) patch.photoUrl = dto.photo_url;
      if (dto.capacity !== undefined) patch.capacity = dto.capacity;
      if (dto.equipment !== undefined) patch.equipment = dto.equipment;
      if (dto.opening_hours !== undefined) patch.openingHours = dto.opening_hours as WeeklyHours;
      if (dto.slot_minutes !== undefined) patch.slotMinutes = dto.slot_minutes;
      if (dto.external_access !== undefined) patch.externalAccess = dto.external_access;
      if (dto.external_access_windows !== undefined)
        patch.externalAccessWindows = dto.external_access_windows as WeeklyHours | null;
      if (dto.active !== undefined) patch.active = dto.active;
      if (dto.parent_id !== undefined) patch.parentId = dto.parent_id;
      if (dto.lane_number !== undefined) patch.laneNumber = dto.lane_number;
      Object.assign(resource, patch);
      this.checkSchedules(resource.openingHours, resource.externalAccess, resource.externalAccessWindows);
      if (dto.parent_id !== undefined || dto.lane_number !== undefined)
        await this.checkLane(em, id, resource.parentId ?? null, resource.laneNumber ?? null);
      if (dto.equipment !== undefined) await this.checkEquipment(em, 'equipment', dto.equipment);
      if (dto.sport_ids !== undefined)
        resource.sports = await this.loadSports(em.getRepository(Sport), dto.sport_ids);

      const after = toResourceResponse(await repo.save(resource));
      // Switching a pool off switches its lanes off too.
      if (dto.active === false)
        await em.query(`UPDATE resources SET active = false WHERE parent_id = $1`, [id]);
      await this.audit.record(
        {
          actorId: actor.id,
          action: 'resource.update',
          entity: 'resource',
          entityId: id,
          before: { ...before },
          after: { ...after },
        },
        em,
      );
      return after;
    });
  }

  /**
   * A lane belongs to a group (never to another lane) and its number is free in that group.
   * `parent_id` and `lane_number` go together; both null means a normal resource or a group.
   */
  private async checkLane(
    em: EntityManager,
    selfId: string | null,
    parentId: string | null,
    laneNumber: number | null,
  ): Promise<void> {
    const fields: Record<string, string[]> = {};
    if ((parentId === null) !== (laneNumber === null)) {
      fields.lane_number = ['parent_id and lane_number must be sent together'];
    } else if (parentId !== null && laneNumber !== null) {
      const parents: { id: string; parent_id: string | null }[] = await em.query(
        `SELECT id, parent_id FROM resources WHERE id = $1`,
        [parentId],
      );
      if (!parents.length) fields.parent_id = ['unknown resource'];
      else if (parentId === selfId) fields.parent_id = ['a resource cannot be its own group'];
      else if (parents[0].parent_id !== null) fields.parent_id = ['a lane cannot be a group'];
      const taken: unknown[] = await em.query(
        `SELECT 1 FROM resources WHERE parent_id = $1 AND lane_number = $2 AND ($3::uuid IS NULL OR id <> $3::uuid)`,
        [parentId, laneNumber, selfId],
      );
      if (taken.length) fields.lane_number = ['lane number already used in this group'];
      if (selfId) {
        const children: unknown[] = await em.query(`SELECT 1 FROM resources WHERE parent_id = $1 LIMIT 1`, [
          selfId,
        ]);
        if (children.length) fields.parent_id = ['a group that has lanes cannot become a lane'];
      }
    }
    if (Object.keys(fields).length) throw validationError(fields);
  }

  /** Every code must exist in the equipment catalog; the unknown ones are named in the 422. */
  private async checkEquipment(em: EntityManager, field: string, codes: string[]): Promise<void> {
    if (!codes.length) return;
    const known: { code: string }[] = await em.query(
      `SELECT code FROM equipment WHERE code = ANY($1::text[])`,
      [codes],
    );
    const unknown = [...new Set(codes)].filter((c) => !known.some((k) => k.code === c));
    if (unknown.length) throw validationError({ [field]: [`unknown equipment: ${unknown.join(', ')}`] });
  }

  private async loadSports(repo: Repository<Sport>, ids: string[]): Promise<Sport[]> {
    const sports = ids.length ? await repo.findBy({ id: In(ids) }) : [];
    const missing = ids.filter((id) => !sports.some((s) => s.id === id));
    if (missing.length) throw validationError({ sport_ids: [`unknown sports: ${missing.join(', ')}`] });
    return sports;
  }

  private checkSchedules(
    opening: WeeklyHours,
    externalAccess: string,
    windows: WeeklyHours | null | undefined,
  ): void {
    const fields: Record<string, string[]> = {};
    const openingProblems = invalidRanges(opening);
    if (openingProblems.length) fields.opening_hours = openingProblems;
    const windowProblems = invalidRanges(windows);
    if (windowProblems.length) fields.external_access_windows = windowProblems;
    if (externalAccess === 'window' && !windows) {
      fields.external_access_windows = ['required when external_access is "window"'];
    }
    if (Object.keys(fields).length) throw validationError(fields);
  }
}
