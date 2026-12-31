import type { VersionView } from '../data/types';
import { RadarChart } from './RadarChart';
import { deltaClass, formatAverage, formatSigned } from './format';

/**
 * Общий блок «график + средний балл + список 8 сфер» для экранов
 * «Колесо» (последняя версия) и «Просмотр версии».
 */
export function VersionDetails({ view }: { view: VersionView }) {
  const previous = view.previous;
  const previousScoreByComponent = new Map(
    previous?.entries.map((entry) => [entry.componentId, entry.score]),
  );
  const averageDelta = previous ? view.average - previous.average : null;

  return (
    <section>
      <div className="card chart-card">
        <RadarChart
          items={view.entries.map((entry) => ({
            name: entry.componentName,
            score: entry.score,
          }))}
          previous={previous ? previous.entries.map((entry) => ({ score: entry.score })) : null}
        />
        {previous && (
          <div className="legend" aria-hidden>
            <span className="legend-item">
              <span className="legend-swatch" />Эта версия
            </span>
            <span className="legend-item">
              <span className="legend-swatch previous" />
              Версия {previous.version.number}
            </span>
          </div>
        )}
      </div>

      <div className="card average-card">
        <div>
          <div className="average-label">Средний балл</div>
          <div className="average-value">{formatAverage(view.average)}</div>
        </div>
        {averageDelta !== null && previous && (
          <div className={`average-delta delta ${deltaClass(averageDelta)}`}>
            {formatSigned(averageDelta)} к версии {previous.version.number}
          </div>
        )}
      </div>

      <ul className="sphere-list">
        {view.entries.map((entry) => {
          const previousScore = previousScoreByComponent.get(entry.componentId);
          const delta = previousScore === undefined ? null : entry.score - previousScore;
          return (
            <li className="card sphere-item" key={entry.componentId}>
              <div className="sphere-head">
                <span className="sphere-name">{entry.componentName}</span>
                <span className="sphere-meta">
                  {delta !== null && (
                    <span className={`delta ${deltaClass(delta)}`}>{formatSigned(delta, 0)}</span>
                  )}
                  <span className="score-badge">{entry.score}</span>
                </span>
              </div>
              {entry.comment.trim().length > 0 ? (
                <p className="sphere-comment">{entry.comment}</p>
              ) : (
                <p className="sphere-comment placeholder">Без комментария</p>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
