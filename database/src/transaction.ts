import type { Transaction } from 'kysely';
import { db } from './client.js';
import type { Database } from './database.types.js';

export async function withTransaction<T>(
  fn: (trx: Transaction<Database>) => Promise<T>,
): Promise<T> {
  return db.transaction().execute(fn);
}
