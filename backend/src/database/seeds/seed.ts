import { DataSource } from 'typeorm';
import { hashPassword } from '../../modules/auth/password';
import {
  EXAMPLE_PASSWORD,
  EXAMPLE_POOL_RESOURCES,
  EXAMPLE_POOL_SPORTS,
  EXAMPLE_RESOURCES,
  EXAMPLE_SPORTS,
  EXAMPLE_USERS,
} from './example-data';
import type { ExampleResource } from './example-data';
import { upsertResource, upsertSport } from './upsert';

const ALL_SPORTS = [...Object.values(EXAMPLE_SPORTS), ...Object.values(EXAMPLE_POOL_SPORTS)];
/** Groups before their lanes, because `parent_id` is a foreign key. */
const ALL_RESOURCES: ExampleResource[] = [...Object.values(EXAMPLE_RESOURCES), ...EXAMPLE_POOL_RESOURCES];

/**
 * Idempotent development seed: sports, resources and one user per role.
 * Every seeded user signs in with EXAMPLE_PASSWORD. Re-seeding keeps a password the user has since changed.
 * (`sso_subject = seed:<role>` is left over from the disabled SSO sign-in.)
 */
export async function seedDevelopmentData(
  ds: DataSource,
): Promise<{ sports: number; resources: number; users: number }> {
  const passwordHash = await hashPassword(EXAMPLE_PASSWORD);
  await ds.transaction(async (em) => {
    for (const s of ALL_SPORTS) await upsertSport(em, s);
    for (const r of ALL_RESOURCES) await upsertResource(em, r);
    for (const u of Object.values(EXAMPLE_USERS)) {
      const verified = u.role === 'external' ? 'now()' : 'NULL';
      await em.query(
        `INSERT INTO users (id, full_name, email, phone, role, sso_subject, password_hash, email_verified_at,
           phone_verified_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, ${verified}, ${verified})
         ON CONFLICT (id) DO UPDATE SET full_name = EXCLUDED.full_name, phone = EXCLUDED.phone,
           password_hash = COALESCE(users.password_hash, EXCLUDED.password_hash)`,
        [u.id, u.full_name, u.email, u.phone, u.role, u.sso_subject, passwordHash],
      );
    }
  });
  return {
    sports: ALL_SPORTS.length,
    resources: ALL_RESOURCES.length,
    users: Object.keys(EXAMPLE_USERS).length,
  };
}
