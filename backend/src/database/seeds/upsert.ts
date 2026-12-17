import type { EntityManager } from 'typeorm';
import type { ExampleResource, ExampleSport } from './example-data';

/** Inserts a sport, or updates it in place when its id already exists. */
export async function upsertSport(em: EntityManager, s: ExampleSport): Promise<void> {
  await em.query(
    `INSERT INTO sports (id, name_ro, name_en, icon, required_equipment) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (id) DO UPDATE SET name_ro = EXCLUDED.name_ro, name_en = EXCLUDED.name_en,
       icon = EXCLUDED.icon, required_equipment = EXCLUDED.required_equipment`,
    [s.id, s.name_ro, s.name_en, s.icon, s.required_equipment],
  );
}

/**
 * Inserts a resource and links it to its sports, or updates it in place when its id already exists.
 * A lane must come after its group, because `parent_id` is a foreign key.
 */
export async function upsertResource(em: EntityManager, r: ExampleResource): Promise<void> {
  await em.query(
    `INSERT INTO resources (id, name, type, location, photo_url, capacity, equipment, opening_hours, slot_minutes,
       external_access, external_access_windows, active, parent_id, lane_number)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
     ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, type = EXCLUDED.type, location = EXCLUDED.location,
       photo_url = EXCLUDED.photo_url, capacity = EXCLUDED.capacity, equipment = EXCLUDED.equipment,
       opening_hours = EXCLUDED.opening_hours, slot_minutes = EXCLUDED.slot_minutes,
       external_access = EXCLUDED.external_access, external_access_windows = EXCLUDED.external_access_windows,
       active = EXCLUDED.active, parent_id = EXCLUDED.parent_id, lane_number = EXCLUDED.lane_number`,
    [
      r.id,
      r.name,
      r.type,
      r.location,
      r.photo_url,
      r.capacity,
      r.equipment,
      JSON.stringify(r.opening_hours),
      r.slot_minutes,
      r.external_access,
      r.external_access_windows ? JSON.stringify(r.external_access_windows) : null,
      r.active,
      r.parent_id ?? null,
      r.lane_number ?? null,
    ],
  );
  for (const sportId of r.sport_ids) {
    await em.query(
      `INSERT INTO resource_sports (resource_id, sport_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [r.id, sportId],
    );
  }
}
