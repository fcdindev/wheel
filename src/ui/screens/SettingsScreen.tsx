import { useEffect, useRef, useState } from 'react';
import type { Component } from '../../data/types';
import { COMPONENT_NAME_MAX_LENGTH } from '../../data/types';
import { exportBackup, importBackup, renameComponents, useComponents } from '../../data/api';
import { ConfirmDialog } from '../ConfirmDialog';
import { Loading } from '../Loading';
import { IconDownload, IconUpload } from '../icons';

interface Status {
  kind: 'success' | 'error';
  text: string;
}

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
}

export function SettingsScreen() {
  const components = useComponents();

  return (
    <>
      <h1>Настройки</h1>
      {components === undefined ? <Loading /> : <SettingsBody components={components} />}
    </>
  );
}

function SettingsBody({ components }: { components: Component[] }) {
  const [names, setNames] = useState<Record<string, string>>({});
  const [namesSig, setNamesSig] = useState<string | null>(null);
  const [namesStatus, setNamesStatus] = useState<Status | null>(null);
  const [savingNames, setSavingNames] = useState(false);

  const [dataStatus, setDataStatus] = useState<Status | null>(null);
  const [pendingImport, setPendingImport] = useState<unknown>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [installEvent, setInstallEvent] = useState<InstallPromptEvent | null>(null);

  // Локальные значения полей следят за набором сфер: при смене id
  // (например, после импорта резервной копии с другого устройства)
  // поля и статусы переинициализируются с новыми именами.
  useEffect(() => {
    const nextSig = components.map((component) => component.id).join('|');
    if (namesSig === nextSig) return;
    setNamesSig(nextSig);
    setNames(Object.fromEntries(components.map((component) => [component.id, component.name])));
    setNamesStatus(null);
  }, [components, namesSig]);

  useEffect(() => {
    const handler = (event: Event) => {
      event.preventDefault();
      setInstallEvent(event as InstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  const namesDirty = components.some(
    (component) => (names[component.id] ?? '') !== component.name,
  );

  async function handleRename() {
    setSavingNames(true);
    setNamesStatus(null);
    try {
      await renameComponents(
        components.map((component) => ({ id: component.id, name: names[component.id] ?? '' })),
      );
      setNames((prev) =>
        Object.fromEntries(
          Object.entries(prev).map(([id, value]) => [id, value.trim()]),
        ),
      );
      setNamesStatus({ kind: 'success', text: 'Названия сохранены' });
    } catch (error) {
      setNamesStatus({
        kind: 'error',
        text: error instanceof Error ? error.message : 'Не удалось сохранить названия',
      });
    } finally {
      setSavingNames(false);
    }
  }

  async function handleExport() {
    setDataStatus(null);
    try {
      const backup = await exportBackup();
      const json = JSON.stringify(backup, null, 2);
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      const now = new Date();
      const pad = (value: number) => String(value).padStart(2, '0');
      const fileName = `balance-wheel-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.json`;
      link.href = url;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setDataStatus({ kind: 'success', text: 'Резервная копия скачана' });
    } catch (error) {
      setDataStatus({
        kind: 'error',
        text: error instanceof Error ? error.message : 'Не удалось создать резервную копию',
      });
    }
  }

  async function handleFileChosen(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = ''; // сброс, чтобы можно было выбрать тот же файл повторно
    if (!file) return;
    setDataStatus(null);
    let parsed: unknown;
    try {
      const text = await file.text();
      parsed = JSON.parse(text);
    } catch {
      setDataStatus({ kind: 'error', text: 'Не удалось прочитать файл: это не корректный JSON' });
      return;
    }
    setPendingImport(parsed);
  }

  async function handleImport() {
    setDataStatus(null);
    try {
      const result = await importBackup(pendingImport);
      setPendingImport(null);
      setDataStatus({ kind: 'success', text: `Загружено версий: ${result.versions}` });
    } catch (error) {
      setPendingImport(null);
      setDataStatus({
        kind: 'error',
        text: error instanceof Error ? error.message : 'Не удалось импортировать данные',
      });
    }
  }

  return (
    <>
      <section className="settings-section">
        <h2>Сферы колеса</h2>
        {components.map((component) => (
          <div className="name-field" key={component.id}>
            <label className="field-label" htmlFor={`name-${component.id}`}>
              Сфера {component.order + 1}
            </label>
            <input
              id={`name-${component.id}`}
              className="input"
              type="text"
              value={names[component.id] ?? ''}
              maxLength={COMPONENT_NAME_MAX_LENGTH}
              onChange={(event) =>
                setNames((prev) => ({ ...prev, [component.id]: event.target.value }))
              }
            />
          </div>
        ))}
        <button
          type="button"
          className="btn btn-primary"
          disabled={!namesDirty || savingNames}
          onClick={() => void handleRename()}
        >
          {savingNames ? 'Сохраняем…' : 'Сохранить названия'}
        </button>
        {namesStatus && (
          <p className={namesStatus.kind === 'success' ? 'success-text' : 'error-text'}>
            {namesStatus.text}
          </p>
        )}
        <p className="hint-text">
          Новые названия появятся в следующих версиях. В истории сохранятся названия на момент
          создания версии.
        </p>
      </section>

      <section className="settings-section">
        <h2>Данные</h2>
        <p className="data-note">
          Все записи хранятся только в этом браузере, на этом устройстве. Приложение не отправляет
          данные в интернет. При очистке данных браузера или смене устройства история пропадёт —
          сохраняйте резервную копию.
        </p>
        <div className="action-row">
          <button
            type="button"
            className="btn btn-outline btn-block"
            onClick={() => void handleExport()}
          >
            <IconDownload size={20} />
            Скачать резервную копию
          </button>
          <button
            type="button"
            className="btn btn-outline btn-block"
            onClick={() => fileInputRef.current?.click()}
          >
            <IconUpload size={20} />
            Загрузить из файла
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            className="visually-hidden"
            aria-hidden="true"
            tabIndex={-1}
            onChange={(event) => void handleFileChosen(event)}
          />
        </div>
        {dataStatus && (
          <p className={dataStatus.kind === 'success' ? 'success-text' : 'error-text'}>
            {dataStatus.text}
          </p>
        )}
      </section>

      <section className="settings-section">
        <h2>О приложении</h2>
        <p className="about-line">Колесо баланса</p>
        <p className="about-version">Версия 1.0.0</p>
        <p className="data-note">
          Личное колесо баланса: 8 сфер жизни, оценки 1–10, заметки и история версий.
        </p>
        <p className="hint-text">
          Установите приложение на телефон: в меню браузера выберите «Установить приложение» или
          «На экран “Домой”». После установки оно открывается как обычное приложение и работает без
          интернета.
        </p>
        {installEvent && (
          <div className="action-row">
            <button
              type="button"
              className="btn btn-soft btn-block"
              onClick={() => {
                void installEvent.prompt();
                setInstallEvent(null);
              }}
            >
              Установить приложение
            </button>
          </div>
        )}
      </section>

      <ConfirmDialog
        open={pendingImport !== null}
        title="Заменить все данные?"
        description="Импорт заменит все текущие сферы, версии и черновик данными из файла. Продолжить?"
        confirmLabel="Заменить"
        danger
        onConfirm={() => void handleImport()}
        onCancel={() => setPendingImport(null)}
      />
    </>
  );
}
