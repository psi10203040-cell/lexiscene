import { Directory, File, Paths } from 'expo-file-system';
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
] as const;

export async function serializeDatabaseBackup(
  db: SQLiteDatabase,
): Promise<LexiSceneBackupPayload> {
  const tables: Record<string, Array<Record<string, unknown>>> = {};

  for (const table of BACKUP_TABLES) {
    const rows = await db.getAllAsync<Record<string, unknown>>(`SELECT * FROM ${table}`);
    tables[table] = rows;
  }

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
  if (payload.schemaVersion !== 1 || !payload.tables) {
    throw new Error('지원하지 않는 백업 파일 형식입니다.');
  }

  let restoredRows = 0;
  await db.execAsync('PRAGMA foreign_keys = OFF;');
  try {
    await db.withTransactionAsync(async () => {
      for (const table of [...BACKUP_TABLES].reverse()) {
        await db.execAsync(`DELETE FROM ${table};`);
      }

      for (const table of BACKUP_TABLES) {
        const rows = payload.tables[table] ?? [];
        for (const row of rows) {
          const cols = Object.keys(row);
          if (cols.length === 0) continue;
          const placeholders = cols.map(() => '?').join(', ');
          const values = cols.map((c) => row[c] as string | number | null);
          await db.runAsync(
            `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${placeholders})`,
            ...values,
          );
          restoredRows += 1;
        }
      }
    });
  } finally {
    await db.execAsync('PRAGMA foreign_keys = ON;');
  }

  return restoredRows;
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
