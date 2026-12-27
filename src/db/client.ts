import * as SQLite from 'expo-sqlite';
import { MIGRATIONS } from './migrations';

const DATABASE_NAME = 'lexiscene.db';

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

async function runMigrations(db: SQLite.SQLiteDatabase): Promise<void> {
  await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  let currentVersion = row?.user_version ?? 0;

  for (const migration of MIGRATIONS) {
    if (migration.version <= currentVersion) {
      continue;
    }
    await db.withTransactionAsync(async () => {
      await db.execAsync(migration.sql);
      await db.execAsync(`PRAGMA user_version = ${migration.version};`);
    });
    currentVersion = migration.version;
  }

  // A terminated app cannot have any workers left on this connection.
  await db.runAsync("UPDATE pending_jobs SET status = 'failed' WHERE status = 'running'");

  // Ensure default singleton rows exist for profile & provider config
  const now = new Date().toISOString();
  await db.runAsync(
    `INSERT OR IGNORE INTO learning_profile (id, created_at, updated_at) VALUES (1, ?, ?)`,
    now,
    now,
  );
  await db.runAsync(
    `INSERT OR IGNORE INTO provider_configs (id, image_provider, image_model, updated_at)
     VALUES (1, 'cloudflare_image', '@cf/black-forest-labs/flux-1-schnell', ?)`,
    now,
  );
}

export async function getDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
      await runMigrations(db);
      return db;
    })();
  }
  return dbPromise;
}

export async function resetDbConnectionForTests(): Promise<void> {
  if (dbPromise) {
    const db = await dbPromise;
    await db.closeAsync();
    dbPromise = null;
  }
}
