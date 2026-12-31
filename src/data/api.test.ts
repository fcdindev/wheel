import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { db, resetDb } from './db';
import * as api from './api';
import { createVersionViaDraft, seedComponents } from './test-helpers';
import { DEFAULT_COMPONENT_NAMES } from './api';

beforeEach(async () => {
  await resetDb();
});

// ───────────────────────────── ensureSeed ─────────────────────────────

describe('ensureSeed', () => {
  it('создаёт 8 сфер с названиями по умолчанию в порядке order 0..7', async () => {
    await api.ensureSeed();
    const components = await db.components.orderBy('order').toArray();
    expect(components).toHaveLength(8);
    expect(components.map((c) => c.name)).toEqual([...DEFAULT_COMPONENT_NAMES]);
    expect(components.map((c) => c.order)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    for (const c of components) {
      expect(c.id).toBeTruthy();
      expect(typeof c.createdAt).toBe('number');
    }
  });

  it('идемпотентен: повторный вызов не создаёт дубликаты и не меняет записи', async () => {
    await api.ensureSeed();
    const first = await db.components.orderBy('order').toArray();
    await api.ensureSeed();
    const second = await db.components.orderBy('order').toArray();
    expect(second).toHaveLength(8);
    expect(second).toEqual(first);
  });

  it('не трогает уже существующие сферы (в т.ч. переименованные)', async () => {
    await api.ensureSeed();
    const components = await db.components.orderBy('order').toArray();
    await api.renameComponents([{ id: components[0].id, name: 'Моя работа' }]);
    await api.ensureSeed();
    const after = await db.components.orderBy('order').toArray();
    expect(after[0].name).toBe('Моя работа');
    expect(after).toHaveLength(8);
  });
});

// ───────────────────────────── getDraftOrCreate ─────────────────────────────

describe('getDraftOrCreate', () => {
  it('без версий создаёт пустой черновик: score null, comment "", baseVersionId null', async () => {
    await api.ensureSeed();
    const draft = await api.getDraftOrCreate();
    expect(draft.id).toBe('current');
    expect(draft.baseVersionId).toBeNull();
    expect(draft.note).toBe('');
    expect(Object.keys(draft.items)).toHaveLength(8);
    for (const item of Object.values(draft.items)) {
      expect(item.score).toBeNull();
      expect(item.comment).toBe('');
    }
    // черновик сохранён в БД
    expect(await db.draft.get('current')).toEqual(draft);
  });

  it('с версиями создаёт копию последней версии (score, comment, baseVersionId)', async () => {
    const v1 = await createVersionViaDraft({
      scores: [3, 4, 5, 6, 7, 8, 9, 10],
      comments: ['К1', 'К2', 'К3', 'К4', 'К5', 'К6', 'К7', 'К8'],
    });
    const v2 = await createVersionViaDraft({
      scores: [10, 9, 8, 7, 6, 5, 4, 3],
      comments: ['Н1', 'Н2', 'Н3', 'Н4', 'Н5', 'Н6', 'Н7', 'Н8'],
    });

    const draft = await api.getDraftOrCreate();
    expect(draft.baseVersionId).toBe(v2.id);
    expect(draft.note).toBe('');
    const components = await db.components.orderBy('order').toArray();
    for (let i = 0; i < 8; i++) {
      expect(draft.items[components[i].id]).toEqual({
        score: [10, 9, 8, 7, 6, 5, 4, 3][i],
        comment: `Н${i + 1}`,
      });
    }
    // baseVersionId не указывает на v1
    expect(draft.baseVersionId).not.toBe(v1.id);
  });

  it('повторный вызов не перезаписывает правки черновика', async () => {
    await api.ensureSeed();
    await api.getDraftOrCreate();
    const components = await db.components.orderBy('order').toArray();
    await api.saveDraftItem(components[2].id, { score: 7, comment: 'правка' });
    await api.saveDraftNote('Моя заметка');

    const draft = await api.getDraftOrCreate();
    expect(draft.items[components[2].id]).toEqual({ score: 7, comment: 'правка' });
    expect(draft.note).toBe('Моя заметка');
  });

  it('дополняет недостающие ключи сфер у существующего черновика', async () => {
    await api.ensureSeed();
    await api.getDraftOrCreate();
    // имитируем черновик без одного ключа
    const draft = (await db.draft.get('current'))!;
    const broken = { ...draft, items: { ...draft.items } };
    const components = await db.components.orderBy('order').toArray();
    delete broken.items[components[5].id];
    await db.draft.put(broken);

    const fixed = await api.getDraftOrCreate();
    expect(fixed.items[components[5].id]).toEqual({ score: null, comment: '' });
    expect(Object.keys(fixed.items)).toHaveLength(8);
  });
});

// ───────────────────────────── saveDraftItem ─────────────────────────────

describe('saveDraftItem', () => {
  it('создаёт черновик, если его не было', async () => {
    const components = await seedComponents();
    await api.saveDraftItem(components[0].id, { score: 5 });
    const draft = await db.draft.get('current');
    expect(draft).not.toBeNull();
    expect(draft!.items[components[0].id]).toEqual({ score: 5, comment: '' });
    expect(Object.keys(draft!.items)).toHaveLength(8);
  });

  it('параллельные патчи разных сфер не затирают друг друга', async () => {
    const components = await seedComponents();
    await Promise.all(
      components.map((c, i) =>
        api.saveDraftItem(c.id, { score: i + 1, comment: `параллельно ${i}` }),
      ),
    );
    const draft = await db.draft.get('current');
    for (let i = 0; i < 8; i++) {
      expect(draft!.items[components[i].id]).toEqual({
        score: i + 1,
        comment: `параллельно ${i}`,
      });
    }
  });

  it('параллельные патчи score и comment одной сферы применяются оба', async () => {
    const components = await seedComponents();
    await api.getDraftOrCreate();
    const id = components[3].id;
    await Promise.all([
      api.saveDraftItem(id, { score: 9 }),
      api.saveDraftItem(id, { comment: 'текст' }),
    ]);
    const draft = await db.draft.get('current');
    expect(draft!.items[id]).toEqual({ score: 9, comment: 'текст' });
  });

  it.each([
    ['0', 0],
    ['11', 11],
    ['дробное', 2.5],
    ['строка', '7' as unknown as number],
  ])('отклоняет некорректный score (%s) и не меняет черновик', async (_name, bad) => {
    const components = await seedComponents();
    await api.getDraftOrCreate();
    const before = await db.draft.get('current');

    await expect(
      api.saveDraftItem(components[0].id, { score: bad as number }),
    ).rejects.toThrow('Оценка должна быть целым числом от 1 до 10');

    expect(await db.draft.get('current')).toEqual(before);
  });

  it('допускает score = null (сброс оценки)', async () => {
    const components = await seedComponents();
    await api.getDraftOrCreate();
    await api.saveDraftItem(components[0].id, { score: 4 });
    await api.saveDraftItem(components[0].id, { score: null });
    const draft = await db.draft.get('current');
    expect(draft!.items[components[0].id].score).toBeNull();
  });

  it('обрезает комментарий до 2000 символов', async () => {
    const components = await seedComponents();
    await api.saveDraftItem(components[1].id, { comment: 'а'.repeat(2500) });
    const draft = await db.draft.get('current');
    expect(draft!.items[components[1].id].comment).toHaveLength(2000);
  });

  it('бросает ошибку для неизвестного componentId', async () => {
    await seedComponents();
    await expect(
      api.saveDraftItem('no-such-id', { score: 5 }),
    ).rejects.toThrow('Сфера не найдена');
  });
});

// ───────────────────────────── saveDraftNote ─────────────────────────────

describe('saveDraftNote', () => {
  it('обрезает заметку до 140 символов', async () => {
    await seedComponents();
    await api.saveDraftNote('н'.repeat(200));
    const draft = await db.draft.get('current');
    expect(draft!.note).toHaveLength(140);
  });

  it('создаёт черновик, если его не было', async () => {
    const components = await seedComponents();
    await api.saveDraftNote('Заметка');
    const draft = await db.draft.get('current');
    expect(draft!.note).toBe('Заметка');
    expect(Object.keys(draft!.items)).toHaveLength(8);
    expect(draft!.items[components[0].id].score).toBeNull();
  });
});

// ───────────────────────────── saveNewVersion ─────────────────────────────

describe('saveNewVersion', () => {
  it('без черновика бросает ошибку и не создаёт версию', async () => {
    await seedComponents();
    await expect(api.saveNewVersion()).rejects.toThrow('Нет черновика');
    expect(await db.versions.count()).toBe(0);
  });

  it('при неполных оценках бросает ошибку, черновик сохраняется, версия не создаётся', async () => {
    await seedComponents();
    await api.getDraftOrCreate();
    const components = await db.components.orderBy('order').toArray();
    for (let i = 0; i < 7; i++) {
      await api.saveDraftItem(components[i].id, { score: i + 1 });
    }
    await expect(api.saveNewVersion()).rejects.toThrow(
      'Оцените все сферы по шкале от 1 до 10',
    );
    expect(await db.versions.count()).toBe(0);
    expect(await db.entries.count()).toBe(0);
    const draft = await db.draft.get('current');
    expect(draft).not.toBeNull();
    expect(draft!.items[components[7].id].score).toBeNull();
  });

  it('создаёт версии с номерами 1, 2, 3 и удаляет черновик', async () => {
    const v1 = await createVersionViaDraft();
    const v2 = await createVersionViaDraft({ scores: [2, 3, 4, 5, 6, 7, 8, 9] });
    const v3 = await createVersionViaDraft({ scores: [3, 4, 5, 6, 7, 8, 9, 10] });

    expect([v1.number, v2.number, v3.number]).toEqual([1, 2, 3]);
    expect(await db.versions.count()).toBe(3);
    expect(await db.entries.count()).toBe(24);
    expect(await db.draft.get('current')).toBeUndefined();
    for (const v of [v1, v2, v3]) {
      expect(await db.entries.where('versionId').equals(v.id).count()).toBe(8);
    }
  });

  it('записывает note с trim; записи содержат score и comment из черновика', async () => {
    const v = await createVersionViaDraft({
      scores: [1, 2, 3, 4, 5, 6, 7, 8],
      note: '  Январь 2027  ',
    });
    expect(v.note).toBe('Январь 2027');
    const components = await db.components.orderBy('order').toArray();
    const entries = await db.entries.where('versionId').equals(v.id).toArray();
    const byComponent = new Map(entries.map((e) => [e.componentId, e]));
    for (let i = 0; i < 8; i++) {
      const e = byComponent.get(components[i].id)!;
      expect(e.score).toBe(i + 1);
      expect(e.comment).toBe(`Комментарий ${i + 1}`);
      expect(e.componentName).toBe(components[i].name);
    }
  });

  it('делает снимок имён: после переименования новая версия — с новыми именами, старая — со старыми', async () => {
    const v1 = await createVersionViaDraft();
    const components = await db.components.orderBy('order').toArray();
    await api.renameComponents([{ id: components[0].id, name: 'Новая карьера' }]);
    const v2 = await createVersionViaDraft();

    const e1 = await db.entries
      .where('[versionId+componentId]')
      .equals([v1.id, components[0].id])
      .first();
    const e2 = await db.entries
      .where('[versionId+componentId]')
      .equals([v2.id, components[0].id])
      .first();
    expect(e1!.componentName).toBe('Карьера и работа');
    expect(e2!.componentName).toBe('Новая карьера');
  });
});

// ───────────────────────────── startDraftFromVersion ─────────────────────────────

describe('startDraftFromVersion', () => {
  it('заменяет черновик копией версии (score, comment, baseVersionId, note="")', async () => {
    const v1 = await createVersionViaDraft({
      scores: [5, 5, 5, 5, 5, 5, 5, 5],
      comments: ['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'A8'],
      note: 'Старая заметка',
    });
    await createVersionViaDraft(); // v2, чтобы черновик по умолчанию копировал её

    await api.startDraftFromVersion(v1.id);
    const draft = await db.draft.get('current')!;
    expect(draft!.baseVersionId).toBe(v1.id);
    expect(draft!.note).toBe('');
    const components = await db.components.orderBy('order').toArray();
    for (let i = 0; i < 8; i++) {
      expect(draft!.items[components[i].id]).toEqual({
        score: 5,
        comment: `A${i + 1}`,
      });
    }
  });

  it('для несуществующей версии бросает ошибку и не меняет черновик', async () => {
    await createVersionViaDraft();
    await api.getDraftOrCreate();
    const components = await db.components.orderBy('order').toArray();
    await api.saveDraftItem(components[0].id, { score: 2 });
    const before = await db.draft.get('current');

    await expect(api.startDraftFromVersion('missing')).rejects.toThrow(
      'Версия не найдена',
    );
    expect(await db.draft.get('current')).toEqual(before);
  });
});

// ───────────────────────────── deleteVersion ─────────────────────────────

describe('deleteVersion', () => {
  it('удаляет версию и её записи, остальные не трогает, нумерация не сдвигается', async () => {
    const v1 = await createVersionViaDraft();
    const v2 = await createVersionViaDraft();
    const v3 = await createVersionViaDraft();

    await api.deleteVersion(v2.id);

    const remaining = await db.versions.toArray();
    expect(remaining.map((v) => v.number).sort()).toEqual([1, 3]);
    expect(await db.versions.get(v1.id)).toEqual(v1);
    expect(await db.versions.get(v3.id)).toEqual(v3);
    expect(await db.entries.where('versionId').equals(v2.id).count()).toBe(0);
    expect(await db.entries.count()).toBe(16);
    // нумерация не сдвигается: следующая версия — 4
    const v4 = await createVersionViaDraft();
    expect(v4.number).toBe(4);
  });

  it('после удаления последней версии следующая получает её номер (max+1)', async () => {
    await createVersionViaDraft();
    const v2 = await createVersionViaDraft();
    await api.deleteVersion(v2.id);
    const again = await createVersionViaDraft();
    expect(again.number).toBe(2);
  });

  it('несуществующая версия — не ошибка; черновик не трогается', async () => {
    await createVersionViaDraft();
    await api.getDraftOrCreate();
    const before = await db.draft.get('current');
    await expect(api.deleteVersion('missing')).resolves.toBeUndefined();
    expect(await db.draft.get('current')).toEqual(before);
    expect(await db.versions.count()).toBe(1);
  });
});

// ───────────────────────────── renameComponents ─────────────────────────────

describe('renameComponents', () => {
  it('переименовывает по id, обрезая пробелы', async () => {
    const components = await seedComponents();
    await api.renameComponents([
      { id: components[0].id, name: '  Работа  ' },
      { id: components[1].id, name: 'Деньги' },
    ]);
    const after = await db.components.orderBy('order').toArray();
    expect(after[0].name).toBe('Работа');
    expect(after[1].name).toBe('Деньги');
    expect(after[2].name).toBe(DEFAULT_COMPONENT_NAMES[2]);
  });

  it.each([
    ['дубли без учёта регистра', 'ЗДОРОВЬЕ И СПОРТ', 'не должны повторяться'],
    ['пустое название', '', 'не может быть пустым'],
    ['название из одних пробелов', '   ', 'не может быть пустым'],
  ])('отклоняет %s без изменений в БД', async (_label, newName, message) => {
    const components = await seedComponents();
    const before = await db.components.orderBy('order').toArray();
    await expect(
      api.renameComponents([{ id: components[3].id, name: newName }]),
    ).rejects.toThrow(message);
    expect(await db.components.orderBy('order').toArray()).toEqual(before);
  });

  it('отклоняет название длиннее 40 символов', async () => {
    const components = await seedComponents();
    const before = await db.components.orderBy('order').toArray();
    await expect(
      api.renameComponents([{ id: components[0].id, name: 'д'.repeat(41) }]),
    ).rejects.toThrow('не длиннее 40 символов');
    expect(await db.components.orderBy('order').toArray()).toEqual(before);
  });

  it('отклоняет неизвестный id', async () => {
    await seedComponents();
    await expect(
      api.renameComponents([{ id: 'nope', name: 'Работа' }]),
    ).rejects.toThrow('Сфера не найдена');
  });

  it('дубликат между обновляемой и существующей сферой — ошибка без изменений', async () => {
    const components = await seedComponents();
    const before = await db.components.orderBy('order').toArray();
    await expect(
      api.renameComponents([{ id: components[0].id, name: 'финансы' }]),
    ).rejects.toThrow('не должны повторяться');
    expect(await db.components.orderBy('order').toArray()).toEqual(before);
  });

  it('принимает название ровно 40 символов', async () => {
    const components = await seedComponents();
    const name = 'р'.repeat(40);
    await expect(
      api.renameComponents([{ id: components[0].id, name }]),
    ).resolves.toBeUndefined();
    const after = await db.components.orderBy('order').toArray();
    expect(after[0].name).toBe(name);
  });
});

// ───────────────────────────── Хуки и VersionView / summaries ─────────────────────────────

async function hookResult<T>(useHook: () => T, ready: (v: T) => boolean): Promise<T> {
  const { result } = renderHook(useHook);
  await waitFor(() => {
    expect(result.current).toBeDefined();
    if (result.current !== undefined) expect(ready(result.current)).toBe(true);
  });
  return result.current;
}

describe('hooks', () => {
  it('useComponents: undefined до загрузки, потом 8 сфер по order', async () => {
    const components = await seedComponents();
    const value = await hookResult(
      () => api.useComponents(),
      (v) => Array.isArray(v) && v.length === 8,
    );
    expect(value!.map((c) => c.id)).toEqual(components.map((c) => c.id));
  });

  it('useDraft: null, когда черновика нет; черновик, когда есть', async () => {
    await seedComponents();
    expect(await hookResult(() => api.useDraft(), (v) => v === null)).toBeNull();
    await api.getDraftOrCreate();
    const draft = await hookResult(() => api.useDraft(), (v) => v !== null);
    expect(draft!.id).toBe('current');
  });

  it('useVersions: новые сверху', async () => {
    const v1 = await createVersionViaDraft();
    const v2 = await createVersionViaDraft();
    const versions = await hookResult(
      () => api.useVersions(),
      (v) => Array.isArray(v) && v.length === 2,
    );
    expect(versions!.map((v) => v.number)).toEqual([v2.number, v1.number]);
  });

  it('useLatestVersionView: null без версий; последняя версия с previous и средним', async () => {
    await seedComponents();
    expect(
      await hookResult(() => api.useLatestVersionView(), (v) => v === null),
    ).toBeNull();

    await createVersionViaDraft({ scores: [1, 2, 3, 4, 5, 6, 7, 8] }); // avg 4.5
    const latest = await createVersionViaDraft({ scores: [2, 3, 4, 5, 6, 7, 8, 9] }); // avg 5.5
    const view = await hookResult(
      () => api.useLatestVersionView(),
      (v) => v !== null,
    );
    expect(view!.version.id).toBe(latest.id);
    expect(view!.average).toBe(5.5);
    expect(view!.previous).not.toBeNull();
    expect(view!.previous!.average).toBe(4.5);
    expect(view!.previous!.version.number).toBe(1);
    // entries: ровно 8, в порядке order сфер
    const components = await db.components.orderBy('order').toArray();
    expect(view!.entries.map((e) => e.componentId)).toEqual(
      components.map((c) => c.id),
    );
    expect(view!.entries.every((e) => e.versionId === latest.id)).toBe(true);
  });

  it('useVersionView: null для несуществующей; previous — версия с максимальным number < текущей', async () => {
    await seedComponents();
    const v1 = await createVersionViaDraft();
    const v2 = await createVersionViaDraft();
    const v3 = await createVersionViaDraft();
    await api.deleteVersion(v2.id); // предыдущей для v3 становится v1

    expect(
      await hookResult(() => api.useVersionView('missing'), (v) => v === null),
    ).toBeNull();

    const view = await hookResult(
      () => api.useVersionView(v3.id),
      (v) => v !== null,
    );
    expect(view!.version.number).toBe(3);
    expect(view!.previous!.version.id).toBe(v1.id);
    expect(view!.previous!.version.number).toBe(1);
    expect(view!.entries).toHaveLength(8);
  });

  it('useVersionView: у первой версии previous = null', async () => {
    const v1 = await createVersionViaDraft();
    const view = await hookResult(
      () => api.useVersionView(v1.id),
      (v) => v !== null,
    );
    expect(view!.previous).toBeNull();
  });

  it('useVersionSummaries: новые сверху, average без округления, deltaAverage к предыдущей (null у первой)', async () => {
    await createVersionViaDraft({ scores: [1, 1, 1, 1, 2, 2, 2, 2] }); // avg 1.5
    await createVersionViaDraft({ scores: [2, 2, 2, 2, 2, 2, 2, 2] }); // avg 2
    await createVersionViaDraft({ scores: [4, 4, 4, 4, 4, 4, 4, 4] }); // avg 4

    const summaries = await hookResult(
      () => api.useVersionSummaries(),
      (v) => Array.isArray(v) && v.length === 3,
    );
    expect(summaries!.map((s) => s.version.number)).toEqual([3, 2, 1]);
    expect(summaries![0].average).toBe(4);
    expect(summaries![0].deltaAverage).toBe(2); // 4 − 2
    expect(summaries![1].average).toBe(2);
    expect(summaries![1].deltaAverage).toBe(0.5); // 2 − 1.5
    expect(summaries![2].average).toBe(1.5);
    expect(summaries![2].deltaAverage).toBeNull();
  });

  it('useVersionSummaries пересчитывается после удаления версии', async () => {
    await createVersionViaDraft({ scores: [1, 1, 1, 1, 1, 1, 1, 1] }); // avg 1
    const v2 = await createVersionViaDraft({ scores: [5, 5, 5, 5, 5, 5, 5, 5] }); // avg 5
    await createVersionViaDraft({ scores: [7, 7, 7, 7, 7, 7, 7, 7] }); // avg 7

    let summaries = await hookResult(
      () => api.useVersionSummaries(),
      (v) => Array.isArray(v) && v.length === 3,
    );
    expect(summaries!.map((s) => s.deltaAverage)).toEqual([2, 4, null]);

    await api.deleteVersion(v2.id);
    summaries = await hookResult(
      () => api.useVersionSummaries(),
      (v) => Array.isArray(v) && v.length === 2,
    );
    expect(summaries!.map((s) => s.version.number)).toEqual([3, 1]);
    expect(summaries![0].deltaAverage).toBe(6); // 7 − 1
    expect(summaries![1].deltaAverage).toBeNull();
  });
});
