/**
 * Production data: the real sports base of Universitatea „Ștefan cel Mare” din Suceava (USV).
 * The list of facilities comes from the FEFS internal quality evaluation report 2024 (fefs.usv.ro):
 * a covered artificial-turf field, a sports hall, two strength rooms and the swimming pool of the
 * Kinetotherapy and Swimming Complex. Capacities, slot lengths and opening hours are starting values
 * the administrator adjusts from the admin panel. The photos live in the PWA (frontend/public/images/resources/usv).
 * No users besides the administrator, no bookings: everything else is created by real use.
 */
import { EXAMPLE_POOL_SPORTS, EXAMPLE_SPORTS, STANDARD_HOURS } from './example-data';
import type { ExampleResource, ExampleSport } from './example-data';

/** The sports offered at the base; the same ids as in the development data. */
export const PRODUCTION_SPORTS: ExampleSport[] = [
  EXAMPLE_SPORTS.basketball,
  EXAMPLE_SPORTS.football,
  EXAMPLE_SPORTS.tennis,
  EXAMPLE_SPORTS.volleyball,
  EXAMPLE_POOL_SPORTS.swimming,
  EXAMPLE_POOL_SPORTS.fitness,
];

const CAMPUS = 'Campus USV, Str. Universității 13';
const POOL_COMPLEX = 'Complexul de Kinetoterapie și Natație';
const POOL_ID = 'c2c30fd2-48db-42b5-a1e4-35179a505efd';
const LANE_IDS = [
  'a16bcb60-0e1a-4830-b3f9-7f1d5a812509',
  '4d6cf20f-0c1e-4789-bf92-0534451dc962',
  'aee4ef7a-401e-4a0e-b3e8-655a441209ee',
  'e7e1ccf1-aa62-45a3-bb8f-948151788a1a',
];

/** Folder of the resource photos, relative to the PWA's address (frontend/public). */
export const PHOTO_DIR = 'images/resources/usv';

/** Fields every production resource shares: standard hours, externals only on the slots left free. */
const COMMON = {
  opening_hours: STANDARD_HOURS,
  external_access: 'leftover',
  external_access_windows: null,
  active: true,
} as const;

/** Groups come before their lanes, because `parent_id` is a foreign key. */
export const PRODUCTION_RESOURCES: ExampleResource[] = [
  {
    ...COMMON,
    id: 'e985d33f-47d3-44ac-973b-2587182c556f',
    name: 'Teren acoperit (gazon sintetic)',
    photo_url: 'teren.jpg',
    type: 'teren',
    location: CAMPUS,
    capacity: 22,
    equipment: ['porti-fotbal', 'fileu-tenis', 'vestiar'],
    sport_ids: [EXAMPLE_SPORTS.football.id, EXAMPLE_SPORTS.tennis.id],
    slot_minutes: 90,
  },
  {
    ...COMMON,
    id: 'd6cc981f-fdd5-49d5-ac77-ef9d538e24d4',
    name: 'Sala de sport',
    photo_url: 'sala-sport.jpg',
    type: 'sală',
    location: CAMPUS,
    capacity: 30,
    equipment: ['panou-baschet', 'fileu-volei', 'vestiar'],
    sport_ids: [EXAMPLE_SPORTS.basketball.id, EXAMPLE_SPORTS.volleyball.id],
    slot_minutes: 90,
  },
  {
    ...COMMON,
    id: '0f070cee-3b75-4236-becb-072d0639fa9d',
    name: 'Sala de forță 1',
    photo_url: 'sala-forta.jpg',
    type: 'sală',
    location: CAMPUS,
    capacity: 15,
    equipment: ['aparate-fitness', 'vestiar'],
    sport_ids: [EXAMPLE_POOL_SPORTS.fitness.id],
    slot_minutes: 60,
  },
  {
    ...COMMON,
    id: 'bbf2445a-d469-4650-a2b1-6fceb0370093',
    name: 'Sala de forță 2',
    photo_url: 'sala-forta.jpg',
    type: 'sală',
    location: CAMPUS,
    capacity: 15,
    equipment: ['aparate-fitness', 'vestiar'],
    sport_ids: [EXAMPLE_POOL_SPORTS.fitness.id],
    slot_minutes: 60,
  },
  {
    ...COMMON,
    id: POOL_ID,
    name: 'Bazin de înot',
    photo_url: 'bazin.jpg',
    type: 'bazin',
    location: POOL_COMPLEX,
    capacity: 24,
    equipment: ['vestiar', 'dus'],
    sport_ids: [],
    slot_minutes: 60,
  },
  ...LANE_IDS.map((id, i): ExampleResource => ({
    ...COMMON,
    id,
    name: `Bazin de înot · Culoar ${i + 1}`,
    photo_url: 'bazin.jpg',
    type: 'culoar',
    location: POOL_COMPLEX,
    capacity: 6,
    equipment: ['culoar', 'vestiar', 'dus'],
    sport_ids: [EXAMPLE_POOL_SPORTS.swimming.id],
    slot_minutes: 60,
    parent_id: POOL_ID,
    lane_number: i + 1,
  })),
];

/**
 * The resources with `photo_url` turned from a file name into the full address of the photo in the PWA.
 * The admin panel only accepts absolute http(s) links, so a relative path would block editing the resource.
 */
export function productionResources(pwaUrl: string): ExampleResource[] {
  const base = pwaUrl.replace(/\/+$/, '');
  return PRODUCTION_RESOURCES.map((r) => ({
    ...r,
    photo_url: r.photo_url ? `${base}/${PHOTO_DIR}/${r.photo_url}` : null,
  }));
}

/** Account details of the one administrator created by the production seed (ADMIN_* variables). */
export interface ProductionAdmin {
  email: string;
  fullName: string;
  password: string;
}

/** Same limits as sign-up (auth.dto.ts): full name 2+ characters, password 8 to 128 characters. */
export function validateProductionAdmin(admin: Partial<ProductionAdmin>): string[] {
  const errors: string[] = [];
  if (!admin.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(admin.email.trim())) {
    errors.push('ADMIN_EMAIL must be a valid email address');
  }
  if (!admin.fullName || admin.fullName.trim().length < 2) {
    errors.push('ADMIN_NAME must have at least 2 characters');
  }
  if (!admin.password || admin.password.length < 8 || admin.password.length > 128) {
    errors.push('ADMIN_PASSWORD must have 8 to 128 characters');
  }
  return errors;
}
