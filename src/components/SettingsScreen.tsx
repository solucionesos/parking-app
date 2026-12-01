import { useState, type FormEvent } from 'react';
import type { ConnectionSettings } from '../types/parking';
import { listDatabases } from '../services/parkingApi';

interface SettingsScreenProps {
  initialSettings: Partial<ConnectionSettings>;
  onSave: (settings: ConnectionSettings) => void;
}

export function SettingsScreen({ initialSettings, onSave }: SettingsScreenProps) {
  const [url, setUrl] = useState(initialSettings.url || '');
  const [db, setDb] = useState(initialSettings.db || '');
  const [user, setUser] = useState(initialSettings.user || '');
  const [error, setError] = useState('');
  const [detecting, setDetecting] = useState(false);
  const [detectedDbs, setDetectedDbs] = useState<string[]>([]);

  const handleAutoDetect = async () => {
    const cleanUrl = url.trim().replace(/\/+$/, '');
    if (!cleanUrl) {
      setError('Ingresa primero la URL de Odoo');
      return;
    }
    setError('');
    setDetecting(true);
    setDetectedDbs([]);
    try {
      const list = await listDatabases(cleanUrl);
      if (!list.length) {
        setError('No se detectaron bases de datos públicas. Ingrésala manualmente.');
      } else if (list.length === 1) {
        setDb(list[0]);
      } else {
        setDetectedDbs(list);
      }
    } catch (err) {
      setError('No se pudo detectar: ' + ((err as Error)?.message || 'Error de conexión'));
    } finally {
      setDetecting(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleanUrl = url.trim().replace(/\/+$/, '');
    const cleanDb = db.trim();
    const cleanUser = user.trim();

    if (!cleanUrl) {
      setError('Ingresa la URL de Odoo');
      return;
    }
    if (!cleanDb) {
      setError('Ingresa el nombre de la base de datos');
      return;
    }
    try {
      new URL(cleanUrl);
    } catch {
      setError('La URL de Odoo no es válida (ej. https://odoo.miempresa.com)');
      return;
    }

    setError('');
    onSave({
      url: cleanUrl,
      db: cleanDb,
      user: cleanUser,
    });
  };

  return (
    <div className="screen auth-wrap">
      <form className="auth-card" onSubmit={handleSubmit}>
        <div className="auth-logo">
          <div className="ico">🅿</div>
          <h1>Parqueadero</h1>
          <p>Configuración de conexión</p>
        </div>

        {error && <div className="alert-err">{error}</div>}

        <div className="form-group">
          <label htmlFor="s-url">URL de Odoo</label>
          <input
            id="s-url"
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://odoo.miempresa.com"
            autoComplete="off"
          />
        </div>

        <div className="form-group">
          <label htmlFor="s-db">Base de Datos</label>
          <div className="input-row">
            <input
              id="s-db"
              type="text"
              value={db}
              onChange={(e) => setDb(e.target.value)}
              placeholder="nombre_base_datos"
              autoComplete="off"
            />
            <button
              type="button"
              className="btn-auto"
              onClick={handleAutoDetect}
              disabled={detecting}
            >
              {detecting ? '...' : 'Auto'}
            </button>
          </div>
          {detectedDbs.length > 0 && (
            <div className="db-picker">
              {detectedDbs.map((dbName) => (
                <button
                  key={dbName}
                  type="button"
                  className={`db-chip ${db === dbName ? 'selected' : ''}`}
                  onClick={() => setDb(dbName)}
                >
                  {dbName}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="form-group">
          <label htmlFor="s-user">Usuario (opcional)</label>
          <input
            id="s-user"
            type="text"
            value={user}
            onChange={(e) => setUser(e.target.value)}
            placeholder="admin"
            autoComplete="username"
          />
        </div>

        <button type="submit" className="btn-main">
          Guardar y Continuar →
        </button>
        <p className="ver">v2.0 · Parking Manager App</p>
      </form>
    </div>
  );
}
