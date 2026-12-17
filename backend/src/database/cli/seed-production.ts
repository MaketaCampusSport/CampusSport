import 'reflect-metadata';
import { loadConfig } from '../../config/configuration';
import { loadEnvFile } from '../../config/load-env';
import { createDataSource } from '../data-source';
import { validateProductionAdmin } from '../seeds/production-data';
import { seedProductionData } from '../seeds/production-seed';

/**
 * Loads the production data (USV sports, real resources, one administrator). Safe in production
 * and safe to run again. The administrator comes from ADMIN_EMAIL, ADMIN_NAME and ADMIN_PASSWORD;
 * the resource photos are linked to the PWA at PWA_URL.
 */
async function main(): Promise<void> {
  loadEnvFile();
  const admin = {
    email: process.env.ADMIN_EMAIL ?? '',
    fullName: process.env.ADMIN_NAME ?? '',
    password: process.env.ADMIN_PASSWORD ?? '',
  };
  const errors = validateProductionAdmin(admin);
  if (errors.length > 0) throw new Error(`Cannot seed production data: ${errors.join('; ')}`);
  const config = loadConfig();
  const ds = await createDataSource(config).initialize();
  try {
    const result = await seedProductionData(ds, admin, config.pwaUrl);
    console.log('Seeded production data', result);
    if (!result.adminCreated) console.log(`An account with ${admin.email} already exists: left unchanged`);
  } finally {
    await ds.destroy();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
