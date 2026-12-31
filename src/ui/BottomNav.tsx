import { IconHistory, IconSettings, IconWheel } from './icons';

export type TabName = 'wheel' | 'history' | 'settings';

const TABS: Array<{ name: TabName; href: string; label: string; icon: typeof IconWheel }> = [
  { name: 'wheel', href: '#/wheel', label: 'Колесо', icon: IconWheel },
  { name: 'history', href: '#/history', label: 'История', icon: IconHistory },
  { name: 'settings', href: '#/settings', label: 'Настройки', icon: IconSettings },
];

export function BottomNav({ active }: { active: TabName }) {
  return (
    <nav className="bottom-nav" aria-label="Основная навигация">
      <div className="bottom-nav-inner">
        {TABS.map(({ name, href, label, icon: Icon }) => (
          <a
            key={name}
            href={href}
            className={`nav-item${active === name ? ' active' : ''}`}
            aria-current={active === name ? 'page' : undefined}
          >
            <Icon />
            <span>{label}</span>
          </a>
        ))}
      </div>
    </nav>
  );
}
