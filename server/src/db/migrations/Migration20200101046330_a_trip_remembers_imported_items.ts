import { Migration } from '@mikro-orm/migrations';

/** Bind source keys only to the receiving trip. An export can survive deletion of the original. */
export class Migration20200101046330_a_trip_remembers_imported_items extends Migration {
  override name = 'Migration20200101046330_a_trip_remembers_imported_items';

  override up(): void {
    this.addSql(`
      CREATE TABLE trip_import_links (
        trip_id INTEGER NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
        source_key TEXT NOT NULL,
        target_id INTEGER NOT NULL,
        PRIMARY KEY (trip_id, source_key)
      )
    `);
  }
}
