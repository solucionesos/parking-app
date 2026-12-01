import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';

interface QrScannerModalProps {
  onScan: (rawValue: string) => void;
  onClose: () => void;
}

interface NativeBarcodeDetector {
  detect(source: ImageBitmapSource): Promise<Array<{ rawValue?: string }>>;
}

declare global {
  interface Window {
    BarcodeDetector?: new (options?: { formats?: string[] }) => NativeBarcodeDetector;
  }
}

export function QrScannerModal({ onScan, onClose }: QrScannerModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [status, setStatus] = useState('Iniciando cámara...');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    let stream: MediaStream | null = null;
    let rafId = 0;
    let lastDecodeTs = 0;

    const stopCamera = () => {
      active = false;
      if (rafId) {
        window.cancelAnimationFrame(rafId);
      }
      if (stream) {
        stream.getTracks().forEach((track) => track.stop());
        stream = null;
      }
    };

    const startCamera = async () => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setError(
          'Tu navegador no permite acceso a la cámara. Asegúrate de abrir la app por HTTPS o localhost.'
        );
        return;
      }

      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });

        if (!active) {
          stopCamera();
          return;
        }

        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();
        setStatus('Apunta la cámara al código QR del ticket');

        let nativeDetector: NativeBarcodeDetector | null = null;
        if (typeof window.BarcodeDetector === 'function') {
          try {
            nativeDetector = new window.BarcodeDetector({ formats: ['qr_code'] });
          } catch {
            nativeDetector = null;
          }
        }

        const scanFrame = async (ts: number) => {
          if (!active) return;

          // Throttle decoding to ~10 fps for smooth UI and low battery use
          if (ts - lastDecodeTs >= 100 && video.readyState === video.HAVE_ENOUGH_DATA) {
            lastDecodeTs = ts;
            let detected: string | null = null;

            if (nativeDetector) {
              try {
                const barcodes = await nativeDetector.detect(video);
                if (barcodes.length > 0 && barcodes[0].rawValue) {
                  detected = barcodes[0].rawValue;
                }
              } catch {
                // Fallback to jsQR below
                nativeDetector = null;
              }
            }

            if (!detected) {
              const canvas = canvasRef.current;
              if (canvas && video.videoWidth > 0 && video.videoHeight > 0) {
                canvas.width = video.videoWidth;
                canvas.height = video.videoHeight;
                const ctx = canvas.getContext('2d', { willReadFrequently: true });
                if (ctx) {
                  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
                  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
                  const code = jsQR(imageData.data, imageData.width, imageData.height, {
                    inversionAttempts: 'dontInvert',
                  });
                  if (code?.data) {
                    detected = code.data;
                  }
                }
              }
            }

            if (detected && active) {
              stopCamera();
              onScan(detected);
              return;
            }
          }

          if (active) {
            rafId = window.requestAnimationFrame((nextTs) => {
              void scanFrame(nextTs);
            });
          }
        };

        rafId = window.requestAnimationFrame((ts) => {
          void scanFrame(ts);
        });
      } catch (err) {
        if (!active) return;
        const msg = (err as Error)?.message || '';
        if (msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('denied')) {
          setError('Permiso de cámara denegado. Habilita el acceso a la cámara en tu navegador.');
        } else {
          setError(`No se pudo abrir la cámara: ${msg || 'verifica que haya una cámara disponible.'}`);
        }
      }
    };

    void startCamera();
    return stopCamera;
  }, [onScan]);

  return (
    <div className="print-modal-overlay">
      <div className="qr-modal">
        <h3 className="print-modal-title">📷 Leer QR de Salida</h3>

        {error ? (
          <div className="alert-err" style={{ marginBottom: 0 }}>
            {error}
          </div>
        ) : (
          <div className="qr-video-wrap">
            <video ref={videoRef} className="qr-video" playsInline muted />
            <div className="qr-reticle">
              <div className="qr-scan-line" />
            </div>
            <canvas ref={canvasRef} style={{ display: 'none' }} />
          </div>
        )}

        {!error && <div className="print-modal-status">{status}</div>}

        <button type="button" className="print-modal-btn secondary" onClick={onClose}>
          <span style={{ fontSize: '18px' }}>❌</span> Cancelar
        </button>
      </div>
    </div>
  );
}
