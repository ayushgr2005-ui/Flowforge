import React, { useState } from 'react';
import LandingPage from './components/LandingPage';
import ControlPlane from './components/ControlPlane';

export default function App() {
  const [view, setView] = useState('landing'); // 'landing' | 'console'
  const [consoleTab, setConsoleTab] = useState('overview');
  const [backendHealthy, setBackendHealthy] = useState(false);

  const launchConsole = (tab = 'overview') => {
    setConsoleTab(tab);
    setView('console');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  if (view === 'console') {
    return (
      <ControlPlane
        initialTab={consoleTab}
        onBackHome={() => setView('landing')}
        onBackendStatus={setBackendHealthy}
      />
    );
  }

  return <LandingPage onLaunch={launchConsole} backendHealthy={backendHealthy} />;
}
