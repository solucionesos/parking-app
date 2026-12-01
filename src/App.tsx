import { useCallback, useEffect, useState } from 'react';
import type { ConnectionSettings, ScreenName, ThemeMode, UserSession } from './types/parking';
import {
  getFontScale,
  getSession,
  getSettings,
  getTheme,
  setFontScale as persistFontScale,
  setSession as persistSession,
  setSettings as persistSettings,
  setTheme as persistTheme,
} from './utils/storage';
import { setOdooBaseUrl } from './services/odooClient';
import { destroyOdooSession, verifyParkingModuleInstalled } from './services/parkingApi';
import { SettingsScreen } from './components/SettingsScreen';
import { LoginScreen } from './components/LoginScreen';
import { ChatScreen } from './components/ChatScreen';
import { AccessibilityControls } from './components/AccessibilityControls';

export function App() {
  const [settings, setSettingsState] = useState<Partial<ConnectionSettings>>(() => getSettings());
  const [session, setSessionState] = useState<UserSession | null>(() => getSession());
  const [screen, setScreen] = useState<ScreenName>(() => {
    const s = getSettings();
    const ses = getSession();
    if (s.url && s.db) {
      setOdooBaseUrl(s.url);
      return ses ? 'chat' : 'login';
    }
    return 'settings';
  });
  const [loginError, setLoginError] = useState('');
  const [validatingSession, setValidatingSession] = useState<boolean>(() => {
    const s = getSettings();
    const ses = getSession();
    return Boolean(s.url && s.db && ses);
  });

  // Accessibility & Theme
  const [fontScale, setFontScaleState] = useState<number>(() => getFontScale());
  const [theme, setThemeState] = useState<ThemeMode>(() => getTheme());
  const [accessPanelOpen, setAccessPanelOpen] = useState(false);

  useEffect(() => {
    document.documentElement.style.setProperty('--font-scale', String(fontScale));
    if (theme === 'day') {
      document.documentElement.classList.add('day-mode');
    } else {
      document.documentElement.classList.remove('day-mode');
    }
  }, [fontScale, theme]);

  // On initial boot with a cached session, verify Odoo session & parking_management module are still valid
  useEffect(() => {
    if (!validatingSession) return;
    let cancelled = false;

    const validate = async () => {
      if (settings.url) {
        setOdooBaseUrl(settings.url);
      }
      try {
        const installed = await verifyParkingModuleInstalled();
        if (cancelled) return;
        if (!installed) {
          await destroyOdooSession();
          persistSession(null);
          setSessionState(null);
          setLoginError(
            `El módulo "parking_management" no está instalado en la base de datos "${settings.db || ''}".`
          );
          setScreen('login');
        }
      } catch {
        if (cancelled) return;
        persistSession(null);
        setSessionState(null);
        setScreen('login');
      } finally {
        if (!cancelled) {
          setValidatingSession(false);
        }
      }
    };

    void validate();
    return () => {
      cancelled = true;
    };
  }, [settings.db, settings.url, validatingSession]);

  const handleSaveSettings = useCallback((nextSettings: ConnectionSettings) => {
    persistSettings(nextSettings);
    setSettingsState(nextSettings);
    setOdooBaseUrl(nextSettings.url);
    setLoginError('');
    setAccessPanelOpen(false);
    setScreen('login');
  }, []);

  const handleLoginSuccess = useCallback(
    (nextSession: UserSession, username: string) => {
      persistSession(nextSession);
      setSessionState(nextSession);
      if (settings.url && settings.db) {
        const updated: ConnectionSettings = {
          url: settings.url,
          db: settings.db,
          user: username,
        };
        persistSettings(updated);
        setSettingsState(updated);
      }
      setLoginError('');
      setAccessPanelOpen(false);
      setScreen('chat');
    },
    [settings.db, settings.url]
  );

  const handleLogout = useCallback(async () => {
    await destroyOdooSession();
    persistSession(null);
    setSessionState(null);
    setLoginError('');
    setAccessPanelOpen(false);
    setScreen('login');
  }, []);

  const handleSessionExpired = useCallback((message: string) => {
    persistSession(null);
    setSessionState(null);
    setLoginError(message);
    setAccessPanelOpen(false);
    setScreen('login');
  }, []);

  const handleToggleTheme = useCallback(() => {
    setThemeState((prev) => {
      const next: ThemeMode = prev === 'night' ? 'day' : 'night';
      persistTheme(next);
      return next;
    });
  }, []);

  const handleChangeFontScale = useCallback((delta: number) => {
    setFontScaleState((prev) => {
      const next = Math.max(1.0, Number((prev + delta).toFixed(2)));
      persistFontScale(next);
      return next;
    });
  }, []);

  return (
    <>
      {screen === 'settings' && (
        <SettingsScreen initialSettings={settings} onSave={handleSaveSettings} />
      )}

      {screen === 'login' && settings.url && settings.db && (
        <LoginScreen
          settings={{
            url: settings.url,
            db: settings.db,
            user: settings.user,
          }}
          externalError={loginError}
          onSuccess={handleLoginSuccess}
          onOpenSettings={() => {
            setAccessPanelOpen(false);
            setScreen('settings');
          }}
        />
      )}

      {screen === 'chat' && session && !validatingSession && (
        <ChatScreen
          session={session}
          onToggleAccessPanel={() => setAccessPanelOpen((prev) => !prev)}
          onLogout={() => void handleLogout()}
          onSessionExpired={handleSessionExpired}
        />
      )}

      {screen === 'chat' && validatingSession && (
        <div className="screen auth-wrap">
          <div className="auth-card" style={{ textAlign: 'center' }}>
            <div className="auth-logo" style={{ marginBottom: 0 }}>
              <div className="ico">🅿</div>
              <h1>Verificando sesión...</h1>
              <p>Comprobando módulo de parqueadero en Odoo</p>
            </div>
          </div>
        </div>
      )}

      <AccessibilityControls
        showFloatingButton={screen !== 'chat'}
        panelOpen={accessPanelOpen}
        theme={theme}
        onTogglePanel={() => setAccessPanelOpen((prev) => !prev)}
        onToggleTheme={handleToggleTheme}
        onChangeFontScale={handleChangeFontScale}
      />
    </>
  );
}
