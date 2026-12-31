import { useState } from 'react';
import {
  deleteVersion,
  startDraftFromVersion,
  useDraft,
  useVersionView,
} from '../../data/api';
import { ConfirmDialog } from '../ConfirmDialog';
import { Loading } from '../Loading';
import { VersionDetails } from '../VersionDetails';
import { IconBack } from '../icons';
import { formatDateTime } from '../format';
import { navigate } from '../useHashRoute';

export function VersionScreen({ versionId }: { versionId: string }) {
  const view = useVersionView(versionId);
  const draft = useDraft();
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (view === undefined || draft === undefined) {
    return <Loading />;
  }

  if (view === null) {
    return (
      <>
        <a className="back-link" href="#/history">
          <IconBack size={20} />
          История
        </a>
        <div className="not-found">
          <h2>Версия не найдена</h2>
          <p className="muted">Возможно, она была удалена.</p>
          <a className="btn btn-soft" href="#/history">
            В историю
          </a>
        </div>
      </>
    );
  }

  async function handleUseAsBase() {
    setBusy(true);
    setActionError(null);
    try {
      await startDraftFromVersion(versionId);
      navigate('#/edit');
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Не удалось создать черновик');
      setConfirmReplace(false);
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete() {
    setBusy(true);
    setActionError(null);
    try {
      await deleteVersion(versionId);
      navigate('#/history');
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Не удалось удалить версию');
      setConfirmDelete(false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <a className="back-link" href="#/history">
        <IconBack size={20} />
        История
      </a>

      <div className="version-head">
        <h1 className="version-heading" style={{ margin: 0 }}>
          Версия {view.version.number}
        </h1>
        <span className="version-date">{formatDateTime(view.version.createdAt)}</span>
      </div>
      {view.version.note.trim().length > 0 && <p className="version-note">{view.version.note}</p>}

      <VersionDetails view={view} />

      <div className="actions-column">
        <button
          type="button"
          className="btn btn-primary btn-block"
          disabled={busy}
          onClick={() => {
            setActionError(null);
            if (draft !== null) {
              setConfirmReplace(true);
            } else {
              void handleUseAsBase();
            }
          }}
        >
          Взять за основу
        </button>
        <button
          type="button"
          className="btn btn-text btn-block"
          disabled={busy}
          onClick={() => {
            setActionError(null);
            setConfirmDelete(true);
          }}
        >
          Удалить версию
        </button>
        {actionError && <p className="error-text">{actionError}</p>}
      </div>

      <ConfirmDialog
        open={confirmReplace}
        title="Заменить черновик?"
        description="Черновик будет заменён содержимым этой версии. Продолжить?"
        confirmLabel="Заменить"
        onConfirm={() => void handleUseAsBase()}
        onCancel={() => setConfirmReplace(false)}
      />
      <ConfirmDialog
        open={confirmDelete}
        title={`Удалить версию ${view.version.number}?`}
        description="Это действие нельзя отменить."
        confirmLabel="Удалить"
        danger
        onConfirm={() => void handleDelete()}
        onCancel={() => setConfirmDelete(false)}
      />
    </>
  );
}
