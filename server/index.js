import express from 'express';
import cookieParser from 'cookie-parser';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DIST_DIR = path.resolve(__dirname, '..', 'dist');

const PORT = Number(process.env.PORT || 3001);
const SESSION_COOKIE_NAME = 'prk_odoo_sid';
const RPC_TIMEOUT_MS = Number(process.env.ODOO_RPC_TIMEOUT_MS || 25000);
const REWRITE_LOCALHOST_TO = (process.env.REWRITE_LOCALHOST_TO || '').trim();

const ALLOWED_ODOO_PATHS = new Set([
  '/web/database/list',
  '/web/session/authenticate',
  '/web/session/destroy',
  '/web/session/get_session_info',
  '/web/dataset/call_kw',
]);

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '2mb' }));
app.use(cookieParser());

function normalizeTargetUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    throw new Error('La URL de Odoo es obligatoria.');
  }
  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('La URL de Odoo no tiene un formato válido.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('La URL de Odoo debe iniciar con http:// o https://');
  }
  if (
    REWRITE_LOCALHOST_TO &&
    (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
  ) {
    parsed.hostname = REWRITE_LOCALHOST_TO;
  }
  return parsed.origin + parsed.pathname.replace(/\/+$/, '');
}

function extractOdooSessionId(response) {
  const cookies =
    typeof response.headers.getSetCookie === 'function'
      ? response.headers.getSetCookie()
      : [response.headers.get('set-cookie')].filter(Boolean);

  for (const cookieHeader of cookies) {
    const match = String(cookieHeader).match(/(?:^|,\s*)session_id=([^;]+)/i);
    if (match && match[1]) {
      return match[1].trim();
    }
  }
  return null;
}

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'parking-app-proxy' });
});

app.post('/api/odoo/rpc', async (req, res) => {
  const { targetUrl, path: rpcPath, params } = req.body || {};

  let baseUrl;
  try {
    baseUrl = normalizeTargetUrl(targetUrl);
  } catch (err) {
    return res.status(400).json({
      error: { message: err.message },
    });
  }

  if (typeof rpcPath !== 'string' || !ALLOWED_ODOO_PATHS.has(rpcPath)) {
    return res.status(400).json({
      error: { message: `Endpoint Odoo no permitido: ${String(rpcPath)}` },
    });
  }

  const endpoint = `${baseUrl}${rpcPath}`;
  const headers = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
  };

  const incomingSid = req.cookies?.[SESSION_COOKIE_NAME];
  if (incomingSid && rpcPath !== '/web/session/authenticate') {
    headers.Cookie = `session_id=${incomingSid}`;
  }

  try {
    const odooRes = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        jsonrpc: '2.0',
        method: 'call',
        id: Date.now(),
        params: params || {},
      }),
      signal: AbortSignal.timeout(RPC_TIMEOUT_MS),
    });

    const newSid = extractOdooSessionId(odooRes);
    const isSecure = req.secure || req.headers['x-forwarded-proto'] === 'https';

    if (rpcPath === '/web/session/destroy') {
      res.clearCookie(SESSION_COOKIE_NAME, {
        httpOnly: true,
        sameSite: 'lax',
        secure: isSecure,
        path: '/',
      });
    } else if (newSid) {
      res.cookie(SESSION_COOKIE_NAME, newSid, {
        httpOnly: true,
        sameSite: 'lax',
        secure: isSecure,
        path: '/',
        maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
      });
    }

    const contentType = odooRes.headers.get('content-type') || '';
    const rawText = await odooRes.text();

    if (!contentType.includes('application/json')) {
      return res.status(odooRes.ok ? 502 : odooRes.status).json({
        error: {
          message: `El servidor Odoo no respondió JSON válido (HTTP ${odooRes.status}). Verifica la URL.`,
        },
      });
    }

    let json;
    try {
      json = JSON.parse(rawText);
    } catch {
      return res.status(502).json({
        error: { message: 'Respuesta JSON corrupta desde el servidor Odoo.' },
      });
    }

    return res.status(odooRes.status).json(json);
  } catch (err) {
    const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
    const message = isTimeout
      ? 'Tiempo de espera agotado al conectar con Odoo.'
      : `No se pudo conectar con Odoo (${err?.cause?.code || err?.message || 'error de red'}).`;

    return res.status(502).json({
      error: { message },
    });
  }
});

// Serve built frontend in production
if (fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR));
  app.get('*', (_req, res) => {
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
}

app.listen(PORT, '0.0.0.0', () => {
  console.log(`[ParkingAPP] Servidor proxy escuchando en http://0.0.0.0:${PORT}`);
});
