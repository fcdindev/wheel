import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import * as api from './api';
import { db, resetDb } from './db';
import {
  createVersionViaDraft,
  deepCopy,
  exportNormalized,
  seedComponents,
} from './test-helpers';
import type { BackupFile } from './types';

beforeEach(async () => {
  await resetDb();
});

/** База для тестов: 2 версии, между ними переименование сферы, черновик создан и отредактирован. */
async function prepareData(): Promise<BackupFile> {
  await createVersionViaDraft({ scores: [1, 2, 3, 4, 5, 6, 7, 8], note: ' Первая ' });
  const components = await db.components.orderBy('order').toArray();
  await api.renameComponents([{ id: components[0].id, name: 'Работа мечты' }]);
  await createVersionViaDraft({ scores: [2, 3, 4, 5, 6, 7, 8, 9] });
  // черновик не попадает в экспорт, но проверим это отдельно
  await api.getDraftOrCreate();
  await api.saveDraftNote('черновик');
  return api.exportBackup();
}

describe('exportBackup', () => {
  it('возвращает корректный файл: schemaVersion 1, app, exportedAt ISO, версии по возрастанию number', async () => {
    const backup = await prepareData();
    expect(backup.schemaVersion).toBe(1);
    expect(backup.app).toBe('balance-wheel');
    expect(() => new Date(backup.exportedAt).toISOString()).not.toThrow();
    expect(new Date(backup.exportedAt).toString()).not.toBe('Invalid Date');
    expect(backup.components).toHaveLength(8);
    expect(backup.versions.map((v) => v.number)).toEqual([1, 2]);
    expect(backup.entries).toHaveLength(16);
  });

  it('не включает черновик; spheres отсортированы по order', async () => {
    const backup = await prepareData();
    const asAny = backup as unknown as Record<string, unknown>;
    expect('draft' in asAny).toBe(false);
    expect(backup.components.map((c) => c.order)).toEqual([
      0, 1, 2, 3, 4, 5, 6, 7,
    ]);
  });

  it('содержит снимки имён на момент версий', async () => {
    const backup = await prepareData();
    const components = await db.components.orderBy('order').toArray();
    const v1 = backup.versions.find((v) => v.number === 1)!;
    const v2 = backup.versions.find((v) => v.number === 2)!;
    const e1 = backup.entries.find(
      (e) => e.versionId === v1.id && e.componentId === components[0].id,
    )!;
    const e2 = backup.entries.find(
      (e) => e.versionId === v2.id && e.componentId === components[0].id,
    )!;
    expect(e1.componentName).toBe('Карьера и работа');
    expect(e2.componentName).toBe('Работа мечты');
  });
});

describe('importBackup → exportBackup roundtrip', () => {
  it('полностью восстанавливает данные, удаляет черновик, возвращает счётчики', async () => {
    const backup = await prepareData();
    const normalizedOriginal = {
      components: [...backup.components].sort((a, b) => a.id.localeCompare(b.id)),
      versions: [...backup.versions].sort((a, b) => a.id.localeCompare(b.id)),
      entries: [...backup.entries].sort(
        (a, b) =>
          `${a.versionId}|${a.componentId}`.localeCompare(
            `${b.versionId}|${b.componentId}`,
          ),
      ),
    };

    // портим текущее состояние: третья версия, переименование, черновик
    await api.saveDraftNote('лишний черновик');
    await createVersionViaDraft({ scores: [9, 9, 9, 9, 9, 9, 9, 9] });
    const components = await db.components.orderBy('order').toArray();
    await api.renameComponents([{ id: components[1].id, name: 'Другое' }]);

    const result = await api.importBackup(deepCopy(backup));
    expect(result).toEqual({ versions: 2, components: 8 });

    // данные заменены ровно содержимым бэкапа
    const restored = await exportNormalized();
    expect(restored).toEqual(normalizedOriginal);

    // черновик удалён
    expect(await db.draft.get('current')).toBeUndefined();

    // версии по номерам: 1 и 2
    const versions = await db.versions.orderBy('number').toArray();
    expect(versions.map((v) => v.number)).toEqual([1, 2]);
    // новая версия после импорта получает номер 3 (нумерация продолжается)
    await api.getDraftOrCreate();
    const v = await createVersionViaDraft();
    expect(v.number).toBe(3);
  });
});

describe('importBackup: ошибки валидации', () => {
  let backup: BackupFile;

  beforeEach(async () => {
    await seedComponents();
    await createVersionViaDraft();
    await createVersionViaDraft();
    backup = await api.exportBackup();
  });

  async function expectImportError(mutate: (b: BackupFile) => void, message: RegExp) {
    const before = await exportNormalized();
    const broken = deepCopy(backup);
    mutate(broken);
    await expect(api.importBackup(broken)).rejects.toThrow(message);
    // данные не изменились
    expect(await exportNormalized()).toEqual(before);
  }

  it('не объект / не тот файл', async () => {
    await expect(api.importBackup(null)).rejects.toThrow(
      'не файл резервной копии',
    );
    await expect(api.importBackup('строка')).rejects.toThrow(
      'не файл резервной копии',
    );
    await expect(api.importBackup(42)).rejects.toThrow('не файл резервной копии');
    await expect(api.importBackup([])).rejects.toThrow('не файл резервной копии');
    await expect(api.importBackup({ app: 'other-app' })).rejects.toThrow(
      'не файл резервной копии',
    );
    await expect(
      api.importBackup({ ...deepCopy(backup), schemaVersion: 2 }),
    ).rejects.toThrow('не файл резервной копии');
  });

  it('битые сферы: не массив, не 8, дубли id/order, некорректные поля', async () => {
    await expectImportError(
      (b) => void (b.components = undefined as unknown as BackupFile['components']),
      /список сфер/,
    );
    await expectImportError((b) => void b.components.pop(), /ровно 8 сфер/);
    await expectImportError(
      (b) => void (b.components[1] = { ...b.components[1], id: b.components[0].id }),
      /id сфер повторяются/,
    );
    await expectImportError(
      (b) => void (b.components[1] = { ...b.components[1], order: b.components[0].order }),
      /order/,
    );
    await expectImportError(
      (b) => void (b.components[2] = { ...b.components[2], order: 9 }),
      /неверные данные сферы/,
    );
    await expectImportError(
      (b) => void (b.components[2] = { ...b.components[2], name: 5 as unknown as string }),
      /неверные данные сферы/,
    );
  });

  it('битые версии: не массив, номер 0, дробный/отрицательный номер, дубли id/номеров', async () => {
    await expectImportError(
      (b) => void (b.versions = 'nope' as unknown as BackupFile['versions']),
      /список версий/,
    );
    await expectImportError(
      (b) => void (b.versions[0] = { ...b.versions[0], number: 0 }),
      /неверные данные версии/,
    );
    await expectImportError(
      (b) => void (b.versions[0] = { ...b.versions[0], number: 1.5 }),
      /неверные данные версии/,
    );
    await expectImportError(
      (b) => void (b.versions[0] = { ...b.versions[0], number: -3 }),
      /неверные данные версии/,
    );
    await expectImportError(
      (b) => void (b.versions[1] = { ...b.versions[1], number: b.versions[0].number }),
      /номера версий повторяются/,
    );
    await expectImportError(
      (b) => void (b.versions[1] = { ...b.versions[1], id: b.versions[0].id }),
      /id версий повторяются/,
    );
    await expectImportError(
      (b) => void (b.versions[0] = { ...b.versions[0], note: null as unknown as string }),
      /неверные данные версии/,
    );
  });

  it('битые записи: не массив, score вне 1..10, нецелый score, неизвестные ссылки, дубли, не у всех сфер есть запись', async () => {
    await expectImportError(
      (b) => void (b.entries = null as unknown as BackupFile['entries']),
      /список записей/,
    );
    await expectImportError(
      (b) => void (b.entries[0] = { ...b.entries[0], score: 0 }),
      /целым числом от 1 до 10/,
    );
    await expectImportError(
      (b) => void (b.entries[0] = { ...b.entries[0], score: 11 }),
      /целым числом от 1 до 10/,
    );
    await expectImportError(
      (b) => void (b.entries[0] = { ...b.entries[0], score: 3.5 }),
      /целым числом от 1 до 10/,
    );
    await expectImportError(
      (b) => void (b.entries[0] = { ...b.entries[0], componentId: 'unknown-id' }),
      /несуществующую сферу/,
    );
    await expectImportError(
      (b) => void (b.entries[0] = { ...b.entries[0], versionId: 'unknown-version' }),
      /несуществующую версию/,
    );
    await expectImportError(
      (b) => void b.entries.push({ ...b.entries[0] }),
      /две записи/,
    );
    await expectImportError((b) => void b.entries.pop(), /не у всех сфер/);
    await expectImportError(
      (b) =>
        void (b.entries[0] = { ...b.entries[0], comment: 123 as unknown as string }),
      /неверные данные записи/,
    );
  });

  it('валидный чужой бэкап импортируется (проверка, что mutate-помощник не ломает нормальный путь)', async () => {
    const result = await api.importBackup(deepCopy(backup));
    expect(result).toEqual({ versions: 2, components: 8 });
  });
});

describe('importBackup: валидация имён сфер и componentName записей', () => {
  let backup: BackupFile;

  beforeEach(async () => {
    await seedComponents();
    await createVersionViaDraft();
    await createVersionViaDraft();
    backup = await api.exportBackup();
  });

  async function expectNameError(
    mutate: (b: BackupFile) => void,
    message: string,
  ) {
    const before = await exportNormalized();
    const broken = deepCopy(backup);
    mutate(broken);
    await expect(api.importBackup(broken)).rejects.toThrow(message);
    // данные не изменились
    expect(await exportNormalized()).toEqual(before);
  }

  it('пустое имя сферы — ошибка', async () => {
    await expectNameError(
      (b) => void (b.components[2].name = ''),
      'название сферы не может быть пустым',
    );
  });

  it('имя из одних пробелов — ошибка', async () => {
    await expectNameError(
      (b) => void (b.components[2].name = '   '),
      'название сферы не может быть пустым',
    );
  });

  it('дубль имён (точное совпадение) — ошибка', async () => {
    await expectNameError(
      (b) => void (b.components[4].name = 'Финансы'),
      'названия сфер повторяются',
    );
  });

  it('дубль имён с разным регистром — ошибка', async () => {
    await expectNameError(
      (b) => void (b.components[4].name = 'ФИНАНСЫ'),
      'названия сфер повторяются',
    );
  });

  it('имя длиннее 40 символов — ошибка', async () => {
    await expectNameError(
      (b) => void (b.components[0].name = 'д'.repeat(41)),
      'название сферы должно быть не длиннее 40 символов',
    );
  });

  it('имя ровно 40 символов валидно и сохраняется обрезанным по краям', async () => {
    const broken = deepCopy(backup);
    broken.components[0].name = `  ${'р'.repeat(40)}  `;
    await api.importBackup(broken);
    const components = await db.components.orderBy('order').toArray();
    expect(components[0].name).toBe('р'.repeat(40));
  });

  it('нечисловое имя сферы — ошибка', async () => {
    await expectNameError(
      (b) => void (b.components[2].name = 5 as unknown as string),
      'неверные данные сферы',
    );
  });

  it('пустой componentName записи — ошибка', async () => {
    await expectNameError(
      (b) => void (b.entries[0].componentName = ''),
      'название сферы в записи не может быть пустым',
    );
  });

  it('componentName из одних пробелов — ошибка', async () => {
    await expectNameError(
      (b) => void (b.entries[0].componentName = '   '),
      'название сферы в записи не может быть пустым',
    );
  });

  it('componentName длиннее 40 символов — ошибка', async () => {
    await expectNameError(
      (b) => void (b.entries[0].componentName = 'д'.repeat(41)),
      'название сферы в записи должно быть не длиннее 40 символов',
    );
  });

  it('имена сфер и componentName обрезаются при импорте; rename и saveNewVersion после импорта работают', async () => {
    const broken = deepCopy(backup);
    for (const c of broken.components) {
      c.name = `  ${c.name} `;
    }
    const ids = new Set(broken.components.map((c) => c.id));
    for (const e of broken.entries) {
      if (ids.has(e.componentId)) e.componentName = ` ${e.componentName} `;
    }
    await api.importBackup(broken);

    // имена сохранены trim-версиями
    const components = await db.components.orderBy('order').toArray();
    expect(components.map((c) => c.name)).toEqual([
      'Карьера и работа',
      'Финансы',
      'Здоровье и спорт',
      'Семья и отношения',
      'Личностный рост',
      'Отдых и удовольствия',
      'Друзья и окружение',
      'Духовность и смысл',
    ]);
    const byId = new Map(components.map((c) => [c.id, c.name]));
    for (const e of await db.entries.toArray()) {
      expect(e.componentName).toBe(byId.get(e.componentId));
    }

    // rename и новая версия после такого импорта работают
    await api.renameComponents([{ id: components[0].id, name: '  Работа мечты  ' }]);
    const v = await createVersionViaDraft();
    expect(v.number).toBe(3);
    const entry = await db.entries
      .where('[versionId+componentId]')
      .equals([v.id, components[0].id])
      .first();
    expect(entry!.componentName).toBe('Работа мечты');
  });

  it('бэкап с произвольными (не-uuid) id сфер и версий принимается; новая версия продолжает нумерацию с max+1', async () => {
    const foreign = deepCopy(backup);
    const componentIdMap = new Map(
      foreign.components.map((c, i) => [c.id, `sphere-${i}`]),
    );
    const versionIdMap = new Map(
      foreign.versions.map((v) => [v.id, `ver-${v.number}`]),
    );
    for (const c of foreign.components) c.id = componentIdMap.get(c.id)!;
    for (const v of foreign.versions) v.id = versionIdMap.get(v.id)!;
    for (const e of foreign.entries) {
      e.componentId = componentIdMap.get(e.componentId)!;
      e.versionId = versionIdMap.get(e.versionId)!;
    }

    const result = await api.importBackup(foreign);
    expect(result).toEqual({ versions: 2, components: 8 });
    const importedComponents = await db.components.orderBy('order').toArray();
    expect(importedComponents.map((c) => c.id)).toEqual([
      'sphere-0',
      'sphere-1',
      'sphere-2',
      'sphere-3',
      'sphere-4',
      'sphere-5',
      'sphere-6',
      'sphere-7',
    ]);
    expect((await db.versions.toArray()).map((v) => v.id)).toEqual([
      'ver-1',
      'ver-2',
    ]);

    const draft = await api.getDraftOrCreate();
    expect(draft.baseVersionId).toBe('ver-2');
    const v = await createVersionViaDraft();
    expect(v.number).toBe(3); // max(number) + 1, несмотря на произвольные id
  });
});
