import type { TicketPrintData } from '../types/parking';
import { formatShortDT, sleep } from '../utils/formatters';

const BLE_OPTIONAL_SERVICES = [
  '000018f0-0000-1000-8000-00805f9b34fb', // Standard BLE Printer
  '49535343-fe7d-4ae5-8fa9-9fafd205e455', // ISSC BLE
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2', // Serial BLE / Goojprt
  '0000fee7-0000-1000-8000-00805f9b34fb', // Tencent / Custom BLE Printer
];

let bleDevice: BluetoothDevice | null = null;
let bleCharacteristic: BluetoothRemoteGATTCharacteristic | null = null;

function sanitizeEscPosText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(
      /[\uE000-\uF8FF]|\uD83C[\uDC00-\uDFFF]|\uD83D[\uDC00-\uDFFF]|[\u2011-\u26FF]|\uD83E[\uDD10-\uDDFF]/g,
      ''
    );
}

export async function connectBluetoothPrinter(): Promise<BluetoothRemoteGATTCharacteristic> {
  if (!navigator || !navigator.bluetooth) {
    throw new Error(
      'El navegador no soporta Bluetooth Web o requiere una conexión segura (HTTPS).'
    );
  }

  if (bleCharacteristic && bleDevice?.gatt?.connected) {
    return bleCharacteristic;
  }

  bleCharacteristic = null;

  bleDevice = await navigator.bluetooth.requestDevice({
    acceptAllDevices: true,
    optionalServices: BLE_OPTIONAL_SERVICES,
  });

  if (!bleDevice.gatt) {
    throw new Error('El dispositivo Bluetooth seleccionado no soporta GATT.');
  }

  const server = await bleDevice.gatt.connect();
  const services = await server.getPrimaryServices();

  for (const service of services) {
    const characteristics = await service.getCharacteristics();
    for (const char of characteristics) {
      if (char.properties.write || char.properties.writeWithoutResponse) {
        bleCharacteristic = char;
        return bleCharacteristic;
      }
    }
  }

  throw new Error('No se encontró característica de escritura en el dispositivo Bluetooth.');
}

export async function sendBytesInChunks(
  characteristic: BluetoothRemoteGATTCharacteristic,
  uint8Array: Uint8Array
): Promise<void> {
  const CHUNK_SIZE = 20;
  for (let i = 0; i < uint8Array.length; i += CHUNK_SIZE) {
    const chunk = uint8Array.slice(i, i + CHUNK_SIZE);
    await characteristic.writeValue(chunk);
    await sleep(30);
  }
}

export function buildTicketQrPayload(data: Pick<TicketPrintData, 'ticketId' | 'plate'>): string {
  const cleanPlate = sanitizeEscPosText(data.plate || '').trim().toUpperCase();
  if (data.ticketId && Number.isFinite(data.ticketId)) {
    return `PRK|${data.ticketId}|${cleanPlate}`;
  }
  return `PRK||${cleanPlate}`;
}

export function parseTicketQrPayload(raw: string): { ticketId: number | null; plate: string } {
  const trimmed = raw.trim();
  if (trimmed.toUpperCase().startsWith('PRK|')) {
    const parts = trimmed.split('|');
    const parsedId = parts[1] ? Number(parts[1]) : NaN;
    const plate = (parts[2] || '').trim().toUpperCase();
    return {
      ticketId: Number.isInteger(parsedId) && parsedId > 0 ? parsedId : null,
      plate,
    };
  }
  return {
    ticketId: null,
    plate: trimmed.toUpperCase(),
  };
}

function appendEscPosQrCode(bytes: number[], payload: string, encoder: TextEncoder): void {
  const qrBytes = encoder.encode(payload);
  const storeLen = qrBytes.length + 3;
  const pL = storeLen & 0xff;
  const pH = (storeLen >> 8) & 0xff;

  // Center alignment
  bytes.push(0x1b, 0x61, 0x01);
  // Function 165: Select QR Model 2
  bytes.push(0x1d, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00);
  // Function 167: Set module size (6 dots — crisp on 57mm thermal printers)
  bytes.push(0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x43, 0x06);
  // Function 169: Set Error Correction Level M (49 / 0x31)
  bytes.push(0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x45, 0x31);
  // Function 180: Store data in symbol storage area
  bytes.push(0x1d, 0x28, 0x6b, pL, pH, 0x31, 0x50, 0x30);
  bytes.push(...qrBytes);
  // Function 181: Print QR symbol
  bytes.push(0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30);
}

export function getEscPosBytes(data: TicketPrintData): Uint8Array {
  const encoder = new TextEncoder();
  const timeStr = formatShortDT(data.entryTime);
  // Format price defensively in ASCII to avoid UTF-8 NBSP ($Ã 0) issues on thermal printers
  const formattedPrice = `$ ${Math.round(data.price || 0).toLocaleString('de-DE')} / Hora`;

  const bytes: number[] = [];

  // Initialize printer
  bytes.push(0x1b, 0x40);

  // Center, 3x width & 3x height (0x22), bold company name
  bytes.push(0x1b, 0x61, 0x01);
  bytes.push(0x1d, 0x21, 0x22);
  bytes.push(0x1b, 0x45, 0x01);
  const cleanCompanyName = sanitizeEscPosText(data.companyName || 'PARQUEADERO').toUpperCase();
  bytes.push(...encoder.encode(cleanCompanyName + '\n'));

  // Normal size, normal weight + extra blank line after company name
  bytes.push(0x1d, 0x21, 0x00);
  bytes.push(0x1b, 0x45, 0x00);
  bytes.push(0x0a);

  if (data.companyAddress) {
    const cleanAddress = sanitizeEscPosText(data.companyAddress);
    bytes.push(...encoder.encode(cleanAddress + '\n'));
  }

  let contactInfo = '';
  if (data.companyPhone && data.companyMobile) {
    contactInfo = `Cel: ${data.companyPhone} - ${data.companyMobile}`;
  } else if (data.companyPhone) {
    contactInfo = `Cel: ${data.companyPhone}`;
  } else if (data.companyMobile) {
    contactInfo = `Cel: ${data.companyMobile}`;
  }
  if (contactInfo) {
    bytes.push(...encoder.encode(sanitizeEscPosText(contactInfo) + '\n'));
  }

  // Divider (32 cols)
  bytes.push(...encoder.encode('--------------------------------\n'));

  // Plate centered in 3x width & 3x height (0x22), bold
  bytes.push(0x1b, 0x61, 0x01);
  bytes.push(0x1d, 0x21, 0x22);
  bytes.push(0x1b, 0x45, 0x01);
  bytes.push(...encoder.encode(sanitizeEscPosText(data.plate) + '\n'));

  // Switch to normal size & left alignment + extra blank line after plate
  bytes.push(0x1b, 0x61, 0x00);
  bytes.push(0x1d, 0x21, 0x00);
  bytes.push(0x1b, 0x45, 0x00);
  bytes.push(0x0a);

  // Line 2: Cascos on left ONLY if moto, Date/Time right-aligned in 32 cols
  const line2Left = data.vtype === 'moto' ? `Cascos: ${data.helmets || 0}` : '';
  const padding2 = Math.max(0, 32 - line2Left.length);
  const line2Right = timeStr.padStart(padding2, ' ');
  bytes.push(...encoder.encode(line2Left + line2Right + '\n'));

  // Divider
  bytes.push(...encoder.encode('--------------------------------\n'));

  // Price at bottom (centered)
  bytes.push(0x1b, 0x61, 0x01);
  bytes.push(...encoder.encode('VALOR HORA SERVICIO:\n'));
  bytes.push(0x1b, 0x45, 0x01);
  bytes.push(0x1d, 0x21, 0x01); // double height
  bytes.push(...encoder.encode(formattedPrice + '\n'));

  // Reset style + spacing before QR code
  bytes.push(0x1d, 0x21, 0x00);
  bytes.push(0x1b, 0x45, 0x00);
  bytes.push(0x0a);

  // QR code for fast camera exit scan
  const qrPayload = buildTicketQrPayload(data);
  appendEscPosQrCode(bytes, qrPayload, encoder);
  bytes.push(0x0a);
  bytes.push(...encoder.encode('Escanear para salida\n'));

  // 3 line feeds + cut command
  bytes.push(0x0a, 0x0a, 0x0a);
  bytes.push(0x1d, 0x56, 0x42, 0x00);

  return new Uint8Array(bytes);
}

export async function printTicketBluetooth(
  data: TicketPrintData,
  onStatus?: (message: string) => void
): Promise<void> {
  onStatus?.('Conectando a la impresora...');
  const char = await connectBluetoothPrinter();
  onStatus?.('Imprimiendo...');
  const bytes = getEscPosBytes(data);
  await sendBytesInChunks(char, bytes);
}
