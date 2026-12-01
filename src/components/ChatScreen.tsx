import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { UserSession } from '../types/parking';
import { useParkingChat } from '../hooks/useParkingChat';
import { calcDur, fmtDT, fmtDur } from '../utils/formatters';
import { PrintModal } from './PrintModal';
import { QrScannerModal } from './QrScannerModal';

interface ChatScreenProps {
  session: UserSession;
  onToggleAccessPanel: () => void;
  onLogout: () => void;
  onSessionExpired: (message: string) => void;
}

export function ChatScreen({
  session,
  onToggleAccessPanel,
  onLogout,
  onSessionExpired,
}: ChatScreenProps) {
  const {
    messages,
    typing,
    options,
    inputPrompt,
    printData,
    qrScannerOpen,
    vtLabel,
    restartChat,
    handleOptionClick,
    handleSendInput,
    selectActiveTicket,
    handleClosePrintModal,
    handleQrScanned,
    handleCloseQrScanner,
  } = useParkingChat(session, onSessionExpired);

  const [inputValue, setInputValue] = useState('');
  const msgsContainerRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (msgsContainerRef.current) {
        msgsContainerRef.current.scrollTop = msgsContainerRef.current.scrollHeight;
      }
    }, 60);
    return () => window.clearTimeout(timer);
  }, [messages, typing, options]);

  useEffect(() => {
    if (inputPrompt.visible) {
      setInputValue('');
      const timer = window.setTimeout(() => {
        textareaRef.current?.focus();
      }, 250);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [inputPrompt.visible, inputPrompt.placeholder]);

  const submitInput = () => {
    const trimmed = inputValue.trim();
    if (!trimmed) return;
    setInputValue('');
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
    handleSendInput(trimmed);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submitInput();
    }
  };

  const handleLogoutClick = () => {
    if (window.confirm('¿Cerrar sesión?')) {
      onLogout();
    }
  };

  return (
    <div className="screen">
      <div className="chat-header">
        <div className="hdr-avatar">🅿</div>
        <div className="hdr-info">
          <h2>Asistente Parqueadero</h2>
          <p>● En línea · {session.db}</p>
        </div>
        <div className="hdr-btns">
          <button
            type="button"
            className="ico-btn"
            onClick={onToggleAccessPanel}
            title="Accesibilidad"
          >
            Aa
          </button>
          <button
            type="button"
            className="ico-btn"
            onClick={restartChat}
            title="Nueva conversación"
          >
            ↺
          </button>
          <button
            type="button"
            className="ico-btn"
            onClick={handleLogoutClick}
            title="Cerrar sesión"
          >
            ⏻
          </button>
        </div>
      </div>

      <div className="chat-msgs" ref={msgsContainerRef}>
        {messages.map((item) => {
          if (item.kind === 'bot') {
            return (
              <div key={item.id} className="msg-row bot">
                <div className="msg-av bot">🤖</div>
                <div
                  className={`bubble bot ${item.variant || ''}`}
                  dangerouslySetInnerHTML={{ __html: item.html }}
                />
              </div>
            );
          }

          if (item.kind === 'user') {
            return (
              <div key={item.id} className="msg-row usr">
                <div className="bubble usr">{item.text}</div>
                <div className="msg-av usr">👤</div>
              </div>
            );
          }

          if (item.kind === 'card') {
            return (
              <div key={item.id}>
                <div className="info-card">
                  {item.title && <div className="card-title">{item.title}</div>}
                  {item.rows.map((row, idx) => (
                    <div key={idx} className="card-row">
                      <span className="card-lbl">{row.l}</span>
                      <span
                        className="card-val"
                        dangerouslySetInnerHTML={{ __html: row.v }}
                      />
                    </div>
                  ))}
                </div>
              </div>
            );
          }

          if (item.kind === 'active-list') {
            return (
              <div
                key={item.id}
                className={`active-list-container ${item.disabled ? 'disabled' : ''}`}
              >
                {item.tickets.map((t) => {
                  const helmets = t.helmet_number ? t.helmet_number : '0';
                  const dur = calcDur(t.entry_time);
                  return (
                    <div
                      key={t.id}
                      className="active-vehicle-card"
                      onClick={() => {
                        if (!item.disabled) {
                          void selectActiveTicket(t, item.id);
                        }
                      }}
                    >
                      <div className="av-row-header">
                        <span className="av-plate">{t.plate}</span>
                        <span className="av-vtype">{vtLabel(t.vehicle_type)}</span>
                      </div>
                      <div className="av-row-detail" style={{ marginTop: '4px' }}>
                        <span>
                          🕐 Entrada: <strong>{fmtDT(t.entry_time)}</strong>
                        </span>
                        <span>
                          ⏱️ Disp: <strong>{fmtDur(dur)}</strong>
                        </span>
                      </div>
                      <div className="av-row-detail" style={{ marginTop: '2px' }}>
                        <span>
                          🧢 Cascos: <strong>{helmets}</strong>
                        </span>
                        <span className="av-action-btn">Registrar Salida →</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          }

          return null;
        })}

        {typing && (
          <div className="typing-row">
            <div className="msg-av bot">🤖</div>
            <div className="typing-bbl">
              <div className="dot" />
              <div className="dot" />
              <div className="dot" />
            </div>
          </div>
        )}

        {options.length > 0 && (
          <div className="opts-row">
            {options.map((opt, idx) => (
              <button
                key={`${opt.label}_${idx}`}
                type="button"
                className="opt"
                onClick={() => handleOptionClick(opt)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {inputPrompt.visible && (
        <div className="chat-input-area">
          <div className="input-wrap">
            <textarea
              ref={textareaRef}
              className="chat-input"
              placeholder={inputPrompt.placeholder}
              inputMode={inputPrompt.inputMode}
              rows={1}
              value={inputValue}
              onChange={(e) => {
                setInputValue(e.target.value);
                e.target.style.height = 'auto';
                e.target.style.height = Math.min(e.target.scrollHeight, 100) + 'px';
              }}
              onKeyDown={handleKeyDown}
            />
            <button type="button" className="send-btn" onClick={submitInput}>
              ➤
            </button>
          </div>
        </div>
      )}

      {printData && <PrintModal data={printData} onClose={handleClosePrintModal} />}
      {qrScannerOpen && (
        <QrScannerModal
          onScan={(val) => void handleQrScanned(val)}
          onClose={handleCloseQrScanner}
        />
      )}
    </div>
  );
}
