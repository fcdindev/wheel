import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ensureSeed } from './data/api';
import App from './App';
import './styles.css';

// Best-effort: просим браузер не вытеснять локальную базу (ошибки игнорируем).
try {
  void navigator.storage?.persist?.()?.catch(() => undefined);
} catch {
  /* navigator.storage может отсутствовать — не критично */
}

// theme-color под тему: в тёмной теме статус-бар/рамка PWA тоже тёмные.
try {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
  if (meta) {
    const applyThemeColor = () => {
      meta.setAttribute('content', darkQuery.matches ? '#0F1513' : '#F3F1EC');
    };
    applyThemeColor();
    darkQuery.addEventListener('change', applyThemeColor);
  }
} catch {
  /* декоративная настройка — не критично */
}

ensureSeed()
  .catch((error) => console.error('Не удалось инициализировать базу данных', error))
  .finally(() => {
    createRoot(document.getElementById('root')!).render(
      <StrictMode>
        <App />
      </StrictMode>,
    );
  });
