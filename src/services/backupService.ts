import { Directory, File, Paths } from 'expo-file-system';
import { inTransaction } from '@/db/transaction';
import type { SQLiteDatabase } from 'expo-sqlite';

export interface LexiSceneBackupPayload {
  schemaVersion: 1;
  exportedAt: string;
  tables: Record<string, Array<Record<string, unknown>>>;
}

const BACKUP_TABLES = [
  'learning_profile',
  'provider_configs',
  'daily_packs',
  'theme_batches',
  'word_cards',
  'word_examples',
  'word_memories',
  'morphemes',
  'word_morphemes',
  'morpheme_unlocks',
  'scene_cards',
  'scene_card_words',
  'srs_cards',
  'quiz_sessions',
  'quiz_attempts',
  'pending_jobs',
] as const;

export async function serializeDatabaseBackup(
  db: SQLiteDatabase,
): Promise<LexiSceneBackupPayload> {
  const tables: Record<string, Array<Record<string, unknown>>> = {};

  await inTransaction(db, async () => {
    for (const table of BACKUP_TABLES) {
      tables[table] = await db.getAllAsync<Record<string, unknown>>(`SELECT * FROM ${table}`);
    }
  });

  return {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    tables,
  };
}

export async function exportBackupToLocalFile(db: SQLiteDatabase): Promise<{
  uri: string;
  recordCount: number;
}> {
  const payload = await serializeDatabaseBackup(db);
  const dir = new Directory(Paths.document, 'lexiscene-backups');
  if (!dir.exists) {
    dir.create({ intermediates: true, idempotent: true });
  }
  const stamp = payload.exportedAt.replace(/[:.]/g, '-');
  const file = new File(dir, `lexiscene_backup_${stamp}.json`);
  file.create({ overwrite: true });
  file.write(JSON.stringify(payload, null, 2));

  const recordCount = Object.values(payload.tables).reduce((sum, list) => sum + list.length, 0);
  return { uri: file.uri, recordCount };
}

export async function restoreDatabaseBackup(
  db: SQLiteDatabase,
  payload: LexiSceneBackupPayload,
): Promise<number> {
  if (payload?.schemaVersion !== 1 || !payload.tables) {
    throw new Error('지원하지 않는 백업 파일 형식입니다.');
  }

  // Older v1 exports omitted the retry queue. Never replay jobs belonging
  // to the database being replaced against the restored batch IDs.
  const tables = { pending_jobs: [], ...payload.tables } as LexiSceneBackupPayload['tables'];
  if (BACKUP_TABLES.some((table) => !Array.isArray(tables[table])) ||
      tables.learning_profile.length !== 1 || tables.provider_configs.length !== 1) {
    throw new Error('백업에 필수 데이터가 누락되어 복원을 중단했습니다.');
  }

  return inTransaction(db, async () => {
    let restoredRows = 0;
    // Child rows are deleted first and restored last, with foreign keys enabled.
    for (const table of [...BACKUP_TABLES].reverse()) {
      await db.execAsync(`DELETE FROM ${table};`);
    }
    for (const table of BACKUP_TABLES) {
      const info = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(${table})`);
      const columns = info.map((field) => field.name);
      const placeholders = columns.map(() => '?').join(', ');
      const insert = `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${placeholders})`;
      for (const row of tables[table]) {
        if (!row || Object.keys(row).length !== columns.length) {
          throw new Error(`백업의 ${table} 데이터 형식이 잘못되었습니다.`);
        }
        const values = columns.map((column) => {
          const value = row[column];
          if (value === null || typeof value === 'string' ||
              (typeof value === 'number' && Number.isFinite(value))) return value;
          throw new Error(`백업의 ${table}.${column} 값이 잘못되었습니다.`);
        });
        await db.runAsync(insert, ...values);
        restoredRows++;
      }
    }
    await db.runAsync("UPDATE pending_jobs SET status = 'failed' WHERE status = 'running'");
    return restoredRows;
  });
}

export function listLocalBackupFiles(): Array<{ name: string; uri: string }> {
  const dir = new Directory(Paths.document, 'lexiscene-backups');
  if (!dir.exists) return [];
  const entries = dir.list();
  return entries
    .filter((entry): entry is File => entry instanceof File && entry.name.endsWith('.json'))
    .map((f) => ({ name: f.name, uri: f.uri }))
    .sort((a, b) => b.name.localeCompare(a.name));
}

export async function restoreBackupFromUri(db: SQLiteDatabase, uri: string): Promise<number> {
  const file = new File(uri);
  const raw = await file.text();
  const payload = JSON.parse(raw) as LexiSceneBackupPayload;
  return restoreDatabaseBackup(db, payload);
}
