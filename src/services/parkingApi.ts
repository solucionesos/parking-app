import type {
  CompanyConfig,
  InvoiceInfo,
  ParkingAppContextData,
  ParkingTicket,
  PaymentJournal,
  SalesReportData,
  UserSession,
  VehicleTypeKey,
  VehicleTypeOption,
} from '../types/parking';
import { getM2oId } from '../utils/formatters';
import { odooKw, odooRpc, setOdooBaseUrl, type OdooRpcError } from './odooClient';

const PARKING_MODULE_NAME = 'parking_management';

export const FALLBACK_COMPANY: CompanyConfig = {
  name: 'PARQUEADERO',
  parking_billing_method: 'exact',
  parking_helmet_charge_type: 'no',
};

const VEHICLE_TYPE_MAP: Array<[keyof CompanyConfig, VehicleTypeKey, string]> = [
  ['parking_product_moto_id', 'moto', '🏍️ Moto'],
  ['parking_product_carro_id', 'carro', '🚗 Carro'],
  ['parking_product_camion_id', 'camion', '🚛 Camión'],
  ['parking_product_bus_id', 'bus', '🚌 Bus'],
  ['parking_product_bicicleta_id', 'bicicleta', '🚲 Bicicleta'],
];

export function buildVTypes(company: CompanyConfig | null): VehicleTypeOption[] {
  if (!company) return [];
  const configured = VEHICLE_TYPE_MAP.filter(([field]) => {
    const val = company[field];
    return Boolean(val && (Array.isArray(val) || typeof val === 'number'));
  }).map(([, val, label]) => ({ val, label }));

  return configured.length
    ? configured
    : VEHICLE_TYPE_MAP.map(([, val, label]) => ({ val, label }));
}

export function getVehicleTypePrice(
  company: CompanyConfig | null,
  prices: Record<number, number>,
  vtype: VehicleTypeKey | string
): number {
  if (!company) return 0;
  let prodId: number | null = null;
  if (vtype === 'moto') prodId = getM2oId(company.parking_product_moto_id);
  else if (vtype === 'carro') prodId = getM2oId(company.parking_product_carro_id);
  else if (vtype === 'camion') prodId = getM2oId(company.parking_product_camion_id);
  else if (vtype === 'bus') prodId = getM2oId(company.parking_product_bus_id);
  else if (vtype === 'bicicleta') prodId = getM2oId(company.parking_product_bicicleta_id);

  return prodId ? prices[prodId] || 0 : 0;
}

export async function listDatabases(url: string): Promise<string[]> {
  const result = await odooRpc<unknown>('/web/database/list', {}, url);
  return Array.isArray(result) ? result.map(String) : [];
}

export async function destroyOdooSession(): Promise<void> {
  try {
    await odooRpc('/web/session/destroy', {});
  } catch {
    // Ignore errors during session cleanup
  }
}

/**
 * Validates that the `parking_management` module is installed in the target Odoo database.
 * Uses `ir.module.module` first; if the operator lacks read permissions on `ir.module.module`,
 * falls back to probing the `parking.ticket` model and `res.company` parking fields.
 */
export async function verifyParkingModuleInstalled(): Promise<boolean> {
  try {
    const count = await odooKw<number>(
      'ir.module.module',
      'search_count',
      [[['name', '=', PARKING_MODULE_NAME], ['state', '=', 'installed']]]
    );
    return typeof count === 'number' && count > 0;
  } catch (err) {
    const rpcErr = err as OdooRpcError;
    if (rpcErr.isSessionExpired) {
      throw err;
    }
    // Fallback for restricted users without read access to ir.module.module:
    // Check if the parking.ticket model exists and is accessible.
    try {
      await odooKw<number>('parking.ticket', 'search_count', [[]]);
      return true;
    } catch (ticketErr) {
      const msg = String((ticketErr as Error)?.message || '').toLowerCase();
      if (
        msg.includes('does not exist') ||
        msg.includes('keyerror') ||
        msg.includes('unknown model') ||
        msg.includes("'parking.ticket'")
      ) {
        return false;
      }
      // Secondary fallback: inspect res.company fields_get for parking_billing_method
      try {
        const fields = await odooKw<Record<string, unknown>>(
          'res.company',
          'fields_get',
          [['parking_billing_method']],
          { attributes: ['type'] }
        );
        return Boolean(fields && Object.prototype.hasOwnProperty.call(fields, 'parking_billing_method'));
      } catch {
        return false;
      }
    }
  }
}

interface AuthenticateResult {
  uid?: number | false;
  name?: string;
  company_id?: number;
  user_companies?: {
    current_company?: number;
  };
}

export async function authenticateAndVerifyModule(
  url: string,
  db: string,
  login: string,
  password: string
): Promise<UserSession> {
  setOdooBaseUrl(url);
  const res = await odooRpc<AuthenticateResult>('/web/session/authenticate', {
    db,
    login,
    password,
  });

  if (!res?.uid) {
    throw new Error('Usuario o contraseña incorrectos.');
  }

  const isInstalled = await verifyParkingModuleInstalled();
  if (!isInstalled) {
    await destroyOdooSession();
    throw new Error(
      `El módulo "${PARKING_MODULE_NAME}" no está instalado en la base de datos "${db}".`
    );
  }

  // Odoo 18 defensive companyId extraction
  const companyId = res.company_id || res.user_companies?.current_company || null;

  return {
    uid: res.uid,
    name: res.name || login,
    companyId,
    db,
  };
}

export async function loadCompany(companyId: number | null): Promise<CompanyConfig> {
  const fields = [
    'parking_product_moto_id',
    'parking_product_carro_id',
    'parking_product_camion_id',
    'parking_product_bus_id',
    'parking_product_bicicleta_id',
    'parking_helmet_charge_type',
    'parking_billing_method',
    'parking_default_customer_id',
    'name',
    'street',
    'phone',
    'mobile',
  ];

  let targetId = companyId;
  if (!targetId) {
    const ids = await odooKw<number[]>('res.company', 'search', [[]], { limit: 1 });
    if (ids && ids.length > 0) {
      targetId = ids[0];
    }
  }
  if (!targetId) {
    throw new Error('No se encontró ID de empresa para cargar.');
  }

  const records = await odooKw<CompanyConfig[]>('res.company', 'read', [[targetId]], { fields });
  if (!records || !records[0]) {
    throw new Error('No se pudo leer la configuración de la compañía.');
  }
  return records[0];
}

export async function loadJournals(): Promise<PaymentJournal[]> {
  return odooKw<PaymentJournal[]>(
    'account.journal',
    'search_read',
    [[['type', 'in', ['bank', 'cash']]]],
    { fields: ['id', 'name', 'type'], limit: 20, order: 'sequence asc' }
  );
}

/**
 * Decoupled bootstrap per Parking Management golden rule:
 * Company, Product Prices, and Payment Journals run in separate try/catch blocks
 * so missing accounting permissions never break rates or company info.
 */
export async function loadAppBootstrapData(
  companyId: number | null
): Promise<ParkingAppContextData> {
  let company: CompanyConfig = { ...FALLBACK_COMPANY };
  let vtypes: VehicleTypeOption[] = [
    { val: 'moto', label: '🏍️ Moto' },
    { val: 'carro', label: '🚗 Carro' },
  ];

  // 1. Load Company Configuration
  try {
    const loaded = await loadCompany(companyId);
    company = loaded;
    vtypes = buildVTypes(loaded);
  } catch (err) {
    console.warn('[ParkingAPP] loadCompany fallback:', err);
  }

  // 2. Fetch product list prices (lst_price)
  const prices: Record<number, number> = {};
  if (company && company.name !== FALLBACK_COMPANY.name) {
    const productIds = [
      getM2oId(company.parking_product_moto_id),
      getM2oId(company.parking_product_carro_id),
      getM2oId(company.parking_product_camion_id),
      getM2oId(company.parking_product_bus_id),
      getM2oId(company.parking_product_bicicleta_id),
    ].filter((id): id is number => id !== null);

    if (productIds.length > 0) {
      try {
        const products = await odooKw<Array<{ id: number; lst_price: number }>>(
          'product.product',
          'read',
          [productIds],
          { fields: ['id', 'lst_price'] }
        );
        products.forEach((p) => {
          prices[p.id] = p.lst_price;
        });
      } catch (err) {
        console.error('[ParkingAPP] Error fetching product prices:', err);
      }
    }
  }

  // 3. Load Payment Journals (isolated)
  let journals: PaymentJournal[] = [];
  try {
    journals = await loadJournals();
  } catch (err) {
    console.warn('[ParkingAPP] loadJournals error:', err);
  }

  return { company, vtypes, prices, journals };
}

export async function findActiveTicket(plate: string): Promise<ParkingTicket | null> {
  const records = await odooKw<ParkingTicket[]>(
    'parking.ticket',
    'search_read',
    [[['plate', '=ilike', plate.trim().toUpperCase()], ['state', '=', 'active']]],
    {
      fields: [
        'id',
        'name',
        'plate',
        'vehicle_type',
        'entry_time',
        'duration',
        'helmet_number',
        'helmet_charge_type',
      ],
      limit: 1,
    }
  );
  return records[0] || null;
}

export async function findActiveTicketById(ticketId: number): Promise<ParkingTicket | null> {
  const records = await odooKw<ParkingTicket[]>(
    'parking.ticket',
    'search_read',
    [[['id', '=', ticketId], ['state', '=', 'active']]],
    {
      fields: [
        'id',
        'name',
        'plate',
        'vehicle_type',
        'entry_time',
        'duration',
        'helmet_number',
        'helmet_charge_type',
      ],
      limit: 1,
    }
  );
  return records[0] || null;
}

export async function listActiveTickets(): Promise<ParkingTicket[]> {
  return odooKw<ParkingTicket[]>(
    'parking.ticket',
    'search_read',
    [[['state', '=', 'active']]],
    {
      fields: [
        'id',
        'name',
        'plate',
        'vehicle_type',
        'entry_time',
        'duration',
        'helmet_number',
        'helmet_charge_type',
      ],
      order: 'entry_time desc',
    }
  );
}

export async function createParkingTicket(
  data: { plate: string; vtype: VehicleTypeKey; helmets: number },
  company: CompanyConfig
): Promise<{ id: number; name: string; entry_time: string }> {
  const tid = await odooKw<number>(
    'parking.ticket',
    'create',
    [
      {
        plate: data.plate.trim().toUpperCase(),
        vehicle_type: data.vtype,
        helmet_number: data.helmets > 0 ? String(data.helmets) : '',
        helmet_charge_type:
          data.helmets > 0 ? company.parking_helmet_charge_type || 'no' : 'no',
        billing_method: company.parking_billing_method || 'exact',
      },
    ],
    {}
  );

  const records = await odooKw<Array<{ name: string; entry_time: string }>>(
    'parking.ticket',
    'read',
    [[tid]],
    { fields: ['name', 'entry_time'] }
  );

  return {
    id: tid,
    name: records[0]?.name || '',
    entry_time: records[0]?.entry_time || '',
  };
}

export async function cancelParkingTicket(ticketId: number): Promise<void> {
  await odooKw('parking.ticket', 'action_cancel', [[ticketId]]);
}

export async function createCustomerPartner(data: {
  name: string;
  nit?: string;
  addr?: string;
  tel?: string;
}): Promise<number> {
  const vals: Record<string, string> = { name: data.name };
  if (data.nit) vals.vat = data.nit;
  if (data.addr) vals.street = data.addr;
  if (data.tel) vals.mobile = data.tel;
  return odooKw<number>('res.partner', 'create', [vals], {});
}

export async function registerTicketExit(
  ticketId: number,
  journalId: number,
  partnerId: number | null
): Promise<{ invoice_id?: [number, string] | false; duration?: number; exit_time?: string }> {
  const exitTimeUtc = new Date().toISOString().replace('T', ' ').substring(0, 19);
  const vals: Record<string, unknown> = {
    payment_journal_id: journalId,
    exit_time: exitTimeUtc,
  };
  if (partnerId) {
    vals.partner_id = partnerId;
  }

  await odooKw('parking.ticket', 'write', [[ticketId], vals], {});
  await odooKw('parking.ticket', 'action_register_exit', [[ticketId]], {});

  const records = await odooKw<
    Array<{ invoice_id?: [number, string] | false; duration?: number; exit_time?: string }>
  >('parking.ticket', 'read', [[ticketId]], {
    fields: ['invoice_id', 'duration', 'exit_time'],
  });
  return records[0] || {};
}

export async function getInvoiceInfo(
  invoiceM2o?: [number, string] | number | false | null
): Promise<InvoiceInfo | null> {
  const invId = getM2oId(invoiceM2o);
  if (!invId) return null;
  const records = await odooKw<InvoiceInfo[]>('account.move', 'read', [[invId]], {
    fields: ['name', 'amount_total', 'partner_id'],
  });
  return records[0] || null;
}

export async function getSalesReport(
  reportType: 'daily' | 'monthly'
): Promise<SalesReportData> {
  return odooKw<SalesReportData>('parking.ticket', 'get_sales_report', [reportType], {});
}
