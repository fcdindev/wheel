/**
 * ПУБЛИЧНЫЙ API СЛОЯ ДАННЫХ (контракт для UI). Реализацию пишет агент данных.
 * UI импортирует ТОЛЬКО отсюда и из ./types — напрямую к Dexie/IndexedDB не обращается.
 */
import { useLiveQuery } from 'dexie-react-hooks';
import type {
  BackupFile,
  Component,
  Draft,
  DraftItem,
  Entry,
  VersionSummary,
  VersionView,
  WheelVersion,
} from './types';
import {
  COMPONENT_COUNT,
  COMPONENT_NAME_MAX_LENGTH,
  NOTE_MAX_LENGTH,
  SCORE_MAX,
  SCORE_MIN,
} from './types';
import { db } from './db';

/** 8 стандартных названий сфер в порядке отображения (order 0..7). */
export const DEFAULT_COMPONENT_NAMES: readonly string[] = [
  'Карьера и работа',
  'Финансы',
  'Здоровье и спорт',
  'Семья и отношения',
  'Личностный рост',
  'Отдых и удовольствия',
  'Друзья и окружение',
  'Духовность и смысл',
];

/** Максимум символов в комментарии сферы (см. SPEC.md, раздел 3). */
const COMMENT_MAX_LENGTH = 2000;

// ───────────────────────────── Внутренние помощники ─────────────────────────────

function genId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function isIntegerScore(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= SCORE_MIN &&
    value <= SCORE_MAX
  );
}

function averageOf(entries: Entry[]): number {
  if (entries.length === 0) return 0;
  const sum = entries.reduce((acc, e) => acc + e.score, 0);
  return sum / entries.length;
}

function fail(message: string): never {
  throw new Error(message);
}

/**
 * Собирает объект VersionView для версии: записи в порядке Component.order,
 * среднее и ближайшая предыдущая версия. Все чтения — внутри вызывающего
 * useLiveQuery, чтобы liveQuery был реактивным.
 */
async function computeVersionView(version: WheelVersion): Promise<VersionView> {
  const [components, entries] = await Promise.all([
    db.components.orderBy('order').toArray(),
    db.entries.where('versionId').equals(version.id).toArray(),
  ]);
  const byComponent = new Map(entries.map((e) => [e.componentId, e]));
  const orderedEntries = components
    .map((c) => byComponent.get(c.id))
    .filter((e): e is Entry => e !== undefined);

  const previousVersion = await db.versions
    .where('number')
    .below(version.number)
    .last();

  let previous: VersionView['previous'] = null;
  if (previousVersion) {
    const prevEntries = await db.entries
      .where('versionId')
      .equals(previousVersion.id)
      .toArray();
    const prevByComponent = new Map(prevEntries.map((e) => [e.componentId, e]));
    const prevOrdered = components
      .map((c) => prevByComponent.get(c.id))
      .filter((e): e is Entry => e !== undefined);
    previous = {
      version: previousVersion,
      entries: prevOrdered,
      average: averageOf(prevOrdered),
    };
  }

  return {
    version,
    entries: orderedEntries,
    average: averageOf(orderedEntries),
    previous,
  };
}

/**
 * Читает текущие сферы, отсортированные по order. Вызывать внутри транзакции.
 */
function readComponentsInOrder(): Promise<Component[]> {
  return db.components.orderBy('order').toArray();
}

/**
 * Строит объект черновика: копия последней версии или пустой.
 * Вызывать только внутри rw-транзакции, включающей draft/components/versions/entries.
 */
async function buildDraftObject(): Promise<Draft> {
  const components = await readComponentsInOrder();
  const latest = await db.versions.orderBy('number').last();
  const items: Record<string, DraftItem> = {};
  if (latest) {
    const entries = await db.entries
      .where('versionId')
      .equals(latest.id)
      .toArray();
    const byComponent = new Map(entries.map((e) => [e.componentId, e]));
    for (const c of components) {
      const entry = byComponent.get(c.id);
      items[c.id] = {
        score: entry ? entry.score : null,
        comment: entry ? entry.comment : '',
      };
    }
  } else {
    for (const c of components) {
      items[c.id] = { score: null, comment: '' };
    }
  }
  return {
    id: 'current',
    baseVersionId: latest ? latest.id : null,
    items,
    note: '',
    updatedAt: Date.now(),
  };
}

/**
 * Дополняет черновик недостающими ключами текущих сфер (на месте — в транзакции).
 * Возвращает черновик (возможно, тот же объект, если ничего дополнять не нужно).
 */
async function ensureDraftKeys(draft: Draft): Promise<Draft> {
  const components = await readComponentsInOrder();
  let changed = false;
  const items = { ...draft.items };
  for (const c of components) {
    if (!items[c.id]) {
      items[c.id] = { score: null, comment: '' };
      changed = true;
    }
  }
  return changed ? { ...draft, items } : draft;
}

/** Возвращает черновик из транзакции: существующий (с ключами всех сфер) или новый (сохранённый). */
async function getDraftInTransaction(): Promise<Draft> {
  const existing = await db.draft.get('current');
  if (existing) {
    const fixed = await ensureDraftKeys(existing);
    if (fixed !== existing) await db.draft.put(fixed);
    return fixed;
  }
  const created = await buildDraftObject();
  await db.draft.put(created);
  return created;
}

// ───────────────────────────── Read hooks (Dexie liveQuery) ─────────────────────────────
// undefined — данные ещё загружаются; иное значение — результат.

/** Все 8 сфер, отсортированы по order. После первого запуска всегда 8. */
export function useComponents(): Component[] | undefined {
  return useLiveQuery(() => db.components.orderBy('order').toArray(), []);
}

/** Все версии, новые сверху (по number по убыванию). */
export function useVersions(): WheelVersion[] | undefined {
  return useLiveQuery(() => db.versions.orderBy('number').reverse().toArray(), []);
}

/** Последняя (максимальный number) версия. undefined — загрузка, null — версий ещё нет. */
export function useLatestVersionView(): VersionView | null | undefined {
  return useLiveQuery(async () => {
    const latest = await db.versions.orderBy('number').last();
    if (!latest) return null;
    return computeVersionView(latest);
  }, []);
}

/** Конкретная версия. undefined — загрузка, null — не найдена. */
export function useVersionView(versionId: string): VersionView | null | undefined {
  return useLiveQuery(
    async () => {
      const version = await db.versions.get(versionId);
      if (!version) return null;
      return computeVersionView(version);
    },
    [versionId],
  );
}

/** Текущий черновик. undefined — загрузка, null — черновика нет. */
export function useDraft(): Draft | null | undefined {
  return useLiveQuery(async () => (await db.draft.get('current')) ?? null, []);
}

/**
 * Сводки всех версий для списка истории, новые сверху (по number по убыванию).
 * deltaAverage считается относительно предыдущей версии (следующей в списке).
 */
export function useVersionSummaries(): VersionSummary[] | undefined {
  return useLiveQuery(async () => {
    const versions = await db.versions.orderBy('number').reverse().toArray();
    const entries = await db.entries.toArray();
    const entriesByVersion = new Map<string, Entry[]>();
    for (const e of entries) {
      const list = entriesByVersion.get(e.versionId);
      if (list) list.push(e);
      else entriesByVersion.set(e.versionId, [e]);
    }
    const averages = versions.map((v) => averageOf(entriesByVersion.get(v.id) ?? []));
    return versions.map((version, i) => ({
      version,
      average: averages[i],
      deltaAverage: i + 1 < versions.length ? averages[i] - averages[i + 1] : null,
    }));
  }, []);
}

// ───────────────────────────── Инициализация ─────────────────────────────

/**
 * Идемпотентно создаёт 8 сфер по умолчанию, если в БД ещё нет ни одной сферы.
 * Вызывается один раз при старте приложения ДО первого рендера данных (main.tsx).
 */
export async function ensureSeed(): Promise<void> {
  await db.transaction('rw', db.components, async () => {
    const count = await db.components.count();
    if (count > 0) return;
    const now = Date.now();
    await db.components.bulkAdd(
      DEFAULT_COMPONENT_NAMES.map((name, order) => ({
        id: genId(),
        name,
        order,
        createdAt: now,
      })),
    );
  });
}

// ───────────────────────────── Черновик и версии ─────────────────────────────

/**
 * Возвращает существующий черновик (гарантируя наличие ключей для всех текущих сфер),
 * либо создаёт и СРАЗУ СОХРАНЯЕТ новый черновик:
 *  - если есть сохранённые версии — копия последней версии (оценки и комментарии, baseVersionId = latest.id, note = '');
 *  - если версий нет — все score = null, comment = '', baseVersionId = null, note = ''.
 */
export async function getDraftOrCreate(): Promise<Draft> {
  return db.transaction(
    'rw',
    db.draft,
    db.components,
    db.versions,
    db.entries,
    getDraftInTransaction,
  );
}

/**
 * Атомарно (в транзакции) обновляет оценку/комментарий одной сферы в черновике.
 * Если черновика ещё нет — создаёт его (как getDraftOrCreate), затем применяет патч.
 * score: целое 1..10 или null; comment: строка (обрезать? нет — хранить как ввёл пользователь, но не длиннее 2000 символов).
 * Обновляет updatedAt.
 */
export async function saveDraftItem(
  componentId: string,
  patch: Partial<DraftItem>,
): Promise<void> {
  await db.transaction(
    'rw',
    db.draft,
    db.components,
    db.versions,
    db.entries,
    async () => {
      if ('score' in patch && patch.score !== undefined) {
        if (patch.score !== null && !isIntegerScore(patch.score)) {
          fail('Оценка должна быть целым числом от 1 до 10');
        }
      }
      if ('comment' in patch && patch.comment !== undefined) {
        if (typeof patch.comment !== 'string') {
          fail('Некорректный комментарий');
        }
      }
      const component = await db.components.get(componentId);
      if (!component) fail('Сфера не найдена');

      const draft = await getDraftInTransaction();
      const item = draft.items[componentId] ?? { score: null, comment: '' };
      const next: DraftItem = { ...item };
      if ('score' in patch) next.score = patch.score ?? null;
      if ('comment' in patch && patch.comment !== undefined) {
        next.comment = patch.comment.slice(0, COMMENT_MAX_LENGTH);
      }
      await db.draft.put({
        ...draft,
        items: { ...draft.items, [componentId]: next },
        updatedAt: Date.now(),
      });
    },
  );
}

/** Сохраняет заметку черновика (обрезать до NOTE_MAX_LENGTH). Создаёт черновик при отсутствии. */
export async function saveDraftNote(note: string): Promise<void> {
  await db.transaction(
    'rw',
    db.draft,
    db.components,
    db.versions,
    db.entries,
    async () => {
      const draft = await getDraftInTransaction();
      await db.draft.put({
        ...draft,
        note: String(note ?? '').slice(0, NOTE_MAX_LENGTH),
        updatedAt: Date.now(),
      });
    },
  );
}

/** Удаляет черновик (если есть). Сохранённые версии не трогает. */
export async function discardDraft(): Promise<void> {
  await db.draft.delete('current');
}

/**
 * Заменяет черновик копией указанной версии (оценки, комментарии; имена — текущие сферы;
 * baseVersionId = versionId, note = '', updatedAt = now). Бросает Error, если версия не найдена.
 */
export async function startDraftFromVersion(versionId: string): Promise<void> {
  await db.transaction(
    'rw',
    db.draft,
    db.components,
    db.versions,
    db.entries,
    async () => {
      const version = await db.versions.get(versionId);
      if (!version) fail('Версия не найдена');

      const components = await readComponentsInOrder();
      const entries = await db.entries
        .where('versionId')
        .equals(versionId)
        .toArray();
      const byComponent = new Map(entries.map((e) => [e.componentId, e]));
      const items: Record<string, DraftItem> = {};
      for (const c of components) {
        const entry = byComponent.get(c.id);
        items[c.id] = {
          score: entry ? entry.score : null,
          comment: entry ? entry.comment : '',
        };
      }
      await db.draft.put({
        id: 'current',
        baseVersionId: versionId,
        items,
        note: '',
        updatedAt: Date.now(),
      });
    },
  );
}

/**
 * Создаёт новую версию из черновика (в одной транзакции):
 *  - проверяет, что черновик есть и у ВСЕХ 8 текущих сфер score — целое 1..10
 *    (иначе Error с понятным русским текстом, например «Оцените все сферы по шкале от 1 до 10»);
 *  - number = (максимальный существующий number) + 1 (или 1); (удаление версий нумерацию не сдвигает)
 *  - id = crypto.randomUUID(); createdAt = Date.now(); note = черновик.note.trim();
 *  - entries: по одной на каждую сферу, componentName = текущее имя сферы (trim), score, comment;
 *  - удаляет черновик; возвращает созданную версию.
 */
export async function saveNewVersion(): Promise<WheelVersion> {
  return db.transaction(
    'rw',
    db.draft,
    db.components,
    db.versions,
    db.entries,
    async () => {
      const draft = await db.draft.get('current');
      if (!draft) fail('Нет черновика для сохранения');

      const components = await readComponentsInOrder();
      const notRated = components.filter(
        (c) => !isIntegerScore(draft.items[c.id]?.score ?? null),
      );
      if (notRated.length > 0) {
        fail('Оцените все сферы по шкале от 1 до 10');
      }

      const latest = await db.versions.orderBy('number').last();
      const version: WheelVersion = {
        id: genId(),
        number: latest ? latest.number + 1 : 1,
        createdAt: Date.now(),
        note: draft.note.trim(),
      };
      const entries: Entry[] = components.map((c) => ({
        versionId: version.id,
        componentId: c.id,
        componentName: c.name.trim(),
        score: draft.items[c.id].score as number,
        comment: draft.items[c.id].comment ?? '',
      }));

      await db.versions.add(version);
      await db.entries.bulkAdd(entries);
      await db.draft.delete('current');
      return version;
    },
  );
}

/** Удаляет версию и все её записи. Черновик не трогает. Несуществующая версия — не ошибка. */
export async function deleteVersion(versionId: string): Promise<void> {
  await db.transaction('rw', db.versions, db.entries, async () => {
    await db.versions.delete(versionId);
    await db.entries.where('versionId').equals(versionId).delete();
  });
}

// ───────────────────────────── Сферы ─────────────────────────────

/**
 * Переименовывает сферы (только переданные id). Имена обрезаются по краям.
 * Валидация: непустое, ≤ COMPONENT_NAME_MAX_LENGTH, без дублей (без учёта регистра).
 * При ошибке бросает Error с русским текстом; при ошибке не меняет ничего.
 * Сохранённые версии не меняются (там снимок имён).
 */
export async function renameComponents(
  updates: Array<{ id: string; name: string }>,
): Promise<void> {
  await db.transaction('rw', db.components, async () => {
    const components = await readComponentsInOrder();
    const byId = new Map(components.map((c) => [c.id, c]));

    // Дубликаты id в updates: последнее значение побеждает.
    const uniqueUpdates = new Map<string, string>();
    for (const update of updates) {
      if (!byId.has(update.id)) fail('Сфера не найдена');
      uniqueUpdates.set(update.id, update.name);
    }

    const names = new Map(components.map((c) => [c.id, c.name]));
    for (const [id, rawName] of uniqueUpdates) {
      const name = rawName.trim();
      if (!name) fail('Название сферы не может быть пустым');
      if (name.length > COMPONENT_NAME_MAX_LENGTH) {
        fail(
          `Название сферы должно быть не длиннее ${COMPONENT_NAME_MAX_LENGTH} символов`,
        );
      }
      names.set(id, name);
    }

    // Дубликаты имён без учёта регистра — по итоговому набору из 8 названий.
    const seen = new Set<string>();
    for (const name of names.values()) {
      const key = name.toLowerCase();
      if (seen.has(key)) fail('Названия сфер не должны повторяться');
      seen.add(key);
    }

    for (const [id, name] of names) {
      if (uniqueUpdates.has(id)) await db.components.update(id, { name });
    }
  });
}

// ───────────────────────────── Резервная копия ─────────────────────────────

/** Собирает резервную копию: components, versions (по возрастанию number), entries. Черновик не включается. */
export async function exportBackup(): Promise<BackupFile> {
  const [components, versions, entries] = await Promise.all([
    db.components.orderBy('order').toArray(),
    db.versions.orderBy('number').toArray(),
    db.entries.toArray(),
  ]);
  return {
    schemaVersion: 1,
    app: 'balance-wheel',
    exportedAt: new Date().toISOString(),
    components,
    versions,
    entries,
  };
}

// ── Валидация резервной копии (строгая, до любых изменений в БД) ──

interface ValidBackup {
  components: Component[];
  versions: WheelVersion[];
  entries: Entry[];
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Валидирует имя сферы (для сфер и снимков имён в записях), возвращает trim-версию. */
function validateComponentName(name: unknown, what: string): string {
  if (typeof name !== 'string') {
    fail(`Файл повреждён: неверные данные ${what}`);
  }
  const trimmed = name.trim();
  if (!trimmed) {
    fail(`Файл повреждён: название ${what} не может быть пустым`);
  }
  if (trimmed.length > COMPONENT_NAME_MAX_LENGTH) {
    fail(
      `Файл повреждён: название ${what} должно быть не длиннее ${COMPONENT_NAME_MAX_LENGTH} символов`,
    );
  }
  return trimmed;
}

function validateComponents(raw: unknown): Component[] {
  if (!Array.isArray(raw)) {
    fail('Файл повреждён: неверный список сфер');
  }
  if (raw.length !== COMPONENT_COUNT) {
    fail(
      `Файл повреждён: в резервной копии должно быть ровно ${COMPONENT_COUNT} сфер`,
    );
  }
  const components: Component[] = raw.map((item) => {
    if (!isPlainObject(item)) {
      fail('Файл повреждён: неверные данные сферы');
    }
    if (
      typeof item.id !== 'string' ||
      item.id === '' ||
      typeof item.createdAt !== 'number' ||
      typeof item.order !== 'number' ||
      !Number.isInteger(item.order) ||
      item.order < 0 ||
      item.order >= COMPONENT_COUNT
    ) {
      fail('Файл повреждён: неверные данные сферы');
    }
    return {
      id: item.id,
      name: validateComponentName(item.name, 'сферы'),
      order: item.order,
      createdAt: item.createdAt,
    };
  });
  const ids = new Set(components.map((c) => c.id));
  if (ids.size !== components.length) {
    fail('Файл повреждён: id сфер повторяются');
  }
  const orders = new Set(components.map((c) => c.order));
  if (orders.size !== components.length) {
    fail('Файл повреждён: порядок сфер (order) повторяется');
  }
  const names = new Set<string>();
  for (const c of components) {
    const key = c.name.toLowerCase();
    if (names.has(key)) {
      fail('Файл повреждён: названия сфер повторяются');
    }
    names.add(key);
  }
  return components;
}

function validateVersions(raw: unknown): WheelVersion[] {
  if (!Array.isArray(raw)) {
    fail('Файл повреждён: неверный список версий');
  }
  const versions: WheelVersion[] = raw.map((item) => {
    if (!isPlainObject(item)) {
      fail('Файл повреждён: неверные данные версии');
    }
    if (
      typeof item.id !== 'string' ||
      item.id === '' ||
      typeof item.createdAt !== 'number' ||
      typeof item.note !== 'string' ||
      typeof item.number !== 'number' ||
      !Number.isInteger(item.number) ||
      item.number < 1
    ) {
      fail('Файл повреждён: неверные данные версии');
    }
    return {
      id: item.id,
      number: item.number,
      createdAt: item.createdAt,
      note: item.note,
    };
  });
  const ids = new Set(versions.map((v) => v.id));
  if (ids.size !== versions.length) {
    fail('Файл повреждён: id версий повторяются');
  }
  const numbers = new Set(versions.map((v) => v.number));
  if (numbers.size !== versions.length) {
    fail('Файл повреждён: номера версий повторяются');
  }
  return versions;
}

function validateEntries(
  raw: unknown,
  components: Component[],
  versions: WheelVersion[],
): Entry[] {
  if (!Array.isArray(raw)) {
    fail('Файл повреждён: неверный список записей');
  }
  const componentIds = new Set(components.map((c) => c.id));
  const versionIds = new Set(versions.map((v) => v.id));
  const pairs = new Set<string>();
  const entries: Entry[] = raw.map((item) => {
    if (!isPlainObject(item)) {
      fail('Файл повреждён: неверные данные записи');
    }
    if (
      typeof item.versionId !== 'string' ||
      typeof item.componentId !== 'string' ||
      typeof item.comment !== 'string'
    ) {
      fail('Файл повреждён: неверные данные записи');
    }
    if (!isIntegerScore(item.score)) {
      fail('Файл повреждён: оценка должна быть целым числом от 1 до 10');
    }
    if (!componentIds.has(item.componentId)) {
      fail('Файл повреждён: запись ссылается на несуществующую сферу');
    }
    if (!versionIds.has(item.versionId)) {
      fail('Файл повреждён: запись ссылается на несуществующую версию');
    }
    const componentName = validateComponentName(item.componentName, 'сферы в записи');
    const key = `${item.versionId}\u0000${item.componentId}`;
    if (pairs.has(key)) {
      fail('Файл повреждён: для одной сферы встречаются две записи одной версии');
    }
    pairs.add(key);
    return {
      versionId: item.versionId,
      componentId: item.componentId,
      componentName,
      score: item.score,
      comment: item.comment,
    };
  });
  const expectedPairs = versions.length * components.length;
  if (pairs.size !== expectedPairs) {
    fail('Файл повреждён: не у всех сфер есть запись для каждой версии');
  }
  return entries;
}

/**
 * Полная замена данных из резервной копии (одна транзакция):
 *  - строгая валидация формата (app, schemaVersion, 8 сфер с уникальными id и order 0..7,
 *    имена сфер — после trim непустые, ≤ COMPONENT_NAME_MAX_LENGTH, без дублей без учёта регистра;
 *    в БД сохраняются trim-версии имён;
 *    версии с уникальными id и положительными целыми уникальными number, записи: ровно по одной
 *    на каждую сферу для каждой версии, score — целое 1..10, componentId существует,
 *    componentName записи — после trim непустой, ≤ COMPONENT_NAME_MAX_LENGTH);
 *  - при ошибке бросает Error с понятным русским текстом, данные не меняются;
 *  - при успехе заменяет components/versions/entries и УДАЛЯЕТ черновик;
 *  - возвращает количество версий и сфер.
 */
export async function importBackup(
  data: unknown,
): Promise<{ versions: number; components: number }> {
  if (!isPlainObject(data)) {
    fail('Это не файл резервной копии «Колеса баланса»');
  }
  if (data.app !== 'balance-wheel' || data.schemaVersion !== 1) {
    fail('Это не файл резервной копии «Колеса баланса»');
  }
  // Валидация полностью «чистая» (только чтение аргумента), поэтому при любой
  // ошибке БД гарантированно не меняется — транзакция ещё не начиналась.
  const components = validateComponents(data.components);
  const versions = validateVersions(data.versions);
  const entries = validateEntries(data.entries, components, versions);

  await db.transaction(
    'rw',
    db.components,
    db.versions,
    db.entries,
    db.draft,
    async () => {
      await Promise.all([
        db.components.clear(),
        db.versions.clear(),
        db.entries.clear(),
      ]);
      await db.components.bulkAdd(components);
      await db.versions.bulkAdd(versions);
      await db.entries.bulkAdd(entries);
      await db.draft.clear();
    },
  );
  return { versions: versions.length, components: components.length };
}
