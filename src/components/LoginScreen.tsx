import { useState, type FormEvent } from 'react';
import type { ConnectionSettings, UserSession } from '../types/parking';
import { authenticateAndVerifyModule } from '../services/parkingApi';

interface LoginScreenProps {
  settings: ConnectionSettings;
  externalError?: string;
  onSuccess: (session: UserSession, username: string) => void;
  onOpenSettings: () => void;
}

export function LoginScreen({
  settings,
  externalError,
  onSuccess,
  onOpenSettings,
}: LoginScreenProps) {
  const [user, setUser] = useState(settings.user || '');
  const [pass, setPass] = useState('');
  const [error, setError] = useState(externalError || '');
  const [loading, setLoading] = useState(false);

  let hostLabel = settings.url;
  try {
    hostLabel = `${new URL(settings.url).hostname} · ${settings.db}`;
  } catch {
    hostLabel = `${settings.url} · ${settings.db}`;
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleanUser = user.trim();
    if (!cleanUser || !pass) {
      setError('Completa usuario y contraseña');
      return;
    }

    setError('');
    setLoading(true);
    try {
      const session = await authenticateAndVerifyModule(
        settings.url,
        settings.db,
        cleanUser,
        pass
      );
      setPass('');
      onSuccess(session, cleanUser);
    } catch (err) {
      setError((err as Error)?.message || 'Error al iniciar sesión');
      setLoading(false);
    }
  };

  return (
    <div className="screen auth-wrap">
      <form className="auth-card" onSubmit={handleSubmit}>
        <div className="auth-logo">
          <div className="ico">🅿</div>
          <h1>Iniciar Sesión</h1>
          <p>{hostLabel}</p>
        </div>

        {error && <div className="alert-err">{error}</div>}

        <div className="form-group">
          <label htmlFor="l-user">Usuario</label>
          <input
            id="l-user"
            type="text"
            value={user}
            onChange={(e) => setUser(e.target.value)}
            placeholder="admin"
            autoComplete="username"
            disabled={loading}
          />
        </div>

        <div className="form-group">
          <label htmlFor="l-pass">Contraseña</label>
          <input
            id="l-pass"
            type="password"
            value={pass}
            onChange={(e) => setPass(e.target.value)}
            placeholder="••••••••"
            autoComplete="current-password"
            disabled={loading}
          />
        </div>

        <button type="submit" className="btn-main" disabled={loading}>
          {loading ? (
            <>
              <span className="spinner" />
              Verificando...
            </>
          ) : (
            'Entrar'
          )}
        </button>

        <button type="button" className="btn-ghost" onClick={onOpenSettings} disabled={loading}>
          ⚙ Cambiar configuración
        </button>
      </form>
    </div>
  );
}
