import { DataSource } from 'typeorm';
import { hashPassword } from '../../modules/auth/password';
import { normalizeEmail } from '../../modules/auth/users.service';
import { PRODUCTION_SPORTS, productionResources, validateProductionAdmin } from './production-data';
import type { ProductionAdmin } from './production-data';
import { upsertResource, upsertSport } from './upsert';

export interface ProductionSeedResult {
  sports: number;
  resources: number;
  /** False when an account with ADMIN_EMAIL already existed: it is left exactly as it was. */
  adminCreated: boolean;
}

/**
 * Idempotent production seed: the USV sports, the real resources and one administrator.
 * `pwaUrl` is the public address of the PWA, which serves the resource photos.
 * Equipment and the default rules (settings) already come from the migrations.
 * Re-running it updates sports and resources in place and never touches an existing account,
 * so an administrator who changed the password keeps it.
 */
export async function seedProductionData(
  ds: DataSource,
  admin: ProductionAdmin,
  pwaUrl: string,
): Promise<ProductionSeedResult> {
  const errors = validateProductionAdmin(admin);
  if (errors.length > 0) throw new Error(errors.join('; '));
  const passwordHash = await hashPassword(admin.password);
  const resources = productionResources(pwaUrl);
  let adminCreated = false;
  await ds.transaction(async (em) => {
    for (const s of PRODUCTION_SPORTS) await upsertSport(em, s);
    for (const r of resources) await upsertResource(em, r);
    const inserted: unknown[] = await em.query(
      `INSERT INTO users (full_name, email, role, password_hash, email_verified_at)
       VALUES ($1, $2, 'admin', $3, now())
       ON CONFLICT (email) DO NOTHING
       RETURNING id`,
      [admin.fullName.trim(), normalizeEmail(admin.email), passwordHash],
    );
    adminCreated = inserted.length > 0;
  });
  return { sports: PRODUCTION_SPORTS.length, resources: resources.length, adminCreated };
}
