import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Pool lanes: a lane is a resource whose `parent_id` points to the group (the pool) and whose `lane_number`
 * is unique in that group. Idempotent, because a fresh install already gets both from 0001_initial_schema.sql.
 */
export class ResourceLanes1764300000000 implements MigrationInterface {
  name = 'ResourceLanes1764300000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE resources ADD COLUMN IF NOT EXISTS parent_id uuid REFERENCES resources (id)`,
    );
    await queryRunner.query(`ALTER TABLE resources ADD COLUMN IF NOT EXISTS lane_number integer`);
    await queryRunner.query(`ALTER TABLE resources DROP CONSTRAINT IF EXISTS resources_lane_ck`);
    await queryRunner.query(`
      ALTER TABLE resources ADD CONSTRAINT resources_lane_ck
        CHECK ((parent_id IS NULL) = (lane_number IS NULL) AND (lane_number IS NULL OR lane_number > 0))`);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS resources_lane_uq ON resources (parent_id, lane_number)
        WHERE parent_id IS NOT NULL`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS resources_lane_uq`);
    await queryRunner.query(`ALTER TABLE resources DROP CONSTRAINT IF EXISTS resources_lane_ck`);
    await queryRunner.query(`ALTER TABLE resources DROP COLUMN IF EXISTS lane_number`);
    await queryRunner.query(`ALTER TABLE resources DROP COLUMN IF EXISTS parent_id`);
  }
}
