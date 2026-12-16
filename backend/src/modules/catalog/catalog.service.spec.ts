import type { Resource, Sport } from '../../database/entities';
import { EXAMPLE_RESOURCES, EXAMPLE_SPORTS, STANDARD_HOURS } from '../../database/seeds/example-data';
import { scriptedDb } from '../../testing/scripted-db';
import type { SqlHandler } from '../../testing/scripted-db';
import { TEST_USERS } from '../../testing/test-app';
import { DEFAULT_RULES } from '../settings/settings.service';
import { CatalogService } from './catalog.service';

const BASKETBALL: Sport = {
  id: EXAMPLE_SPORTS.basketball.id,
  nameRo: 'Baschet',
  nameEn: 'Basketball',
  icon: 'basketball',
  requiredEquipment: ['panou'],
};
const ex = EXAMPLE_RESOURCES.basketballCourt;
const COURT: Resource = {
  id: ex.id,
  name: ex.name,
  type: ex.type,
  location: ex.location,
  photoUrl: ex.photo_url,
  capacity: ex.capacity,
  equipment: ex.equipment,
  openingHours: ex.opening_hours,
  slotMinutes: ex.slot_minutes,
  externalAccess: 'leftover',
  externalAccessWindows: null,
  active: true,
  sports: [BASKETBALL],
};
const NEW_ID = 'aa11bb22-cc33-4d44-8e55-ff6677889900';
const admin = TEST_USERS.admin;

/** Chainable stand-in for the resources query builder; records every call. */
function queryBuilder(result: Resource[]) {
  const calls: [string, ...unknown[]][] = [];
  const qb: Record<string, unknown> = {};
  for (const name of ['leftJoinAndSelect', 'orderBy', 'addOrderBy', 'andWhere']) {
    qb[name] = (...args: unknown[]) => {
      calls.push([name, ...args]);
      return qb;
    };
  }
  qb.getMany = async () => result;
  return { qb, calls, wheres: () => calls.filter(([n]) => n === 'andWhere').map(([, sql, p]) => [sql, p]) };
}

function setup(stored: Resource = COURT, handlers: SqlHandler[] = []) {
  const builder = queryBuilder([stored]);
  const resources = {
    createQueryBuilder: jest.fn(() => builder.qb),
    findOne: jest.fn(async ({ where }: { where: { id: string } }) =>
      where.id === stored.id ? structuredClone(stored) : null,
    ),
    create: jest.fn((r: Partial<Resource>) => ({ ...r })),
    save: jest.fn(async (r: Resource) => ({ ...r, id: r.id ?? NEW_ID })),
  };
  const sports = {
    findBy: jest.fn(async () => [BASKETBALL]),
    findOneBy: jest.fn(async ({ id }: { id: string }) => (id === BASKETBALL.id ? BASKETBALL : null)),
    find: jest.fn(async () => [BASKETBALL]),
    save: jest.fn(async (s: Partial<Sport>) => ({ id: NEW_ID, ...s })),
  };
  const db = scriptedDb(handlers, { Resource: resources, Sport: sports });
  const settings = { rules: jest.fn(async () => ({ ...DEFAULT_RULES, default_slot_minutes: 90 })) };
  const audit = { record: jest.fn(async () => undefined) };
  const service = new CatalogService(
    sports as never,
    resources as never,
    db.dataSource as never,
    settings as never,
    audit as never,
  );
  return { service, resources, sports, audit, builder, sql: db.sql };
}

const createDto = {
  name: 'Teren nou',
  type: 'teren',
  location: '47.02,28.83',
  capacity: 10,
  opening_hours: STANDARD_HOURS,
  sport_ids: [BASKETBALL.id],
};

describe('CatalogService.findResources / listResources', () => {
  it('only active resources by default, sorted by name', async () => {
    const { service, builder } = setup();
    await service.findResources({});
    expect(builder.wheres()).toEqual([['r.active = true', undefined]]);
    expect(builder.calls).toContainEqual(['orderBy', 'r.name', 'ASC']);
  });

  it('an empty id list matches nothing instead of everything', async () => {
    const { service, builder } = setup();
    await service.findResources({ ids: [], includeInactive: true });
    expect(builder.wheres()).toEqual([['r.id IN (:...ids)', { ids: [null] }]]);
  });

  it('filtering by sport also checks the required equipment (SRS 9.5)', async () => {
    const { service, builder } = setup();
    await service.findResources({ sportId: BASKETBALL.id });
    const [sql, params] = builder.wheres()[1] as [string, unknown];
    expect(sql).toContain('r.equipment @> sp.required_equipment');
    expect(params).toEqual({ sportId: BASKETBALL.id });
  });

  it('includeInactive is honoured only for administrators', async () => {
    const { service, builder } = setup();
    await service.listResources(TEST_USERS.student, undefined, true);
    expect(builder.wheres()).toContainEqual(['r.active = true', undefined]);

    const forAdmin = setup();
    const list = await forAdmin.service.listResources(admin, undefined, true);
    expect(forAdmin.builder.wheres()).not.toContainEqual(['r.active = true', undefined]);
    expect(list[0]).toMatchObject({ id: COURT.id, name: COURT.name });
  });
});

describe('CatalogService.getResource / getSport', () => {
  const inactive = { ...COURT, active: false };

  it('an inactive resource is NOT_FOUND for members and anonymous callers', async () => {
    const { service } = setup(inactive);
    await expect(service.getResource(COURT.id, TEST_USERS.student)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(service.getResource(COURT.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('an administrator sees an inactive resource', async () => {
    const { service } = setup(inactive);
    await expect(service.getResource(COURT.id, admin)).resolves.toMatchObject({
      id: COURT.id,
      active: false,
    });
  });

  it('unknown ids are NOT_FOUND', async () => {
    const { service } = setup();
    await expect(service.getResource(NEW_ID, admin)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(service.getSport(NEW_ID)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('CatalogService.createResource (FR-06)', () => {
  it('defaults: slot length from the settings, leftover external access, active', async () => {
    const { service, resources, audit } = setup();
    await service.createResource(admin, createDto as never);
    expect(resources.create).toHaveBeenCalledWith(
      expect.objectContaining({
        slotMinutes: 90,
        externalAccess: 'leftover',
        externalAccessWindows: null,
        equipment: [],
        photoUrl: null,
        active: true,
        sports: [BASKETBALL],
      }),
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'resource.create', entityId: NEW_ID }),
      expect.anything(),
    );
  });

  it('rejects opening hours that close before they open', async () => {
    const { service, resources } = setup();
    const dto = { ...createDto, opening_hours: { mon: [{ open: '22:00', close: '07:00' }] } };
    await expect(service.createResource(admin, dto as never)).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
      body: { details: { fields: { opening_hours: ['mon[0]: close must be after open'] } } },
    });
    expect(resources.save).not.toHaveBeenCalled();
  });

  it('window access needs windows', async () => {
    const { service } = setup();
    await expect(
      service.createResource(admin, { ...createDto, external_access: 'window' } as never),
    ).rejects.toMatchObject({
      body: { details: { fields: { external_access_windows: [expect.stringContaining('required')] } } },
    });
  });

  it('rejects unknown sports and names them', async () => {
    const { service } = setup();
    const unknown = '00000000-0000-4000-8000-000000000001';
    await expect(
      service.createResource(admin, { ...createDto, sport_ids: [BASKETBALL.id, unknown] } as never),
    ).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
      body: { details: { fields: { sport_ids: [`unknown sports: ${unknown}`] } } },
    });
  });

  it('a resource with no sports does not query the sports table', async () => {
    const { service, sports } = setup();
    await service.createResource(admin, { ...createDto, sport_ids: [] } as never);
    expect(sports.findBy).not.toHaveBeenCalled();
  });
});

describe('CatalogService.updateResource (FR-07, FR-08)', () => {
  it('NOT_FOUND for an unknown resource', async () => {
    const { service } = setup();
    await expect(service.updateResource(admin, NEW_ID, { name: 'x' } as never)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('validates the merged result: switching to window access without windows fails', async () => {
    const { service, resources } = setup();
    await expect(
      service.updateResource(admin, COURT.id, { external_access: 'window' } as never),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    expect(resources.save).not.toHaveBeenCalled();
  });

  it('applies only the given fields, keeps the sports, and audits before and after', async () => {
    const { service, resources, sports, audit } = setup();
    const result = await service.updateResource(admin, COURT.id, { active: false, capacity: 12 } as never);
    expect(sports.findBy).not.toHaveBeenCalled();
    expect(resources.save).toHaveBeenCalledWith(
      expect.objectContaining({ active: false, capacity: 12, name: COURT.name, sports: [BASKETBALL] }),
    );
    expect(result).toMatchObject({ active: false, capacity: 12 });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'resource.update',
        before: expect.objectContaining({ active: true, capacity: 10 }),
        after: expect.objectContaining({ active: false, capacity: 12 }),
      }),
      expect.anything(),
    );
  });
});

describe('CatalogService.updateResource, switching a pool off', () => {
  it('deactivating a resource also deactivates its lanes; other patches do not touch them', async () => {
    const off = setup();
    await off.service.updateResource(admin, COURT.id, { active: false } as never);
    expect(off.sql(/UPDATE resources SET active = false WHERE parent_id = \$1/)[0].params).toEqual([
      COURT.id,
    ]);

    const other = setup();
    await other.service.updateResource(admin, COURT.id, { capacity: 12 } as never);
    expect(other.sql(/UPDATE resources SET active = false/)).toHaveLength(0);
  });
});

/** The equipment catalog knows every code except the ones listed as unknown. */
const equipmentCatalog = (unknown: string[] = []): SqlHandler => [
  /FROM equipment WHERE code = ANY/,
  (params) => (params[0] as string[]).filter((c) => !unknown.includes(c)).map((code) => ({ code })),
];

describe('CatalogService equipment catalog', () => {
  it('lists the catalog in display order', async () => {
    const rows = [{ code: 'panou-baschet', name_ro: 'Panou baschet', name_en: 'Basketball hoop' }];
    const { service, sql } = setup(COURT, [[/FROM equipment ORDER BY position/, () => rows]]);
    expect(await service.listEquipment()).toEqual(rows);
    expect(sql(/FROM equipment/)).toHaveLength(1);
  });

  it('a resource with equipment missing from the catalog is a 422 naming it', async () => {
    const { service, resources } = setup(COURT, [equipmentCatalog(['trambulina'])]);
    await expect(
      service.createResource(admin, { ...createDto, equipment: ['vestiar', 'trambulina'] } as never),
    ).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
      body: { details: { fields: { equipment: ['unknown equipment: trambulina'] } } },
    });
    expect(resources.save).not.toHaveBeenCalled();
    await expect(
      service.updateResource(admin, COURT.id, { equipment: ['trambulina'] } as never),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it('known equipment is accepted; a patch without equipment does not look it up', async () => {
    const ok = setup(COURT, [equipmentCatalog()]);
    await ok.service.createResource(admin, { ...createDto, equipment: ['vestiar', 'mingi'] } as never);
    expect(ok.resources.save).toHaveBeenCalledWith(
      expect.objectContaining({ equipment: ['vestiar', 'mingi'] }),
    );
    const patch = setup(COURT, [equipmentCatalog()]);
    await patch.service.updateResource(admin, COURT.id, { capacity: 12 } as never);
    expect(patch.sql(/FROM equipment/)).toHaveLength(0);
  });

  it('a sport requiring equipment missing from the catalog is a 422', async () => {
    const { service } = setup(COURT, [equipmentCatalog(['panou'])]);
    const dto = {
      name_ro: 'Baschet',
      name_en: 'Basketball',
      icon: 'basketball',
      required_equipment: ['panou'],
    };
    await expect(service.createSport(admin, dto)).rejects.toMatchObject({
      body: { details: { fields: { required_equipment: ['unknown equipment: panou'] } } },
    });
    await expect(service.updateSport(admin, BASKETBALL.id, dto)).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
  });
});

describe('CatalogService sports (FR-04)', () => {
  it('updateSport audits the old and new names', async () => {
    const { service, audit } = setup(COURT, [equipmentCatalog()]);
    const dto = {
      name_ro: 'Baschet 3x3',
      name_en: 'Basketball 3x3',
      icon: 'basketball',
      required_equipment: ['panou-baschet'],
    };
    const updatedSport = await service.updateSport(admin, BASKETBALL.id, dto);
    expect(updatedSport).toMatchObject({ name_ro: 'Baschet 3x3' });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'sport.update',
        before: expect.objectContaining({ name_ro: 'Baschet' }),
        after: expect.objectContaining({ name_ro: 'Baschet 3x3' }),
      }),
      expect.anything(),
    );
  });

  it('updateSport is NOT_FOUND for an unknown sport', async () => {
    const { service } = setup();
    await expect(
      service.updateSport(admin, NEW_ID, { name_ro: 'x', name_en: 'x', icon: 'x', required_equipment: [] }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('CatalogService pool lanes', () => {
  const POOL_ID = 'd9e3a7b5-4f61-4c82-8db3-5e7f9a1b2c34';
  const laneDto = { ...createDto, type: 'culoar', parent_id: POOL_ID, lane_number: 2 };
  /** The group exists and is not itself a lane; the lane number is free unless `taken`. */
  const groupHandlers = (options: { taken?: boolean; parent?: object | null } = {}): SqlHandler[] => [
    [
      /SELECT id, parent_id FROM resources/,
      () => (options.parent === null ? [] : [options.parent ?? { id: POOL_ID, parent_id: null }]),
    ],
    [/lane_number = \$2/, () => (options.taken ? [{ '?column?': 1 }] : [])],
  ];

  it('creates a lane: stores the group and the lane number', async () => {
    const { service, resources } = setup(COURT, groupHandlers());
    const result = await service.createResource(admin, laneDto as never);
    expect(resources.create).toHaveBeenCalledWith(
      expect.objectContaining({ parentId: POOL_ID, laneNumber: 2 }),
    );
    expect(result).toMatchObject({ parent_id: POOL_ID, lane_number: 2 });
  });

  it('creating a pool also creates its 4 lanes, which take the sports; the pool keeps none', async () => {
    const { service, resources } = setup();
    const pool = await service.createResource(admin, {
      ...createDto,
      type: ' Bazin ',
      capacity: 24,
    } as never);
    const created = resources.create.mock.calls.map((c) => c[0]);
    expect(created).toHaveLength(5);
    expect(created[0]).toMatchObject({ type: ' Bazin ', parentId: null, sports: [] });
    expect(created.slice(1)).toEqual(
      [1, 2, 3, 4].map((n) =>
        expect.objectContaining({
          name: `${createDto.name} · Culoar ${n}`,
          type: 'culoar',
          capacity: 6,
          equipment: ['culoar'],
          parentId: pool.id,
          laneNumber: n,
          sports: [BASKETBALL],
        }),
      ),
    );
  });

  it('other resource types get no lanes', async () => {
    const { service, resources } = setup();
    await service.createResource(admin, createDto as never);
    expect(resources.create).toHaveBeenCalledTimes(1);
  });

  it('a normal resource has no group and no lane number', async () => {
    const { service } = setup();
    expect(await service.createResource(admin, createDto as never)).toMatchObject({
      parent_id: null,
      lane_number: null,
    });
  });

  it('parent_id and lane_number must be sent together', async () => {
    const { service, resources } = setup(COURT, groupHandlers());
    await expect(
      service.createResource(admin, { ...createDto, parent_id: POOL_ID } as never),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    await expect(
      service.createResource(admin, { ...createDto, lane_number: 1 } as never),
    ).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    expect(resources.save).not.toHaveBeenCalled();
  });

  it('rejects an unknown group, a lane used as a group and a lane number already taken', async () => {
    const unknown = setup(COURT, groupHandlers({ parent: null }));
    await expect(unknown.service.createResource(admin, laneDto as never)).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
      body: { details: { fields: { parent_id: ['unknown resource'] } } },
    });
    const nested = setup(COURT, groupHandlers({ parent: { id: POOL_ID, parent_id: NEW_ID } }));
    await expect(nested.service.createResource(admin, laneDto as never)).rejects.toMatchObject({
      body: { details: { fields: { parent_id: ['a lane cannot be a group'] } } },
    });
    const taken = setup(COURT, groupHandlers({ taken: true }));
    await expect(taken.service.createResource(admin, laneDto as never)).rejects.toMatchObject({
      body: { details: { fields: { lane_number: ['lane number already used in this group'] } } },
    });
    expect(taken.resources.save).not.toHaveBeenCalled();
  });

  it('a group that already has lanes cannot become a lane', async () => {
    const { service, resources } = setup(COURT, [
      ...groupHandlers(),
      [/WHERE parent_id = \$1 LIMIT 1/, () => [{ '?column?': 1 }]],
    ]);
    await expect(
      service.updateResource(admin, COURT.id, { parent_id: POOL_ID, lane_number: 1 } as never),
    ).rejects.toMatchObject({
      body: { details: { fields: { parent_id: ['a group that has lanes cannot become a lane'] } } },
    });
    expect(resources.save).not.toHaveBeenCalled();
  });

  it('a patch that leaves the lane fields alone skips the lane checks', async () => {
    const { service } = setup();
    await service.updateResource(admin, COURT.id, { capacity: 12 } as never);
  });
});
