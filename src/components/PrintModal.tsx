import { useEffect, useRef, useState } from 'react';
import type { TicketPrintData } from '../types/parking';
import { printTicketBluetooth } from '../services/blePrinter';

interface PrintModalProps {
  data: TicketPrintData;
  onClose: () => void;
}

export function PrintModal({ data, onClose }: PrintModalProps) {
  const [status, setStatus] = useState('Conectando a la impresora...');
  const [statusType, setStatusType] = useState<'normal' | 'success' | 'danger'>('normal');
  const [canRetry, setCanRetry] = useState(false);
  const closeTimerRef = useRef<number | null>(null);

  const runPrint = async () => {
    setCanRetry(false);
    setStatusType('normal');
    setStatus('Conectando a la impresora...');
    try {
      await printTicketBluetooth(data, (msg) => setStatus(msg));
      setStatusType('success');
      setStatus('¡Impresión finalizada!');
      closeTimerRef.current = window.setTimeout(() => {
        onClose();
      }, 1500);
    } catch (err) {
      setStatusType('danger');
      setStatus('Error: ' + ((err as Error)?.message || 'Error al imprimir'));
      setCanRetry(true);
    }
  };

  useEffect(() => {
    void runPrint();
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  return (
    <div className="print-modal-overlay">
      <div className="print-modal">
        <h3 className="print-modal-title">Imprimir Ticket</h3>
        <div
          className={`print-modal-status ${
            statusType === 'success' ? 'success' : statusType === 'danger' ? 'danger' : ''
          }`}
        >
          {status}
        </div>
        {canRetry && (
          <button type="button" className="print-modal-btn primary" onClick={runPrint}>
            <span>🖨️</span> Reintentar
          </button>
        )}
        <button type="button" className="print-modal-btn secondary" onClick={onClose}>
          <span style={{ fontSize: '18px' }}>❌</span> Cerrar
        </button>
      </div>
    </div>
  );
}
