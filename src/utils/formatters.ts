import type { Many2OneValue } from '../types/parking';

export function escHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function getM2oId(val: Many2OneValue): number | null {
  if (Array.isArray(val) && typeof val[0] === 'number') {
    return val[0];
  }
  if (typeof val === 'number') {
    return val;
  }
  return null;
}

export function fmtDT(dateStr?: string | false | null): string {
  if (!dateStr) return '—';
  const d = new Date(dateStr.replace(' ', 'T') + 'Z');
  if (Number.isNaN(d.getTime())) return String(dateStr);
  return d.toLocaleString('es-CO', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

export function fmtDur(hours?: number | null): string {
  if (!hours || hours <= 0) return '0 min';
  const hh = Math.floor(hours);
  const mm = Math.round((hours - hh) * 60);
  if (hh > 0) {
    return mm > 0 ? `${hh}h ${mm}min` : `${hh}h`;
  }
  return `${mm}min`;
}

export function fmtMoney(amount?: number | null): string {
  return new Intl.NumberFormat('es-CO', {
    style: 'currency',
    currency: 'COP',
    maximumFractionDigits: 0,
  }).format(amount || 0);
}

export function fmtDateIso(isoDate?: string | null): string {
  if (!isoDate) return '—';
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function calcDur(entryStr?: string | null): number {
  if (!entryStr) return 0;
  const e = new Date(entryStr.replace(' ', 'T') + 'Z');
  if (Number.isNaN(e.getTime())) return 0;
  return Math.max(0, (Date.now() - e.getTime()) / 3600000);
}

export function formatShortDT(dtStr?: string | null): string {
  if (!dtStr) return '';
  try {
    const d = new Date(dtStr.replace(' ', 'T') + 'Z');
    if (Number.isNaN(d.getTime())) return dtStr;
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const year = d.getFullYear();
    const hr = String(d.getHours()).padStart(2, '0');
    const min = String(d.getMinutes()).padStart(2, '0');
    return `${day}/${month}/${year} ${hr}:${min}`;
  } catch {
    return dtStr;
  }
}
