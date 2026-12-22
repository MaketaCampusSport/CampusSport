import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Bookings of several consecutive slots and limits per role. The new defaults replace the old ones only where
 * no administrator has changed the rule. Idempotent, because a fresh install already gets the values from
 * 0001_initial_schema.sql.
 */
export class LongerBookings1766500000000 implements MigrationInterface {
  name = 'LongerBookings1766500000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      INSERT INTO settings (key, value) VALUES
        ('max_active_bookings_teacher', '5'),
        ('max_consecutive_hours', '3'),
        ('max_consecutive_hours_teacher', '6')
      ON CONFLICT (key) DO NOTHING`);
    await queryRunner.query(`
      UPDATE settings SET value = d.new_value::jsonb, updated_at = now()
      FROM (VALUES ('monthly_quota', '4', '7'), ('max_active_bookings', '2', '3')) AS d(key, old_value, new_value)
      WHERE settings.key = d.key AND settings.value = d.old_value::jsonb AND settings.updated_by IS NULL`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DELETE FROM settings
      WHERE key IN ('max_active_bookings_teacher', 'max_consecutive_hours', 'max_consecutive_hours_teacher')`);
  }
}
