/**
 * Контракт данных приложения «Колесо баланса».
 * Этот файл — общий язык между слоем данных (src/data/*) и интерфейсом (src/ui/*, src/App.tsx).
 * Не менять без согласования с обоими агентами.
 */

export const COMPONENT_COUNT = 8;
export const SCORE_MIN = 1;
export const SCORE_MAX = 10;
export const NOTE_MAX_LENGTH = 140;
export const COMPONENT_NAME_MAX_LENGTH = 40;
export const DB_NAME = 'balance-wheel';

/** Сфера жизни. Ровно 8 штук, order = 0..7. */
export interface Component {
  id: string;
  name: string;
  order: number;
  createdAt: number;
}

/** Сохранённый снимок колеса. Неизменяем после создания. */
export interface WheelVersion {
  id: string;
  /** Порядковый номер версии, начиная с 1 (1, 2, 3, …). */
  number: number;
  /** Момент сохранения, epoch ms. */
  createdAt: number;
  /** Необязательная заметка к версии (может быть пустой строкой). */
  note: string;
}

/** Оценка и комментарий одной сферы в рамках версии (снимок имени сферы на момент сохранения). */
export interface Entry {
  versionId: string;
  componentId: string;
  /** Имя сферы на момент сохранения версии. */
  componentName: string;
  /** Целое число 1..10. */
  score: number;
  /** Текст пояснения, может быть пустой строкой. */
  comment: string;
}

export interface DraftItem {
  /** Целое 1..10 или null, если ещё не оценено. */
  score: number | null;
  comment: string;
}

/** Единственный черновик новой версии (id всегда 'current'). */
export interface Draft {
  id: 'current';
  /** id версии, с которой был начат черновик (последняя или выбранная из истории); null для первого. */
  baseVersionId: string | null;
  /** Ключ — componentId. Для всех 8 текущих сфер ключи обязаны присутствовать. */
  items: Record<string, DraftItem>;
  /** Заметка будущей версии. */
  note: string;
  updatedAt: number;
}

/** Версия, готовая к показу: с средним баллом и предыдущей версией для сравнения. */
export interface VersionView {
  version: WheelVersion;
  /** Ровно по одной записи на каждую сферу, в порядке Component.order. */
  entries: Entry[];
  /** Среднее арифметическое оценок (1..10), без округления. */
  average: number;
  /**
   * Ближайшая предыдущая версия (с наибольшим number среди версий с number < текущей).
   * null, если текущая версия — самая первая.
   */
  previous: {
    version: WheelVersion;
    entries: Entry[];
    average: number;
  } | null;
}

/** Краткая сводка версии для списка истории. */
export interface VersionSummary {
  version: WheelVersion;
  /** Среднее арифметическое оценок версии (1..10), без округления. */
  average: number;
  /** average − average предыдущей версии; null, если предыдущей версии нет. */
  deltaAverage: number | null;
}

/** Формат файла резервной копии (экспорт/импорт). */
export interface BackupFile {
  schemaVersion: 1;
  app: 'balance-wheel';
  /** ISO-строка времени экспорта. */
  exportedAt: string;
  components: Component[];
  versions: WheelVersion[];
  entries: Entry[];
}
