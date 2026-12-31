import { useEffect, useRef, useState } from 'react';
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

export function EditScreen() {
  const components = useComponents();
  const [items, setItems] = useState<Record<string, DraftItem>>({});
  const [note, setNote] = useState('');
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Очередь автосохранений: клик «Сохранить версию» дождётся её завершения.
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const initializedRef = useRef(false);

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

  function enqueueItemSave(componentId: string, patch: Partial<DraftItem>) {
    saveQueueRef.current = saveQueueRef.current
      .then(() => saveDraftItem(componentId, patch))
      .catch((error: unknown) => {
        setSaveError(
          error instanceof Error
            ? `Не удалось сохранить черновик: ${error.message}`
            : 'Не удалось сохранить черновик',
        );
      });
  }

  function setScore(componentId: string, score: number) {
    setSubmitError(null);
    setItems((prev) => ({
      ...prev,
      [componentId]: { ...EMPTY_ITEM, ...prev[componentId], score },
    }));
    enqueueItemSave(componentId, { score });
  }

  function setComment(componentId: string, comment: string) {
    setSubmitError(null);
    setItems((prev) => ({
      ...prev,
      [componentId]: { ...EMPTY_ITEM, ...prev[componentId], comment },
    }));
    enqueueItemSave(componentId, { comment });
  }

  function setNoteValue(value: string) {
    setSubmitError(null);
    setNote(value);
    saveQueueRef.current = saveQueueRef.current
      .then(() => saveDraftNote(value))
      .catch((error: unknown) => {
        setSaveError(
          error instanceof Error
            ? `Не удалось сохранить черновик: ${error.message}`
            : 'Не удалось сохранить черновик',
        );
      });
  }

  async function handleSaveVersion() {
    setSaving(true);
    setSubmitError(null);
    try {
      await saveQueueRef.current;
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
  }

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
      <p className="screen-subtitle">Черновик сохраняется автоматически</p>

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
          onChange={(event) => setNoteValue(event.target.value)}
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
          onScore={(score) => setScore(component.id, score)}
          onComment={(comment) => setComment(component.id, comment)}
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

function SphereCard({
  component,
  item,
  onScore,
  onComment,
}: {
  component: Component;
  item: DraftItem;
  onScore: (score: number) => void;
  onComment: (comment: string) => void;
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
            onClick={() => onScore(score)}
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
          onComment(event.target.value);
        }}
      />
    </div>
  );
}
