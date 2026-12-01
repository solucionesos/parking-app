import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  CardRow,
  ChatMessageItem,
  ChatOption,
  ParkingAppContextData,
  ParkingTicket,
  TicketPrintData,
  UserSession,
  VehicleTypeKey,
} from '../types/parking';
import {
  cancelParkingTicket,
  createCustomerPartner,
  createParkingTicket,
  FALLBACK_COMPANY,
  findActiveTicket,
  findActiveTicketById,
  getInvoiceInfo,
  getSalesReport,
  getVehicleTypePrice,
  listActiveTickets,
  loadAppBootstrapData,
  registerTicketExit,
} from '../services/parkingApi';
import { parseTicketQrPayload } from '../services/blePrinter';
import type { OdooRpcError } from '../services/odooClient';
import { calcDur, escHtml, fmtDateIso, fmtDT, fmtDur, fmtMoney, sleep } from '../utils/formatters';

interface FlowState {
  plate: string;
  vtype: VehicleTypeKey | '';
  helmets: number;
  ticket: ParkingTicket | null;
  journalId: number | null;
  journalName: string;
  partnerId: number | null;
  custName: string;
  custNit: string;
  custAddr: string;
  custTel: string;
}

interface InputPromptState {
  visible: boolean;
  placeholder: string;
  inputMode: 'text' | 'numeric' | 'tel';
}

function emptyFlow(): FlowState {
  return {
    plate: '',
    vtype: '',
    helmets: 0,
    ticket: null,
    journalId: null,
    journalName: '',
    partnerId: null,
    custName: '',
    custNit: '',
    custAddr: '',
    custTel: '',
  };
}

let msgSeq = 0;
const nextId = () => `m_${Date.now()}_${++msgSeq}`;

export function useParkingChat(
  session: UserSession,
  onSessionExpired: (message: string) => void
) {
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [typing, setTyping] = useState(false);
  const [options, setOptions] = useState<ChatOption[]>([]);
  const [inputPrompt, setInputPrompt] = useState<InputPromptState>({
    visible: false,
    placeholder: 'Escribe aquí...',
    inputMode: 'text',
  });
  const [printData, setPrintData] = useState<TicketPrintData | null>(null);
  const [qrScannerOpen, setQrScannerOpen] = useState(false);

  const appDataRef = useRef<ParkingAppContextData>({
    company: { ...FALLBACK_COMPANY },
    vtypes: [
      { val: 'moto', label: '🏍️ Moto' },
      { val: 'carro', label: '🚗 Carro' },
    ],
    prices: {},
    journals: [],
  });

  const flowRef = useRef<FlowState>(emptyFlow());
  const onInputRef = useRef<((text: string) => void | Promise<void>) | null>(null);
  const onPrintCloseRef = useRef<(() => void) | null>(null);
  const runIdRef = useRef(0);

  const isStale = (runId: number) => runIdRef.current !== runId;

  const checkSessionError = useCallback(
    (err: unknown): boolean => {
      const rpcErr = err as OdooRpcError;
      if (rpcErr?.isSessionExpired) {
        onSessionExpired('Tu sesión en Odoo expiró. Por favor inicia sesión nuevamente.');
        return true;
      }
      return false;
    },
    [onSessionExpired]
  );

  const vtLabel = useCallback((val?: string | null): string => {
    if (!val) return '—';
    return appDataRef.current.vtypes.find((v) => v.val === val)?.label || val;
  }, []);

  const hideInput = useCallback(() => {
    setInputPrompt((prev) => (prev.visible ? { ...prev, visible: false } : prev));
    onInputRef.current = null;
  }, []);

  const showInput = useCallback(
    (
      placeholder: string,
      inputMode: 'text' | 'numeric' | 'tel',
      handler: (text: string) => void | Promise<void>
    ) => {
      onInputRef.current = handler;
      setInputPrompt({ visible: true, placeholder, inputMode });
    },
    []
  );

  const addUsrMsg = useCallback((text: string) => {
    setMessages((prev) => [...prev, { id: nextId(), kind: 'user', text }]);
  }, []);

  const addCard = useCallback((rows: CardRow[], title?: string) => {
    setTyping(false);
    setMessages((prev) => [...prev, { id: nextId(), kind: 'card', title, rows }]);
  }, []);

  const botSay = useCallback(
    async (runId: number, html: string, delay = 650, variant: '' | 'ok' = '') => {
      if (isStale(runId)) return false;
      setTyping(true);
      await sleep(delay);
      if (isStale(runId)) return false;
      setTyping(false);
      setMessages((prev) => [...prev, { id: nextId(), kind: 'bot', html, variant }]);
      return true;
    },
    []
  );

  const runMainMenuRef = useRef<(runId: number) => Promise<void>>(async () => {});

  const restartChat = useCallback(() => {
    runIdRef.current += 1;
    const currentRun = runIdRef.current;
    setMessages([]);
    setTyping(false);
    setOptions([]);
    hideInput();
    flowRef.current = emptyFlow();
    void runMainMenuRef.current(currentRun);
  }, [hideInput]);

  // ── EXIT & CANCEL SUB-FLOWS ─────────────────────────────
  const doExit = useCallback(
    async (runId: number, partnerId: number | null) => {
      const ticket = flowRef.current.ticket;
      const journalId = flowRef.current.journalId;
      if (!ticket || !journalId) return;

      if (!(await botSay(runId, 'Registrando la salida y generando la factura...', 700))) return;

      try {
        const result = await registerTicketExit(ticket.id, journalId, partnerId);
        if (isStale(runId)) return;
        setTyping(false);

        let invName = '—';
        let total = 0;
        let partnerName = partnerId ? flowRef.current.custName : 'Consumidor Final';

        if (result.invoice_id) {
          try {
            const inv = await getInvoiceInfo(result.invoice_id);
            if (inv) {
              invName = inv.name;
              total = inv.amount_total;
              if (inv.partner_id) {
                partnerName = inv.partner_id[1];
              }
            }
          } catch {
            // Keep defaults if invoice read fails
          }
        }

        if (!(await botSay(runId, '✅ <strong>¡Salida registrada y factura generada!</strong>', 300, 'ok'))) {
          return;
        }

        addCard(
          [
            { l: '🧾 Factura', v: escHtml(invName) },
            { l: '👤 Cliente', v: escHtml(partnerName) },
            { l: '🚗 Placa', v: escHtml(ticket.plate) },
            { l: '🚙 Vehículo', v: escHtml(vtLabel(ticket.vehicle_type)) },
            { l: '💳 Pago', v: escHtml(flowRef.current.journalName) },
            { l: '⏱️ Duración', v: fmtDur(result.duration) },
            { l: '💰 Total', v: fmtMoney(total) },
          ],
          'Resumen de Salida'
        );

        await sleep(400);
        if (!(await botSay(runId, '¿Deseas realizar otra operación?', 600))) return;
        setOptions([{ label: '🔄 Nueva operación', val: '', fn: () => restartChat() }]);
      } catch (err) {
        if (checkSessionError(err) || isStale(runId)) return;
        setTyping(false);
        await botSay(
          runId,
          `❌ Error al registrar la salida: ${escHtml((err as Error)?.message)}`,
          300
        );
        await sleep(200);
        if (isStale(runId)) return;
        setOptions([
          { label: '🔄 Reintentar', val: '', fn: () => doExit(runId, partnerId) },
          { label: '🏠 Inicio', val: '', fn: () => restartChat() },
        ]);
      }
    },
    [addCard, botSay, checkSessionError, restartChat, vtLabel]
  );

  const saveCustomerAndExit = useCallback(
    async (runId: number) => {
      if (!(await botSay(runId, `Celular: <strong>${escHtml(flowRef.current.custTel)}</strong> ✅`, 400))) {
        return;
      }
      await sleep(100);
      if (!(await botSay(runId, 'Creando el registro del cliente...', 600))) return;

      try {
        const pid = await createCustomerPartner({
          name: flowRef.current.custName,
          nit: flowRef.current.custNit,
          addr: flowRef.current.custAddr,
          tel: flowRef.current.custTel,
        });
        if (isStale(runId)) return;
        setTyping(false);
        await doExit(runId, pid);
      } catch (err) {
        if (checkSessionError(err) || isStale(runId)) return;
        setTyping(false);
        await botSay(
          runId,
          `⚠️ No se pudo crear el cliente: ${escHtml((err as Error)?.message)}. Continuando como Consumidor Final.`,
          400
        );
        await doExit(runId, null);
      }
    },
    [botSay, checkSessionError, doExit]
  );

  const askCustTel = useCallback(
    async (runId: number) => {
      if (!(await botSay(runId, `Dirección: <strong>${escHtml(flowRef.current.custAddr)}</strong> ✅`, 400))) {
        return;
      }
      await sleep(150);
      if (!(await botSay(runId, '¿Cuál es el <strong>teléfono o celular</strong>?', 650))) return;
      showInput('Ej: 3001234567', 'tel', async (txt) => {
        flowRef.current.custTel = txt;
        await saveCustomerAndExit(runId);
      });
    },
    [botSay, saveCustomerAndExit, showInput]
  );

  const askCustAddr = useCallback(
    async (runId: number) => {
      if (!(await botSay(runId, `Cédula/NIT: <strong>${escHtml(flowRef.current.custNit)}</strong> ✅`, 400))) {
        return;
      }
      await sleep(150);
      if (!(await botSay(runId, '¿Cuál es la <strong>dirección</strong>?', 650))) return;
      showInput('Ej: Calle 123 #45-67', 'text', async (txt) => {
        flowRef.current.custAddr = txt;
        await askCustTel(runId);
      });
    },
    [askCustTel, botSay, showInput]
  );

  const askCustNit = useCallback(
    async (runId: number) => {
      if (!(await botSay(runId, `Nombre: <strong>${escHtml(flowRef.current.custName)}</strong> ✅`, 400))) {
        return;
      }
      await sleep(150);
      if (!(await botSay(runId, '¿Cuál es el número de <strong>cédula o NIT</strong>?', 650))) return;
      showInput('Ej: 1234567890', 'numeric', async (txt) => {
        flowRef.current.custNit = txt;
        await askCustAddr(runId);
      });
    },
    [askCustAddr, botSay, showInput]
  );

  const askCustName = useCallback(
    async (runId: number) => {
      if (!(await botSay(runId, '¡Claro! ¿Cuál es el <strong>nombre completo</strong> del cliente?', 650))) {
        return;
      }
      showInput('Ej: Juan Pérez García', 'text', async (txt) => {
        flowRef.current.custName = txt;
        await askCustNit(runId);
      });
    },
    [askCustNit, botSay, showInput]
  );

  const askCustomer = useCallback(
    async (runId: number) => {
      if (!(await botSay(runId, `Pago: <strong>${escHtml(flowRef.current.journalName)}</strong> ✅`, 400))) {
        return;
      }
      await sleep(150);
      if (!(await botSay(runId, '¿Deseas registrar un <strong>cliente</strong> para la factura?', 700))) {
        return;
      }
      setOptions([
        { label: '✅ Sí, registrar cliente', val: true, fn: () => askCustName(runId) },
        { label: '👤 Continuar como Consumidor Final', val: false, fn: () => doExit(runId, null) },
      ]);
    },
    [askCustName, botSay, doExit]
  );

  const askPayment = useCallback(
    async (runId: number) => {
      if (!(await botSay(runId, '¿Cómo va a <strong>pagar</strong>?', 650))) return;
      const journals = appDataRef.current.journals;
      if (!journals.length) {
        await botSay(runId, '⚠️ No hay métodos de pago en Odoo. Contacta al administrador.', 400);
        setOptions([{ label: '🏠 Inicio', val: '', fn: () => restartChat() }]);
        return;
      }
      setOptions(
        journals.map((j) => ({
          label: j.type === 'cash' ? `💵 ${j.name}` : `💳 ${j.name}`,
          val: j.id,
          fn: async () => {
            flowRef.current.journalId = j.id;
            flowRef.current.journalName = j.name;
            await askCustomer(runId);
          },
        }))
      );
    },
    [askCustomer, botSay, restartChat]
  );

  const askTicketActionRef = useRef<(runId: number) => Promise<void>>(async () => {});

  const cancelTicketFlow = useCallback(
    async (runId: number) => {
      if (
        !(await botSay(
          runId,
          '¿Estás seguro de que deseas <strong>cancelar</strong> este ticket? Esta acción no se puede deshacer.',
          600
        ))
      ) {
        return;
      }
      setOptions([
        {
          label: '⚠️ Sí, Cancelar Ticket',
          val: '',
          fn: async () => {
            const ticket = flowRef.current.ticket;
            if (!ticket) return;
            if (!(await botSay(runId, 'Cancelando ticket en Odoo...', 500))) return;
            try {
              await cancelParkingTicket(ticket.id);
              if (isStale(runId)) return;
              setTyping(false);
              await botSay(runId, '✅ <strong>¡Ticket cancelado exitosamente!</strong>', 300, 'ok');
              await sleep(400);
              if (!(await botSay(runId, '¿Deseas realizar otra operación?', 500))) return;
              setOptions([{ label: '🏠 Volver al Inicio', val: '', fn: () => restartChat() }]);
            } catch (err) {
              if (checkSessionError(err) || isStale(runId)) return;
              setTyping(false);
              await botSay(
                runId,
                `❌ Error al cancelar ticket: ${escHtml((err as Error)?.message)}`,
                300
              );
              setOptions([
                { label: '🔄 Reintentar', val: '', fn: () => cancelTicketFlow(runId) },
                { label: '🏠 Inicio', val: '', fn: () => restartChat() },
              ]);
            }
          },
        },
        { label: '🔙 Volver', val: '', fn: () => askTicketActionRef.current(runId) },
      ]);
    },
    [botSay, checkSessionError, restartChat]
  );

  const askTicketAction = useCallback(
    async (runId: number) => {
      if (!(await botSay(runId, '¿Qué deseas hacer con este ticket?', 500))) return;
      setOptions([
        { label: '🚪 Registrar Salida / Cobrar', val: '', fn: () => askPayment(runId) },
        { label: '❌ Cancelar Ticket', val: '', fn: () => cancelTicketFlow(runId) },
        { label: '🏠 Volver al Inicio', val: '', fn: () => restartChat() },
      ]);
    },
    [askPayment, botSay, cancelTicketFlow, restartChat]
  );

  askTicketActionRef.current = askTicketAction;

  // ── ACTIVE TICKET SELECTION ─────────────────────────────
  const selectActiveTicket = useCallback(
    async (ticket: ParkingTicket, listMessageId?: string) => {
      const runId = runIdRef.current;
      setOptions([]);
      hideInput();

      if (listMessageId) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === listMessageId && m.kind === 'active-list' ? { ...m, disabled: true } : m
          )
        );
      }

      addUsrMsg(`Salida de Placa: ${ticket.plate}`);
      flowRef.current.ticket = ticket;
      flowRef.current.plate = ticket.plate;

      const dur = calcDur(ticket.entry_time);
      if (!(await botSay(runId, '✅ Vehículo seleccionado para salida:', 400))) return;
      addCard(
        [
          { l: '📋 Ticket', v: escHtml(ticket.name) },
          { l: '🚗 Placa', v: escHtml(ticket.plate) },
          { l: '🚙 Vehículo', v: escHtml(vtLabel(ticket.vehicle_type)) },
          { l: '🧢 Cascos', v: escHtml(ticket.helmet_number || '0') },
          { l: '🕐 Entrada', v: fmtDT(ticket.entry_time) },
          { l: '⏱️ Tiempo', v: fmtDur(dur) },
        ],
        'Ticket Seleccionado'
      );
      await sleep(400);
      await askTicketAction(runId);
    },
    [addCard, addUsrMsg, askTicketAction, botSay, hideInput, vtLabel]
  );

  const showActiveVehicles = useCallback(
    async (runId: number) => {
      if (!(await botSay(runId, 'Buscando vehículos en el parqueadero... 🔍', 500))) return;
      try {
        const tickets = await listActiveTickets();
        if (isStale(runId)) return;
        setTyping(false);

        if (!tickets.length) {
          await botSay(runId, 'No hay vehículos activos en el parqueadero en este momento. 🚫', 400);
          await sleep(200);
          if (isStale(runId)) return;
          setOptions([{ label: '🏠 Inicio', val: '', fn: () => restartChat() }]);
          return;
        }

        if (
          !(await botSay(
            runId,
            `Se encontraron <strong>${tickets.length}</strong> vehículos. Haz clic sobre uno para registrar su salida:`,
            500
          ))
        ) {
          return;
        }

        setMessages((prev) => [
          ...prev,
          { id: nextId(), kind: 'active-list', tickets, disabled: false },
        ]);

        await sleep(300);
        if (isStale(runId)) return;
        setOptions([{ label: '🏠 Volver al Inicio', val: '', fn: () => restartChat() }]);
      } catch (err) {
        if (checkSessionError(err) || isStale(runId)) return;
        setTyping(false);
        await botSay(
          runId,
          `❌ Error al cargar vehículos: ${escHtml((err as Error)?.message)}`,
          300
        );
        setOptions([{ label: '🏠 Inicio', val: '', fn: () => restartChat() }]);
      }
    },
    [botSay, checkSessionError, restartChat]
  );

  // ── ENTRY FLOW ──────────────────────────────────────────
  const showEntrySuccessOptions = useCallback(
    (ticketData: TicketPrintData) => {
      setOptions([
        {
          label: '🖨️ Imprimir Ticket',
          val: '',
          fn: () => {
            onPrintCloseRef.current = () => showEntrySuccessOptions(ticketData);
            setPrintData(ticketData);
          },
        },
        { label: '🔄 Nueva operación', val: '', fn: () => restartChat() },
      ]);
    },
    [restartChat]
  );

  const saveEntry = useCallback(
    async (runId: number) => {
      const f = flowRef.current;
      if (f.vtype === 'moto') {
        const hText = f.helmets === 0 ? 'Ninguno' : `${f.helmets} casco(s)`;
        if (!(await botSay(runId, `Cascos: <strong>${hText}</strong> ✅`, 400))) return;
        await sleep(150);
      }

      if (!(await botSay(runId, 'Registrando la entrada en Odoo...', 650))) return;

      try {
        const created = await createParkingTicket(
          { plate: f.plate, vtype: f.vtype as VehicleTypeKey, helmets: f.helmets },
          appDataRef.current.company
        );
        if (isStale(runId)) return;
        setTyping(false);

        await botSay(runId, '✅ <strong>¡Entrada registrada exitosamente!</strong>', 300, 'ok');

        const cardRows: CardRow[] = [
          { l: '📋 Ticket', v: escHtml(created.name) },
          { l: '🚗 Placa', v: escHtml(f.plate) },
          { l: '🚙 Vehículo', v: escHtml(vtLabel(f.vtype)) },
        ];
        if (f.vtype === 'moto') {
          const hText = f.helmets === 0 ? 'Ninguno' : `${f.helmets} casco(s)`;
          cardRows.push({ l: '🧢 Cascos', v: hText });
        }
        cardRows.push({ l: '🕐 Entrada', v: fmtDT(created.entry_time) });

        addCard(cardRows, 'Detalles de Entrada');
        await sleep(400);

        const c = appDataRef.current.company;
        const ticketData: TicketPrintData = {
          ticketId: created.id,
          ticketName: created.name,
          companyName: c.name || 'PARQUEADERO',
          companyAddress: c.street || '',
          companyPhone: c.phone || '',
          companyMobile: c.mobile || '',
          plate: f.plate,
          vtype: f.vtype,
          vtypeLabel: vtLabel(f.vtype),
          entryTime: created.entry_time,
          price: getVehicleTypePrice(c, appDataRef.current.prices, f.vtype),
          helmets: f.helmets,
        };

        if (!(await botSay(runId, '¿Qué deseas hacer?', 500))) return;
        showEntrySuccessOptions(ticketData);
      } catch (err) {
        if (checkSessionError(err) || isStale(runId)) return;
        setTyping(false);
        await botSay(runId, `❌ Error: ${escHtml((err as Error)?.message)}`, 300);
        await sleep(200);
        if (isStale(runId)) return;
        setOptions([
          { label: '🔄 Reintentar', val: '', fn: () => saveEntry(runId) },
          { label: '🏠 Inicio', val: '', fn: () => restartChat() },
        ]);
      }
    },
    [addCard, botSay, checkSessionError, restartChat, showEntrySuccessOptions, vtLabel]
  );

  const askHelmets = useCallback(
    async (runId: number) => {
      if (!(await botSay(runId, `Vehículo: <strong>${escHtml(vtLabel(flowRef.current.vtype))}</strong> ✅`, 500))) {
        return;
      }
      await sleep(150);
      if (!(await botSay(runId, '¿Cuántos <strong>cascos</strong> deseas guardar?', 650))) return;
      setOptions([
        { label: '0 — Ninguno', val: 0, fn: () => { flowRef.current.helmets = 0; return saveEntry(runId); } },
        { label: '1 Casco', val: 1, fn: () => { flowRef.current.helmets = 1; return saveEntry(runId); } },
        { label: '2 Cascos', val: 2, fn: () => { flowRef.current.helmets = 2; return saveEntry(runId); } },
        { label: '3 Cascos', val: 3, fn: () => { flowRef.current.helmets = 3; return saveEntry(runId); } },
      ]);
    },
    [botSay, saveEntry, vtLabel]
  );

  const askVType = useCallback(
    async (runId: number) => {
      if (!(await botSay(runId, `Placa <strong>${escHtml(flowRef.current.plate)}</strong> ✅`, 500))) {
        return;
      }
      await sleep(150);
      if (!(await botSay(runId, '¿Cuál es el <strong>tipo de vehículo</strong>?', 650))) return;
      setOptions(
        appDataRef.current.vtypes.map((v) => ({
          label: v.label,
          val: v.val,
          fn: async () => {
            flowRef.current.vtype = v.val;
            if (v.val === 'moto') {
              await askHelmets(runId);
            } else {
              flowRef.current.helmets = 0;
              await saveEntry(runId);
            }
          },
        }))
      );
    },
    [askHelmets, botSay, saveEntry]
  );

  const askEntryPlate = useCallback(
    async (runId: number) => {
      if (!(await botSay(runId, '¿Cuál es el <strong>número de placa</strong>?', 650))) return;
      showInput('Ej: ABC-123', 'text', async (txt) => {
        const plate = txt.trim().toUpperCase();
        if (!plate) {
          await askEntryPlate(runId);
          return;
        }
        if (!(await botSay(runId, `Verificando placa <strong>${escHtml(plate)}</strong>...`, 400))) {
          return;
        }
        try {
          const existing = await findActiveTicket(plate);
          if (isStale(runId)) return;
          if (existing) {
            setTyping(false);
            await botSay(
              runId,
              `⚠️ El vehículo con placa <strong>${escHtml(plate)}</strong> ya tiene un ticket activo (<strong>${escHtml(existing.name)}</strong>) en el parqueadero.`,
              500
            );
            await sleep(300);
            if (!(await botSay(runId, '¿Qué deseas hacer?', 500))) return;
            setOptions([
              {
                label: '🚪 Registrar Salida de este vehículo',
                val: '',
                fn: () => selectActiveTicket(existing),
              },
              { label: '🔄 Ingresar otra placa', val: '', fn: () => askEntryPlate(runId) },
              { label: '🏠 Volver al Inicio', val: '', fn: () => restartChat() },
            ]);
            return;
          }
          flowRef.current.plate = plate;
          await askVType(runId);
        } catch (err) {
          if (checkSessionError(err) || isStale(runId)) return;
          flowRef.current.plate = plate;
          await askVType(runId);
        }
      });
    },
    [askVType, botSay, checkSessionError, restartChat, selectActiveTicket, showInput]
  );

  const startEntry = useCallback(
    async (runId: number) => {
      if (!(await botSay(runId, '¡Perfecto! Registremos la <strong>entrada</strong> de un vehículo. 🚗', 600))) {
        return;
      }
      await sleep(150);
      await askEntryPlate(runId);
    },
    [askEntryPlate, botSay]
  );

  // ── EXIT FLOW ───────────────────────────────────────────
  const askExitPlateRef = useRef<(runId: number) => Promise<void>>(async () => {});

  const searchTicket = useCallback(
    async (runId: number) => {
      const plate = flowRef.current.plate;
      if (!(await botSay(runId, `Buscando ticket para <strong>${escHtml(plate)}</strong>...`, 650))) {
        return;
      }
      try {
        const ticket = await findActiveTicket(plate);
        if (isStale(runId)) return;
        if (!ticket) {
          setTyping(false);
          await botSay(
            runId,
            `❌ No hay ticket activo para la placa <strong>${escHtml(plate)}</strong>.`,
            300
          );
          await sleep(200);
          if (isStale(runId)) return;
          setOptions([
            { label: '🔄 Otra placa', val: '', fn: () => askExitPlateRef.current(runId) },
            { label: '🏠 Inicio', val: '', fn: () => restartChat() },
          ]);
          return;
        }
        flowRef.current.ticket = ticket;
        setTyping(false);
        const dur = calcDur(ticket.entry_time);
        if (!(await botSay(runId, '✅ Vehículo encontrado:', 400))) return;
        addCard(
          [
            { l: '📋 Ticket', v: escHtml(ticket.name) },
            { l: '🚗 Placa', v: escHtml(ticket.plate) },
            { l: '🚙 Vehículo', v: escHtml(vtLabel(ticket.vehicle_type)) },
            { l: '🧢 Cascos', v: escHtml(ticket.helmet_number || '0') },
            { l: '🕐 Entrada', v: fmtDT(ticket.entry_time) },
            { l: '⏱️ Tiempo', v: fmtDur(dur) },
          ],
          'Ticket Activo'
        );
        await sleep(400);
        await askTicketAction(runId);
      } catch (err) {
        if (checkSessionError(err) || isStale(runId)) return;
        setTyping(false);
        await botSay(runId, `❌ Error: ${escHtml((err as Error)?.message)}`, 300);
        setOptions([
          { label: '🔄 Reintentar', val: '', fn: () => searchTicket(runId) },
          { label: '🏠 Inicio', val: '', fn: () => restartChat() },
        ]);
      }
    },
    [addCard, askTicketAction, botSay, checkSessionError, restartChat, vtLabel]
  );

  const askExitPlate = useCallback(
    async (runId: number) => {
      if (!(await botSay(runId, '¿Cuál es el <strong>número de placa</strong>?', 650))) return;
      showInput('Ej: ABC-123', 'text', async (txt) => {
        flowRef.current.plate = txt.trim().toUpperCase();
        await searchTicket(runId);
      });
    },
    [botSay, searchTicket, showInput]
  );

  askExitPlateRef.current = askExitPlate;

  const startExit = useCallback(
    async (runId: number) => {
      if (!(await botSay(runId, 'Vamos a registrar la <strong>salida</strong> de un vehículo. 🚪', 600))) {
        return;
      }
      await sleep(150);
      await askExitPlate(runId);
    },
    [askExitPlate, botSay]
  );

  // ── QR EXIT FLOW ────────────────────────────────────────
  const startQrExit = useCallback(
    async (runId: number) => {
      if (!(await botSay(runId, 'Abriendo cámara para leer el <strong>código QR</strong> del ticket... 📷', 350))) {
        return;
      }
      setQrScannerOpen(true);
    },
    [botSay]
  );

  const handleQrScanned = useCallback(
    async (rawValue: string) => {
      setQrScannerOpen(false);
      const runId = runIdRef.current;
      const { ticketId, plate } = parseTicketQrPayload(rawValue);
      const displayLabel = plate || (ticketId ? `Ticket #${ticketId}` : rawValue);

      addUsrMsg(`📷 QR: ${displayLabel}`);
      if (!(await botSay(runId, `Buscando ticket activo para <strong>${escHtml(displayLabel)}</strong>...`, 400))) {
        return;
      }

      try {
        let ticket: ParkingTicket | null = null;
        if (ticketId) {
          ticket = await findActiveTicketById(ticketId);
        }
        if (!ticket && plate) {
          ticket = await findActiveTicket(plate);
        }
        if (isStale(runId)) return;

        if (!ticket) {
          setTyping(false);
          await botSay(
            runId,
            `❌ No hay ticket activo para el código QR leído (<strong>${escHtml(displayLabel)}</strong>).`,
            300
          );
          await sleep(200);
          if (isStale(runId)) return;
          setOptions([
            { label: '📷 Escanear otro QR', val: '', fn: () => startQrExit(runId) },
            { label: '🚪 Buscar por placa', val: '', fn: () => askExitPlate(runId) },
            { label: '🏠 Inicio', val: '', fn: () => restartChat() },
          ]);
          return;
        }

        flowRef.current.ticket = ticket;
        flowRef.current.plate = ticket.plate;
        setTyping(false);
        const dur = calcDur(ticket.entry_time);

        if (!(await botSay(runId, '✅ Ticket leído por QR:', 350))) return;
        addCard(
          [
            { l: '📋 Ticket', v: escHtml(ticket.name) },
            { l: '🚗 Placa', v: escHtml(ticket.plate) },
            { l: '🚙 Vehículo', v: escHtml(vtLabel(ticket.vehicle_type)) },
            { l: '🧢 Cascos', v: escHtml(ticket.helmet_number || '0') },
            { l: '🕐 Entrada', v: fmtDT(ticket.entry_time) },
            { l: '⏱️ Tiempo', v: fmtDur(dur) },
          ],
          'Ticket Activo'
        );
        await sleep(350);
        await askTicketAction(runId);
      } catch (err) {
        if (checkSessionError(err) || isStale(runId)) return;
        setTyping(false);
        await botSay(runId, `❌ Error al buscar ticket del QR: ${escHtml((err as Error)?.message)}`, 300);
        setOptions([
          { label: '📷 Reintentar QR', val: '', fn: () => startQrExit(runId) },
          { label: '🏠 Inicio', val: '', fn: () => restartChat() },
        ]);
      }
    },
    [addCard, addUsrMsg, askExitPlate, askTicketAction, botSay, checkSessionError, restartChat, startQrExit, vtLabel]
  );

  const handleCloseQrScanner = useCallback(() => {
    setQrScannerOpen(false);
    const runId = runIdRef.current;
    setOptions([
      { label: '📷 Reintentar QR', val: '', fn: () => startQrExit(runId) },
      { label: '🚪 Escribir placa', val: '', fn: () => askExitPlate(runId) },
      { label: '🏠 Inicio', val: '', fn: () => restartChat() },
    ]);
  }, [askExitPlate, restartChat, startQrExit]);

  // ── REPORTS FLOW ────────────────────────────────────────
  const showReportsMenuRef = useRef<(runId: number) => Promise<void>>(async () => {});

  const runSalesReport = useCallback(
    async (runId: number, reportType: 'daily' | 'monthly') => {
      const label = reportType === 'daily' ? 'ventas diarias' : 'ventas mensuales';
      if (!(await botSay(runId, `Consultando informe de <strong>${label}</strong> en Odoo... 📊`, 450))) {
        return;
      }
      try {
        const report = await getSalesReport(reportType);
        if (isStale(runId)) return;
        setTyping(false);

        const isMonthly = report.report_type === 'monthly';
        const periodLabel = isMonthly
          ? `${fmtDateIso(report.period_start)} al ${fmtDateIso(report.period_end)}`
          : fmtDateIso(report.period_start);

        const title = isMonthly ? 'Ventas Mensuales' : 'Ventas Diarias';
        await botSay(runId, `✅ Aquí tienes el resumen de <strong>${title}</strong>:`, 300, 'ok');

        const summaryRows: CardRow[] = [
          { l: '📅 Periodo', v: escHtml(periodLabel) },
        ];
        if (isMonthly) {
          summaryRows.push({
            l: '🗓️ Día de corte',
            v: `Día ${report.period_start_day} de cada mes`,
          });
        }
        summaryRows.push(
          { l: '🎟️ Tickets finalizados', v: String(report.total_tickets) },
          { l: '💰 Total Ventas', v: `<strong>${escHtml(fmtMoney(report.total_amount))}</strong>` }
        );
        addCard(summaryRows, title);

        if (report.by_journal.length > 0) {
          addCard(
            report.by_journal.map((j) => ({
              l: `${j.type === 'cash' ? '💵' : '💳'} ${escHtml(j.name)} (${j.count})`,
              v: escHtml(fmtMoney(j.total)),
            })),
            'Por Método de Pago'
          );
        }

        if (report.by_vehicle.length > 0) {
          addCard(
            report.by_vehicle.map((v) => ({
              l: `${escHtml(vtLabel(v.vehicle_type))} (${v.count})`,
              v: escHtml(fmtMoney(v.total)),
            })),
            'Por Tipo de Vehículo'
          );
        }

        await sleep(350);
        if (isStale(runId)) return;
        setOptions([
          isMonthly
            ? { label: '📅 Ver Ventas Diarias', val: 'daily', fn: () => runSalesReport(runId, 'daily') }
            : { label: '📆 Ver Ventas Mensuales', val: 'monthly', fn: () => runSalesReport(runId, 'monthly') },
          { label: '🏠 Volver al Inicio', val: '', fn: () => restartChat() },
        ]);
      } catch (err) {
        if (checkSessionError(err) || isStale(runId)) return;
        setTyping(false);
        await botSay(
          runId,
          `❌ Error al consultar el informe: ${escHtml((err as Error)?.message)}`,
          300
        );
        setOptions([
          { label: '🔄 Reintentar', val: '', fn: () => runSalesReport(runId, reportType) },
          { label: '📊 Menú Informes', val: '', fn: () => showReportsMenuRef.current(runId) },
          { label: '🏠 Inicio', val: '', fn: () => restartChat() },
        ]);
      }
    },
    [addCard, botSay, checkSessionError, restartChat, vtLabel]
  );

  const showReportsMenu = useCallback(
    async (runId: number) => {
      if (!(await botSay(runId, '¿Qué <strong>informe de ventas</strong> deseas consultar? 📊', 450))) {
        return;
      }
      setOptions([
        { label: '📅 Ventas Diarias', val: 'daily', fn: () => runSalesReport(runId, 'daily') },
        { label: '📆 Ventas Mensuales', val: 'monthly', fn: () => runSalesReport(runId, 'monthly') },
        { label: '🏠 Volver al Inicio', val: '', fn: () => restartChat() },
      ]);
    },
    [botSay, restartChat, runSalesReport]
  );

  showReportsMenuRef.current = showReportsMenu;

  // ── MAIN MENU ───────────────────────────────────────────
  const mainMenu = useCallback(
    async (runId: number) => {
      const firstName = (session.name || 'Operador').split(' ')[0];
      if (!(await botSay(runId, `¡Hola, <strong>${escHtml(firstName)}</strong>! 👋`, 500))) return;
      await sleep(200);
      if (!(await botSay(runId, '¿Qué deseas hacer?', 600))) return;
      setOptions([
        { label: '🚗 Registrar Entrada', val: 'entry', fn: () => startEntry(runId) },
        { label: '📷 Leer QR de Salida', val: 'qr_exit', fn: () => startQrExit(runId) },
        { label: '🚪 Registrar Salida', val: 'exit', fn: () => startExit(runId) },
        { label: '📋 Vehículos Activos', val: 'active', fn: () => showActiveVehicles(runId) },
        { label: '📊 Informes', val: 'reports', fn: () => showReportsMenu(runId) },
      ]);
    },
    [botSay, session.name, showActiveVehicles, showReportsMenu, startEntry, startExit, startQrExit]
  );

  runMainMenuRef.current = mainMenu;

  // ── INITIAL BOOTSTRAP ───────────────────────────────────
  useEffect(() => {
    runIdRef.current += 1;
    const currentRun = runIdRef.current;

    const bootstrap = async () => {
      setMessages([]);
      setOptions([]);
      hideInput();
      flowRef.current = emptyFlow();
      setTyping(true);

      try {
        const data = await loadAppBootstrapData(session.companyId);
        if (isStale(currentRun)) return;
        appDataRef.current = data;
      } catch (err) {
        if (checkSessionError(err)) return;
      }

      if (isStale(currentRun)) return;
      await mainMenu(currentRun);
    };

    void bootstrap();

    return () => {
      runIdRef.current += 1;
    };
  }, [checkSessionError, hideInput, mainMenu, session.companyId]);

  const handleOptionClick = useCallback(
    (opt: ChatOption) => {
      setOptions([]);
      hideInput();
      addUsrMsg(opt.label);
      void opt.fn(opt.val);
    },
    [addUsrMsg, hideInput]
  );

  const handleSendInput = useCallback(
    (rawText: string) => {
      const txt = rawText.trim();
      if (!txt) return;
      const handler = onInputRef.current;
      addUsrMsg(txt);
      hideInput();
      if (handler) {
        void handler(txt);
      }
    },
    [addUsrMsg, hideInput]
  );

  const handleClosePrintModal = useCallback(() => {
    setPrintData(null);
    const cb = onPrintCloseRef.current;
    onPrintCloseRef.current = null;
    if (cb) cb();
  }, []);

  return {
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
  };
}
