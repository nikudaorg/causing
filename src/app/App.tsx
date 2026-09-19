import { Navigate, Route, Routes } from 'react-router';
import { useToken } from '@/auth';
import { SignIn } from '@/screens/SignIn';
import { Shell } from './Shell';
import { LogScreen } from '@/screens/Log';
import { HistoryScreen } from '@/screens/History';
import { FindingsScreen } from '@/screens/Findings';
import { AskScreen } from '@/screens/Ask';
import { LabScreen } from '@/screens/Lab';
import { FactorsScreen } from '@/screens/Factors';
import { SettingsScreen } from '@/screens/Settings';
import { DataProvider } from './data';

export const App = () => {
  const token = useToken();
  if (token === null) return <SignIn />;
  return (
    <DataProvider>
      <Routes>
        <Route element={<Shell />}>
          <Route index element={<LogScreen />} />
          <Route path="history" element={<HistoryScreen />} />
          <Route path="findings" element={<FindingsScreen />} />
          <Route path="ask" element={<AskScreen />} />
          <Route path="ask/:factorId" element={<AskScreen />} />
          <Route path="lab" element={<LabScreen />} />
          <Route path="factors" element={<FactorsScreen />} />
          <Route path="settings" element={<SettingsScreen />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </DataProvider>
  );
};
