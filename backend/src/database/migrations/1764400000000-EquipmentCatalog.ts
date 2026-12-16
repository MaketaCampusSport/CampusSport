import { MigrationInterface, QueryRunner } from 'typeorm';

/** Old free-text equipment names mapped to the catalog codes; anything else not in the catalog is dropped. */
const OLD_NAMES = `(VALUES
  ('panou', 'panou-baschet'), ('panouri', 'panou-baschet'), ('minge baschet', 'mingi'),
  ('porți fotbal', 'porti-fotbal'), ('porti', 'porti-fotbal'), ('fileu tenis', 'fileu-tenis'),
  ('fileu volei', 'fileu-volei'), ('tribună', 'tribuna'), ('duș', 'dus'), ('nocturnă', 'nocturna'),
  ('aparate fitness', 'aparate-fitness')) AS m(old, code)`;

/** Keeps the order, maps old names to codes, removes duplicates and codes missing from the catalog. */
const remap = (column: string) => `COALESCE((
    SELECT array_agg(code ORDER BY first_pos) FROM (
      SELECT COALESCE(m.code, e.name) AS code, min(e.pos) AS first_pos
      FROM unnest(${column}) WITH ORDINALITY AS e(name, pos)
      LEFT JOIN ${OLD_NAMES} ON m.old = e.name
      GROUP BY 1
    ) x WHERE code IN (SELECT code FROM equipment)
  ), '{}')`;

/**
 * Equipment catalog: the list of equipment lives in the database (admins choose from it, they do not add to it).
 * Idempotent, because a fresh install already gets the table and rows from 0001_initial_schema.sql.
 */
export class EquipmentCatalog1764400000000 implements MigrationInterface {
  name = 'EquipmentCatalog1764400000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS equipment (
        code     text PRIMARY KEY,
        name_ro  text NOT NULL,
        name_en  text NOT NULL,
        position integer NOT NULL
      )`);
    await queryRunner.query(`
      INSERT INTO equipment (code, name_ro, name_en, position) VALUES
        ('panou-baschet', 'Panou baschet', 'Basketball hoop', 1),
        ('fileu-volei', 'Fileu volei', 'Volleyball net', 2),
        ('fileu-tenis', 'Fileu tenis', 'Tennis net', 3),
        ('porti-fotbal', 'Porți fotbal', 'Football goals', 4),
        ('mingi', 'Mingi', 'Balls', 5),
        ('rachete', 'Rachete', 'Rackets', 6),
        ('vestiar', 'Vestiar', 'Locker room', 7),
        ('dus', 'Duș', 'Shower', 8),
        ('tribuna', 'Tribună', 'Stands', 9),
        ('culoar', 'Culoar', 'Lane', 10),
        ('aparate-fitness', 'Aparate fitness', 'Fitness equipment', 11),
        ('nocturna', 'Nocturnă', 'Floodlights', 12)
      ON CONFLICT (code) DO UPDATE
        SET name_ro = EXCLUDED.name_ro, name_en = EXCLUDED.name_en, position = EXCLUDED.position`);
    await queryRunner.query(`UPDATE resources SET equipment = ${remap('equipment')}`);
    await queryRunner.query(`UPDATE sports SET required_equipment = ${remap('required_equipment')}`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS equipment`);
  }
}
