/**
 * Схема IndexedDB (Dexie). UI напрямую этот модуль не использует — только src/data/api.ts.
 */
import Dexie, { type Table } from 'dexie';
import { DB_NAME } from './types';
import type { Component, Draft, Entry, WheelVersion } from './types';

export class BalanceWheelDb extends Dexie {
  components!: Table<Component, string>;
  versions!: Table<WheelVersion, string>;
  entries!: Table<Entry, [string, string]>;
  draft!: Table<Draft, string>;

  constructor() {
    super(DB_NAME);
    this.version(1).stores({
      components: 'id, order',
      versions: 'id, &number, createdAt',
      entries: '[versionId+componentId], versionId',
      draft: 'id',
    });
  }
}

/** Единственный экземпляр БД на приложение. */
export const db = new BalanceWheelDb();

/**
 * Сброс БД (для тестов): полное удаление хранилища и повторное открытие.
 * Singleton `db` остаётся тем же объектом, поэтому api.ts продолжает с ним работать.
 */
export async function resetDb(): Promise<void> {
  db.close();
  await db.delete();
  await db.open();
}
