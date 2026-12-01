export type ScreenName = 'settings' | 'login' | 'chat';

export type ThemeMode = 'night' | 'day';

export type VehicleTypeKey = 'moto' | 'carro' | 'camion' | 'bus' | 'bicicleta';

export type Many2OneValue = [number, string] | number | false | null | undefined;

export interface ConnectionSettings {
  url: string;
  db: string;
  user?: string;
}

export interface UserSession {
  uid: number;
  name: string;
  companyId: number | null;
  db: string;
}

export interface CompanyConfig {
  id?: number;
  name: string;
  street?: string | false;
  phone?: string | false;
  mobile?: string | false;
  parking_product_moto_id?: Many2OneValue;
  parking_product_carro_id?: Many2OneValue;
  parking_product_camion_id?: Many2OneValue;
  parking_product_bus_id?: Many2OneValue;
  parking_product_bicicleta_id?: Many2OneValue;
  parking_helmet_charge_type?: 'no' | 'flat' | 'hourly';
  parking_billing_method?: 'exact' | 'half_hour' | 'round_up';
  parking_default_customer_id?: Many2OneValue;
}

export interface VehicleTypeOption {
  val: VehicleTypeKey;
  label: string;
}

export interface PaymentJournal {
  id: number;
  name: string;
  type: 'cash' | 'bank' | string;
}

export interface ParkingTicket {
  id: number;
  name: string;
  plate: string;
  vehicle_type: VehicleTypeKey;
  entry_time: string;
  exit_time?: string | false;
  duration?: number;
  helmet_number?: string | false;
  helmet_charge_type?: 'no' | 'flat' | 'hourly';
  invoice_id?: Many2OneValue;
}

export interface InvoiceInfo {
  id?: number;
  name: string;
  amount_total: number;
  partner_id?: [number, string] | false;
}

export interface SalesReportJournalRow {
  name: string;
  type: string;
  count: number;
  total: number;
}

export interface SalesReportVehicleRow {
  vehicle_type: string;
  label: string;
  count: number;
  total: number;
}

export interface SalesReportData {
  report_type: 'daily' | 'monthly';
  period_start: string;
  period_end: string;
  period_start_day: number;
  total_tickets: number;
  total_amount: number;
  by_journal: SalesReportJournalRow[];
  by_vehicle: SalesReportVehicleRow[];
}

export interface TicketPrintData {
  ticketId?: number;
  ticketName?: string;
  companyName: string;
  companyAddress: string;
  companyPhone: string;
  companyMobile: string;
  plate: string;
  vtype: VehicleTypeKey | string;
  vtypeLabel: string;
  entryTime: string;
  price: number;
  helmets: number;
}

export interface ParkingAppContextData {
  company: CompanyConfig;
  vtypes: VehicleTypeOption[];
  prices: Record<number, number>;
  journals: PaymentJournal[];
}

export interface ChatOption {
  label: string;
  val: unknown;
  fn: (val: unknown) => void | Promise<void>;
}

export interface CardRow {
  l: string;
  v: string;
}

export type ChatMessageItem =
  | { id: string; kind: 'bot'; html: string; variant?: '' | 'ok' }
  | { id: string; kind: 'user'; text: string }
  | { id: string; kind: 'card'; title?: string; rows: CardRow[] }
  | { id: string; kind: 'active-list'; tickets: ParkingTicket[]; disabled?: boolean };
