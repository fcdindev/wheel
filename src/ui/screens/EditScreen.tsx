import { memo, useCallback, useEffect, useRef, useState } from 'react';
import type { Component, DraftItem } from '../../data/types';
import {
  getDraftOrCreate,
  saveDraftItem,
  saveDraftNote,
  saveNewVersion,
  useComponents,
} from '../../data/api';
import { NOTE_MAX_LENGTH } from '../../data/types';
import { Loading } from '../Loading';
import { IconBack } from '../icons';
import { navigate } from '../useHashRoute';

const COMMENT_MAX_LENGTH = 2000;
const EMPTY_ITEM: DraftItem = { score: null, comment: '' };

const SAVE_DEBOUNCE_MS = 350;
const SAVE_MAX_WAIT_MS = 1200;

type SaveState = 'idle' | 'dirty' | 'saving' | 'saved' | 'error';

const SAVE_STATE_TEXT: Record<SaveState, string> = {
  idle: 'Черновик сохраняется автоматически',
  dirty: 'Есть несохранённые изменения…',
  saving: 'Сохраняем черновик…',
  saved: 'Черновик сохранён',
  error: 'Не удалось сохранить черновик',
};

export function EditScreen() {
  const components = useComponents();
  const [items, setItems] = useState<Record<string, DraftItem>>({});
  const [note, setNote] = useState('');
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>('idle');

  const initializedRef = useRef(false);

  // Отложенные правки (коалесценция): последняя правка по каждой сфере + последняя заметка.
  const pendingItemsRef = useRef<Map<string, Partial<DraftItem>>>(new Map());
  const pendingNoteRef = useRef<string | null>(null);

  // Цепочка flush-ов: flush-ы не выполняются параллельно.
  const flushChainRef = useRef<Promise<void>>(Promise.resolve());
  const debounceTimerRef = useRef<number | null>(null);
  const maxWaitTimerRef = useRef<number | null>(null);
  const burstStartRef = useRef<number | null>(null);

  function clearSaveTimers() {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    if (maxWaitTimerRef.current !== null) {
      window.clearTimeout(maxWaitTimerRef.current);
      maxWaitTimerRef.current = null;
    }
  }

  const doFlush = useCallback(async () => {
    // Снимок отложенного: новые правки во время записи уйдут в следующий батч.
    const itemPatches = new Map(pendingItemsRef.current);
    const notePatch = pendingNoteRef.current;
    pendingItemsRef.current = new Map();
    pendingNoteRef.current = null;
    burstStartRef.current = null;

    if (itemPatches.size === 0 && notePatch === null) {
      return;
    }

    setSaveState('saving');
    try {
      for (const [componentId, patch] of itemPatches) {
        await saveDraftItem(componentId, patch);
      }
      if (notePatch !== null) {
        await saveDraftNote(notePatch);
      }
      setSaveState('saved');
      setSaveError(null);
    } catch (error) {
      // Вернуть несохранённое: повторная попытка при следующем изменении или «Сохранить версию».
      // Более свежие правки, сделанные во время записи, важнее и не перезаписываются.
      for (const [componentId, patch] of itemPatches) {
        pendingItemsRef.current.set(componentId, {
          ...patch,
          ...pendingItemsRef.current.get(componentId),
        });
      }
      if (notePatch !== null && pendingNoteRef.current === null) {
        pendingNoteRef.current = notePatch;
      }
      setSaveState('error');
      setSaveError(
        error instanceof Error
          ? `Не удалось сохранить черновик: ${error.message}`
          : 'Не удалось сохранить черновик',
      );
      // Пробрасываем ошибку: «Сохранить версию» не должна сохранять устаревший черновик.
      throw error;
    }
  }, []);

  /** Планирует flush; если запись уже идёт — выполнится сразу после неё. */
  const flush = useCallback((): Promise<void> => {
    clearSaveTimers();
    const task = flushChainRef.current
      .catch(() => undefined)
      .then(() => doFlush());
    flushChainRef.current = task.catch(() => undefined);
    return task;
  }, [doFlush]);

  const scheduleSave = useCallback(() => {
    setSaveState((prev) => (prev === 'error' ? prev : 'dirty'));
    const now = Date.now();
    if (burstStartRef.current === null) {
      burstStartRef.current = now;
    }
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = window.setTimeout(() => {
      debounceTimerRef.current = null;
      // Фоновая запись: ошибка уже показана в индикаторе, необработанный reject не нужен.
      void flush().catch(() => undefined);
    }, SAVE_DEBOUNCE_MS);
    if (maxWaitTimerRef.current === null) {
      const elapsed = now - burstStartRef.current;
      maxWaitTimerRef.current = window.setTimeout(() => {
        maxWaitTimerRef.current = null;
        void flush().catch(() => undefined);
      }, Math.max(0, SAVE_MAX_WAIT_MS - elapsed));
    }
  }, [flush]);

  // StrictMode вызывает эффект дважды — повторный вызов getDraftOrCreate безопасен,
  // но локальное состояние инициализируем один раз.
  useEffect(() => {
    if (!components || initializedRef.current) return;
    initializedRef.current = true;
    getDraftOrCreate()
      .then((draft) => {
        setItems({ ...draft.items });
        setNote(draft.note);
        setReady(true);
      })
      .catch((error: unknown) => {
        setLoadError(
          error instanceof Error ? error.message : 'Не удалось загрузить черновик',
        );
        setReady(true);
      });
  }, [components]);

  // Flush при скрытии вкладки/страницы и при уходе с экрана (включая «Назад» и browser back).
  useEffect(() => {
    const flushNow = () => {
      void flush().catch(() => undefined);
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') flushNow();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', flushNow);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', flushNow);
      // Уход с экрана: сбрасываем остаток отложенного (refs доступны в cleanup;
      // в StrictMode dev при пустом pending flush — no-op).
      flushNow();
      clearSaveTimers();
    };
  }, [flush]);

  const handleScore = useCallback(
    (componentId: string, score: number) => {
      setSubmitError(null);
      setItems((prev) => ({
        ...prev,
        [componentId]: { ...EMPTY_ITEM, ...prev[componentId], score },
      }));
      pendingItemsRef.current.set(componentId, {
        ...pendingItemsRef.current.get(componentId),
        score,
      });
      scheduleSave();
    },
    [scheduleSave],
  );

  const handleComment = useCallback(
    (componentId: string, comment: string) => {
      setSubmitError(null);
      setItems((prev) => ({
        ...prev,
        [componentId]: { ...EMPTY_ITEM, ...prev[componentId], comment },
      }));
      pendingItemsRef.current.set(componentId, {
        ...pendingItemsRef.current.get(componentId),
        comment,
      });
      scheduleSave();
    },
    [scheduleSave],
  );

  const handleNote = useCallback(
    (value: string) => {
      setSubmitError(null);
      setNote(value);
      pendingNoteRef.current = value;
      scheduleSave();
    },
    [scheduleSave],
  );

  const handleSaveVersion = useCallback(async () => {
    setSaving(true);
    setSubmitError(null);
    try {
      // Немедленный flush всего отложенного (дождавшись текущего flush-а),
      // затем сохранение версии. flush вернёт несохранённое в pending при ошибке
      // и пробросит её — версия не сохранится.
      await flush();
      // Если пользователь успел что-то дописать во время записи — сохраняем и это.
      if (pendingItemsRef.current.size > 0 || pendingNoteRef.current !== null) {
        await flush();
      }
      await saveNewVersion();
      navigate('#/wheel');
    } catch (error) {
      setSubmitError(
        error instanceof Error ? error.message : 'Не удалось сохранить версию',
      );
      const firstUnscored = components?.find(
        (component) => (items[component.id] ?? EMPTY_ITEM).score === null,
      );
      if (firstUnscored) {
        document
          .getElementById(`sphere-${firstUnscored.id}`)
          ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    } finally {
      setSaving(false);
    }
  }, [components, flush, items]);

  if (!components || !ready) {
    return <Loading />;
  }

  if (loadError) {
    return (
      <>
        <BackLink />
        <p className="error-text">{loadError}</p>
      </>
    );
  }

  const scoredCount = components.filter(
    (component) => (items[component.id] ?? EMPTY_ITEM).score !== null,
  ).length;

  return (
    <>
      <BackLink />
      <h1>Новая версия</h1>
      <p
        className={`screen-subtitle save-status${saveState === 'error' ? ' save-status-error' : ''}`}
        data-state={saveState}
      >
        {SAVE_STATE_TEXT[saveState]}
      </p>

      <div>
        <label className="field-label" htmlFor="draft-note">
          Заголовок версии (необязательно)
        </label>
        <input
          id="draft-note"
          className="input"
          type="text"
          value={note}
          maxLength={NOTE_MAX_LENGTH}
          placeholder="Например, «Январь 2027»"
          onChange={(event) => handleNote(event.target.value)}
        />
        <div className="char-counter">
          {note.length}/{NOTE_MAX_LENGTH}
        </div>
      </div>

      {components.map((component) => (
        <SphereCard
          key={component.id}
          component={component}
          item={items[component.id] ?? EMPTY_ITEM}
          onScore={handleScore}
          onComment={handleComment}
        />
      ))}

      {saveError && <p className="error-inline">{saveError}</p>}

      <div className="sticky-bar">
        <div className="sticky-bar-row">
          <span className="score-counter">Оценено {scoredCount} из 8</span>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void handleSaveVersion()}
            disabled={saving}
          >
            {saving ? 'Сохраняем…' : 'Сохранить версию'}
          </button>
        </div>
        {submitError && <p className="error-text">{submitError}</p>}
      </div>
    </>
  );
}

function BackLink() {
  return (
    <a className="back-link" href="#/wheel">
      <IconBack size={20} />
      Назад
    </a>
  );
}

const SphereCard = memo(function SphereCard({
  component,
  item,
  onScore,
  onComment,
}: {
  component: Component;
  item: DraftItem;
  onScore: (componentId: string, score: number) => void;
  onComment: (componentId: string, comment: string) => void;
}) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Авто-высота textarea по содержимому (в т.ч. при инициализации из черновика).
  function autoResize(element: HTMLTextAreaElement | null) {
    textareaRef.current = element;
    if (!element) return;
    element.style.height = 'auto';
    element.style.height = `${element.scrollHeight}px`;
  }

  return (
    <div className="card sphere-card" id={`sphere-${component.id}`}>
      <h2 className="sphere-card-title">{component.name}</h2>

      {item.score === null && <p className="score-hint">Выберите оценку</p>}
      <div className="score-grid" role="radiogroup" aria-label={`Оценка: ${component.name}`}>
        {Array.from({ length: 10 }, (_, index) => index + 1).map((score) => (
          <button
            key={score}
            type="button"
            role="radio"
            aria-checked={item.score === score}
            className="score-btn"
            onClick={() => onScore(component.id, score)}
          >
            {score}
          </button>
        ))}
      </div>

      <label className="field-label comment-label" htmlFor={`comment-${component.id}`}>
        Пояснение
      </label>
      <textarea
        id={`comment-${component.id}`}
        ref={autoResize}
        className="textarea comment-textarea"
        value={item.comment}
        maxLength={COMMENT_MAX_LENGTH}
        placeholder="Коротко: что радует, что хочется изменить…"
        onChange={(event) => {
          autoResize(event.currentTarget);
          onComment(component.id, event.target.value);
        }}
      />
    </div>
  );
});
