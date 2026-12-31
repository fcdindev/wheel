import { useVersionSummaries } from '../../data/api';
import { Loading } from '../Loading';
import { EmptyWheelArt, IconChevronRight } from '../icons';
import { deltaClass, formatAverage, formatDateTime, formatSigned } from '../format';

export function HistoryScreen() {
  const summaries = useVersionSummaries();

  if (summaries === undefined) {
    return <Loading />;
  }

  if (summaries.length === 0) {
    return (
      <>
        <h1>История</h1>
        <div className="empty-state">
          <EmptyWheelArt />
          <h2>Версий пока нет</h2>
          <p>Сохраните первую версию колеса — и она появится здесь.</p>
          <a className="btn btn-soft" href="#/wheel">
            К колесу
          </a>
        </div>
      </>
    );
  }

  return (
    <>
      <h1>История</h1>
      <ul className="sphere-list">
        {summaries.map(({ version, average, deltaAverage }) => (
          <li key={version.id}>
            <a className="card version-card" href={`#/version/${version.id}`}>
              <div className="version-card-head">
                <span className="version-card-title">Версия {version.number}</span>
                <span className="sphere-meta">
                  {deltaAverage !== null && (
                    <span className={`delta ${deltaClass(deltaAverage)}`}>
                      {formatSigned(deltaAverage)}
                    </span>
                  )}
                  <IconChevronRight size={18} className="muted" />
                </span>
              </div>
              {version.note.trim().length > 0 && (
                <div className="version-card-note">{version.note}</div>
              )}
              <div className="version-card-meta">
                <span>{formatDateTime(version.createdAt)}</span>
                <span className="version-card-avg">
                  Средний: <b>{formatAverage(average)}</b>
                </span>
              </div>
            </a>
          </li>
        ))}
      </ul>
    </>
  );
}
