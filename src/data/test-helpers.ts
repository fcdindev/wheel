/**
 * Общие помощники для тестов слоя данных. Не является тестовым файлом
 * (vitest запускает только *.test.ts), импортируется тестами.
 */
import 'fake-indexeddb/auto';
import { db, resetDb } from './db';
import * as api from './api';
import type { WheelVersion } from './types';

export { db, resetDb, api };

/** ensureSeed + возврат сфер в порядке order. */
export async function seedComponents() {
  await api.ensureSeed();
  return db.components.orderBy('order').toArray();
}

export interface CreateVersionOptions {
  /** Оценки по order (длина 8); по умолчанию 1..8. */
  scores?: number[];
  /** Комментарии по order; по умолчанию «Комментарий N». */
  comments?: string[];
  note?: string;
}

/** Создаёт версию через штатный путь: черновик → saveNewVersion. */
export async function createVersionViaDraft(
  opts: CreateVersionOptions = {},
): Promise<WheelVersion> {
  const components = await seedComponents();
  const scores = opts.scores ?? components.map((_, i) => i + 1);
  await api.getDraftOrCreate();
  for (let i = 0; i < components.length; i++) {
    await api.saveDraftItem(components[i].id, {
      score: scores[i],
      comment: opts.comments?.[i] ?? `Комментарий ${i + 1}`,
    });
  }
  if (opts.note !== undefined) await api.saveDraftNote(opts.note);
  return api.saveNewVersion();
}

/** Компоненты и версии из бэкапа, отсортированные детерминированно (для сравнения состояний). */
export function normalizeBackup(backup: {
  components: Array<{ id: string }>;
  versions: Array<{ id: string }>;
  entries: Array<{ versionId: string; componentId: string }>;
}) {
  return {
    components: [...backup.components].sort((a, b) => a.id.localeCompare(b.id)),
    versions: [...backup.versions].sort((a, b) => a.id.localeCompare(b.id)),
    entries: [...backup.entries].sort(
      (a, b) =>
        `${a.versionId}|${a.componentId}`.localeCompare(
          `${b.versionId}|${b.componentId}`,
        ),
    ),
  };
}

export async function exportNormalized() {
  return normalizeBackup(await api.exportBackup());
}

/** Глубокая копия без ссылок (для мутации в тестах ошибок импорта). */
export function deepCopy<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
