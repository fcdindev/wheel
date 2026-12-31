import { useEffect, useState } from 'react';

export type Route =
  | { name: 'wheel' }
  | { name: 'edit' }
  | { name: 'history' }
  | { name: 'version'; id: string }
  | { name: 'settings' };

/** Разбирает location.hash в маршрут. Пустой hash и '#/' → колесо. */
function parseHash(hash: string): Route {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  const parts = raw.split('/').filter((part) => part.length > 0);
  switch (parts[0]) {
    case 'wheel':
      return { name: 'wheel' };
    case 'edit':
      return { name: 'edit' };
    case 'history':
      return { name: 'history' };
    case 'settings':
      return { name: 'settings' };
    case 'version': {
      const id = parts[1] ? decodeURIComponent(parts[1]) : '';
      return id ? { name: 'version', id } : { name: 'history' };
    }
    default:
      return { name: 'wheel' };
  }
}

export function useHashRoute(): Route {
  const [route, setRoute] = useState<Route>(() => parseHash(window.location.hash));

  useEffect(() => {
    const onHashChange = () => setRoute(parseHash(window.location.hash));
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  return route;
}

/** Программный переход (меняет hash, работает кнопка «Назад»). */
export function navigate(to: string): void {
  window.location.hash = to;
}
