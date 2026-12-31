import { BottomNav } from './ui/BottomNav';
import type { TabName } from './ui/BottomNav';
import { EditScreen } from './ui/screens/EditScreen';
import { HistoryScreen } from './ui/screens/HistoryScreen';
import { SettingsScreen } from './ui/screens/SettingsScreen';
import { VersionScreen } from './ui/screens/VersionScreen';
import { WheelScreen } from './ui/screens/WheelScreen';
import { useHashRoute } from './ui/useHashRoute';

export default function App() {
  const route = useHashRoute();

  const activeTab: TabName | null =
    route.name === 'wheel' || route.name === 'history' || route.name === 'settings'
      ? route.name
      : null;

  return (
    <div className="app">
      <main className={`app-main${activeTab === null ? ' sub' : ''}`}>
        {route.name === 'wheel' && <WheelScreen />}
        {route.name === 'edit' && <EditScreen />}
        {route.name === 'history' && <HistoryScreen />}
        {route.name === 'version' && <VersionScreen versionId={route.id} />}
        {route.name === 'settings' && <SettingsScreen />}
      </main>
      {activeTab && <BottomNav active={activeTab} />}
    </div>
  );
}
