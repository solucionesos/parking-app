let activeBaseUrl = '';

export function setOdooBaseUrl(url: string): void {
  activeBaseUrl = url.trim().replace(/\/+$/, '');
}

export function getOdooBaseUrl(): string {
  return activeBaseUrl;
}

export interface OdooRpcError extends Error {
  odooErrorName?: string;
  isSessionExpired?: boolean;
}

export async function odooRpc<T = unknown>(
  path: string,
  params: Record<string, unknown> = {},
  overrideBaseUrl?: string
): Promise<T> {
  const targetUrl = (overrideBaseUrl || activeBaseUrl).trim().replace(/\/+$/, '');
  if (!targetUrl) {
    throw new Error('No se ha configurado la URL del servidor Odoo.');
  }

  const response = await fetch('/api/odoo/rpc', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
    },
    credentials: 'include',
    body: JSON.stringify({
      targetUrl,
      path,
      params,
    }),
  });

  const payload = await response.json().catch(() => ({
    error: { message: `Respuesta inesperada del proxy (HTTP ${response.status}).` },
  }));

  if (payload?.error) {
    const errName: string = payload.error.data?.name || '';
    const rawMsg: string =
      payload.error.data?.message || payload.error.message || 'Error en la comunicación con Odoo';
    const err: OdooRpcError = new Error(rawMsg);
    err.odooErrorName = errName;
    err.isSessionExpired =
      errName.includes('SessionExpiredException') ||
      rawMsg.toLowerCase().includes('session expired');
    throw err;
  }

  return payload.result as T;
}

export function odooKw<T = unknown>(
  model: string,
  method: string,
  args: unknown[] = [],
  kwargs: Record<string, unknown> = {}
): Promise<T> {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const finalKwargs = { ...kwargs };
  if (tz) {
    const existingCtx =
      typeof finalKwargs.context === 'object' && finalKwargs.context !== null
        ? (finalKwargs.context as Record<string, unknown>)
        : {};
    finalKwargs.context = { tz, ...existingCtx };
  }
  return odooRpc<T>('/web/dataset/call_kw', {
    model,
    method,
    args,
    kwargs: finalKwargs,
  });
}
