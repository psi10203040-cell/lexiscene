import type { SQLiteDatabase } from 'expo-sqlite';

// Pack generation, study and the retry queue share one connection. SQLite
// cannot BEGIN a second transaction until the first one commits or rolls back.
const pending = new WeakMap<SQLiteDatabase, Promise<void>>();

export async function inTransaction<T>(db: SQLiteDatabase, task: () => Promise<T>): Promise<T> {
  const previous = pending.get(db) ?? Promise.resolve();
  let result: T;
  const current = previous.then(() =>
    db.withTransactionAsync(async () => {
      result = await task();
    }),
  );
  pending.set(db, current.catch(() => {}));
  await current;
  return result!;
}
