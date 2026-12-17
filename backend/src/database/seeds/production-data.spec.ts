import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  PHOTO_DIR,
  PRODUCTION_RESOURCES,
  PRODUCTION_SPORTS,
  productionResources,
  validateProductionAdmin,
} from './production-data';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
/** The equipment catalog seeded by the migrations (0001_initial_schema.sql). */
const EQUIPMENT = new Set([
  'panou-baschet',
  'fileu-volei',
  'fileu-tenis',
  'porti-fotbal',
  'mingi',
  'rachete',
  'vestiar',
  'dus',
  'tribuna',
  'culoar',
  'aparate-fitness',
  'nocturna',
]);

describe('production data', () => {
  const sports = new Map(PRODUCTION_SPORTS.map((s) => [s.id, s]));

  it('uses valid, unique UUIDs', () => {
    const ids = [...PRODUCTION_SPORTS.map((s) => s.id), ...PRODUCTION_RESOURCES.map((r) => r.id)];
    ids.forEach((id) => expect(id).toMatch(UUID));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('has no example or test resources', () => {
    for (const r of PRODUCTION_RESOURCES) {
      expect(r.name).not.toMatch(/fără fileu|test|exemplu/i);
      expect(r.location).not.toMatch(/^\s*-?\d+(\.\d+)?\s*,/);
    }
  });

  it('uses only catalog equipment and gives every sport the equipment it needs', () => {
    for (const r of PRODUCTION_RESOURCES) {
      r.equipment.forEach((code) => expect(EQUIPMENT.has(code)).toBe(true));
      for (const sportId of r.sport_ids) {
        const sport = sports.get(sportId);
        expect(sport).toBeDefined();
        sport!.required_equipment.forEach((code) => expect(r.equipment).toContain(code));
      }
      expect(r.capacity).toBeGreaterThan(0);
      expect(r.slot_minutes).toBeGreaterThanOrEqual(15);
    }
  });

  it('offers every sport on at least one bookable resource', () => {
    for (const s of PRODUCTION_SPORTS) {
      expect(PRODUCTION_RESOURCES.some((r) => r.sport_ids.includes(s.id))).toBe(true);
    }
  });

  it('gives the pool exactly 4 lanes, listed after it', () => {
    const pools = PRODUCTION_RESOURCES.filter((r) => r.type === 'bazin');
    expect(pools).toHaveLength(1);
    const pool = pools[0];
    expect(pool.sport_ids).toEqual([]);
    const lanes = PRODUCTION_RESOURCES.filter((r) => r.parent_id === pool.id);
    expect(lanes.map((l) => l.lane_number)).toEqual([1, 2, 3, 4]);
    const poolIndex = PRODUCTION_RESOURCES.indexOf(pool);
    lanes.forEach((l) => expect(PRODUCTION_RESOURCES.indexOf(l)).toBeGreaterThan(poolIndex));
  });

  it('has a photo for every resource, present in the PWA', () => {
    const publicDir = resolve(__dirname, '../../../../frontend/public', PHOTO_DIR);
    for (const r of PRODUCTION_RESOURCES) {
      expect(r.photo_url).toBeTruthy();
      expect(existsSync(resolve(publicDir, r.photo_url!))).toBe(true);
    }
  });

  it('links the photos with absolute URLs, as the admin panel requires', () => {
    const [first] = productionResources('https://sport.usv.ro/');
    expect(first.photo_url).toBe(`https://sport.usv.ro/${PHOTO_DIR}/teren.jpg`);
    for (const r of productionResources('http://localhost:5173')) {
      expect(r.photo_url).toMatch(/^http:\/\/localhost:5173\/images\/resources\/usv\/[a-z-]+\.jpg$/);
    }
  });

  describe('validateProductionAdmin', () => {
    it('accepts a complete administrator', () => {
      expect(
        validateProductionAdmin({
          email: 'admin@usv.ro',
          fullName: 'Administrator',
          password: 'o-parola-buna',
        }),
      ).toEqual([]);
    });

    it('names every missing or invalid variable', () => {
      expect(validateProductionAdmin({})).toEqual([
        'ADMIN_EMAIL must be a valid email address',
        'ADMIN_NAME must have at least 2 characters',
        'ADMIN_PASSWORD must have 8 to 128 characters',
      ]);
      expect(validateProductionAdmin({ email: 'admin', fullName: 'A', password: 'scurt' })).toHaveLength(3);
    });
  });
});
