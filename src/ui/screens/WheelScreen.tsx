import { useState } from 'react';
import {
  discardDraft,
  getDraftOrCreate,
  useDraft,
  useLatestVersionView,
} from '../../data/api';
import type { VersionView } from '../../data/types';
import { ConfirmDialog } from '../ConfirmDialog';
import { Loading } from '../Loading';
import { VersionDetails } from '../VersionDetails';
import { EmptyWheelArt } from '../icons';
import { formatDateTime } from '../format';
import { navigate } from '../useHashRoute';

export function WheelScreen() {
  const draft = useDraft();
  const latest = useLatestVersionView();
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [discardError, setDiscardError] = useState<string | null>(null);
  const [startError, setStartError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  if (draft === undefined || latest === undefined) {
    return <Loading />;
  }

  async function startNewVersion() {
    setStarting(true);
    setStartError(null);
    try {
      await getDraftOrCreate();
      navigate('#/edit');
    } catch (error) {
      setStartError(error instanceof Error ? error.message : 'Не удалось открыть редактор');
    } finally {
      setStarting(false);
    }
  }

  async function handleDiscard() {
    setDiscardError(null);
    try {
      await discardDraft();
      setConfirmDiscard(false);
    } catch (error) {
      setDiscardError(error instanceof Error ? error.message : 'Не удалось удалить черновик');
    }
  }

  return (
    <>
      <h1>Колесо баланса</h1>

      {draft !== null && (
        <div className="banner">
          <div>
            <div className="banner-title">Есть черновик новой версии</div>
            <p className="banner-text">
              Черновик сохраняется автоматически — продолжите в любой момент.
            </p>
          </div>
          <div className="banner-actions">
            <a className="btn btn-primary" href="#/edit">
              Продолжить
            </a>
            <button
              type="button"
              className="btn btn-danger-outline"
              onClick={() => {
                setDiscardError(null);
                setConfirmDiscard(true);
              }}
            >
              Удалить
            </button>
          </div>
          {discardError && <p className="error-text">{discardError}</p>}
        </div>
      )}

      {latest === null ? (
        <div className="empty-state">
          <EmptyWheelArt />
          <h2>Колесо ещё не заполнено</h2>
          <p>
            Оцените 8 сфер жизни по шкале от 1 до 10 и добавьте короткие пояснения. Версии
            сохранятся в истории, и вы сможете сравнивать их между собой.
          </p>
          {draft === null && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void startNewVersion()}
              disabled={starting}
            >
              Заполнить колесо
            </button>
          )}
          {startError && <p className="error-text">{startError}</p>}
        </div>
      ) : (
        <LatestVersionBlock view={latest} canStartNew={draft === null} onStart={() => void startNewVersion()} starting={starting} startError={startError} />
      )}

      <ConfirmDialog
        open={confirmDiscard}
        title="Удалить черновик?"
        description="Несохранённые оценки и пояснения будут потеряны. Сохранённые версии не пострадают."
        confirmLabel="Удалить"
        danger
        onConfirm={() => void handleDiscard()}
        onCancel={() => setConfirmDiscard(false)}
      />
    </>
  );
}

function LatestVersionBlock({
  view,
  canStartNew,
  onStart,
  starting,
  startError,
}: {
  view: VersionView;
  canStartNew: boolean;
  onStart: () => void;
  starting: boolean;
  startError: string | null;
}) {
  return (
    <>
      <div className="version-head">
        <h2 className="version-heading">Версия {view.version.number}</h2>
        <span className="version-date">{formatDateTime(view.version.createdAt)}</span>
      </div>
      {view.version.note.trim().length > 0 && <p className="version-note">{view.version.note}</p>}

      <VersionDetails view={view} />

      {canStartNew && (
        <div className="action-row">
          <button type="button" className="btn btn-primary btn-block" onClick={onStart} disabled={starting}>
            Новая версия
          </button>
          {startError && <p className="error-text">{startError}</p>}
        </div>
      )}
    </>
  );
}
