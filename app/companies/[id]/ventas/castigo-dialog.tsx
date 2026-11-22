"use client";

// Castigar una o varias facturas vencidas de un cliente: fecha, motivo, soporte y el asiento
// que se va a crear (lo registra write_off_invoices en la base de datos).
import { useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import { money } from "@/lib/format";
import { todayBogota } from "@/lib/payroll/dates";
import { WRITE_OFF_REASONS, daysBetween, writeOffEntry, type EntryRow } from "@/lib/ventas/calc";
import Dialog from "@/components/dialog";
import { Icon } from "@/components/icons";
import { EntryTable, TotalsBox } from "@/components/ventas-ui";

export type CastigoInvoice = { id: string; number: string; due_date: string; balance: number; impairment: number };

function mergeEntries(entries: EntryRow[][]): EntryRow[] {
  const out: EntryRow[] = [];
  for (const rows of entries) {
    for (const r of rows) {
      const same = out.find((o) => o.code === r.code && (o.debit > 0) === (r.debit > 0));
      if (same) {
        same.debit += r.debit;
        same.credit += r.credit;
      } else out.push({ ...r });
    }
  }
  return out;
}

export default function CastigoDialog({
  open,
  onClose,
  onDone,
  customerName,
  invoices,
  initial,
}: {
  open: boolean;
  onClose: () => void;
  onDone: (message: string) => void;
  customerName: string;
  invoices: CastigoInvoice[];
  initial?: string[];
}) {
  const today = todayBogota();
  const [selected, setSelected] = useState<string[]>(initial ?? invoices.map((i) => i.id));
  const [date, setDate] = useState(today);
  const [reason, setReason] = useState(WRITE_OFF_REASONS[0]);
  const [support, setSupport] = useState("");
  const [sure, setSure] = useState(false);
  const [sureYoung, setSureYoung] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const chosen = invoices.filter((i) => selected.includes(i.id));
  const balance = chosen.reduce((s, i) => s + i.balance, 0);
  const impairment = chosen.reduce((s, i) => s + i.impairment, 0);
  const expense = chosen.reduce((s, i) => s + Math.max(i.balance - i.impairment, 0), 0);
  const released = chosen.reduce((s, i) => s + Math.max(i.impairment - i.balance, 0), 0);
  const notDue = chosen.filter((i) => i.due_date >= date);
  const young = chosen.filter((i) => i.due_date < date && daysBetween(i.due_date, date) < 90);
  const single = invoices.length === 1;
  // Un asiento por factura; aquí se muestran sumados por cuenta.
  const entry = mergeEntries(chosen.map((i) => writeOffEntry(i.balance, i.impairment, customerName)));

  function toggle(id: string, on: boolean) {
    setSelected((s) => (on ? [...s, id] : s.filter((x) => x !== id)));
  }

  async function handleSubmit() {
    setError(null);
    if (chosen.length === 0) return setError("Elige al menos una factura");
    if (notDue.length) return setError(`La factura ${notDue[0].number} todavía no está vencida en esa fecha`);
    if (date > today) return setError("La fecha del castigo no puede ser futura");
    setBusy(true);
    const supabase = createSupabaseBrowserClient();
    const { error: e } = await supabase.rpc("write_off_invoices", {
      p_invoice_ids: chosen.map((i) => i.id),
      p_date: date,
      p_reason: reason,
      p_support: support,
    });
    setBusy(false);
    if (e) return setError(e.message);
    onDone(chosen.length === 1 ? `Factura ${chosen[0].number} castigada.` : `${chosen.length} facturas castigadas.`);
  }

  const title = single ? `Castigar la factura ${invoices[0]?.number ?? ""}` : "Castigar facturas";
  const subtitle = single && invoices[0]
    ? `${customerName} · saldo de ${money(invoices[0].balance)} · vencida hace ${daysBetween(invoices[0].due_date, today)} días`
    : `${customerName} · elige las facturas vencidas que vas a dar por perdidas`;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      subtitle={subtitle}
      icon="flag"
      footer={
        <>
          <button type="button" className="sc-btn" onClick={onClose}>
            Cancelar
          </button>
          <button type="button" className="sc-btn-warn" disabled={busy || !sure || chosen.length === 0 || (young.length > 0 && !sureYoung)} onClick={handleSubmit}>
            <Icon name="flag" size={18} />
            {busy ? "Castigando…" : chosen.length > 1 ? `Castigar ${chosen.length} facturas` : "Castigar factura"}
          </button>
        </>
      }
    >
      <p className="sc-alert" data-tone="warn">
        Castigar es dar la deuda por perdida: la factura sale de la cartera. No se borra: queda en el historial, se puede revertir y, si el
        cliente paga después, ese pago entra como recuperación.
      </p>

      {!single && (
        <fieldset className="sc-dialog-pick">
          <legend className="sr-only">Facturas a castigar</legend>
          {invoices.map((i) => (
            <label key={i.id}>
              <input type="checkbox" checked={selected.includes(i.id)} onChange={(e) => toggle(i.id, e.target.checked)} />
              <span>
                <strong>{i.number}</strong> · vencida hace {daysBetween(i.due_date, date)} días
              </span>
              <strong>{money(i.balance)}</strong>
            </label>
          ))}
        </fieldset>
      )}

      <div className="sc-form-grid">
        <label className="sc-form-field">
          Fecha del castigo
          <input className="sc-input" type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} />
        </label>
        <label className="sc-form-field">
          Motivo
          <select className="sc-input" value={reason} onChange={(e) => setReason(e.target.value)}>
            {WRITE_OFF_REASONS.map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
        </label>
        <label className="sc-form-field span-2">
          Soporte
          <textarea
            className="sc-input"
            rows={2}
            maxLength={1000}
            value={support}
            onChange={(e) => setSupport(e.target.value)}
            placeholder="Ej.: auto de liquidación del cliente y gestiones de cobro sin respuesta"
          />
          <small>Describe los documentos que tienes y guárdalos: son los que te pedirían para deducir el castigo en renta.</small>
        </label>
      </div>

      <TotalsBox
        rows={[
          { label: "Saldo por cobrar", value: balance },
          { label: "Deterioro que ya tenía", value: impairment, negative: true },
          { label: "Va al gasto", value: expense, kind: "total" },
          ...(released > 0 ? [{ label: "Deterioro que sobra y vuelve como ingreso", value: released }] : []),
        ]}
      />

      <div>
        <h3 className="mb-2 text-sm font-semibold">{chosen.length > 1 ? "Así quedarán los asientos (uno por factura)" : "Así quedará el asiento"}</h3>
        {entry.length ? <EntryTable rows={entry} compact /> : <p className="text-sm text-gray-600">Elige al menos una factura.</p>}
      </div>

      {young.length > 0 && (
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" checked={sureYoung} onChange={(e) => setSureYoung(e.target.checked)} />
          <span>
            {young.length === 1 ? `La factura ${young[0].number} lleva` : `${young.length} facturas llevan`} menos de 90 días de vencida. Confirmo
            que igual se debe castigar.
          </span>
        </label>
      )}
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} />
        <span>Tengo los soportes de que esta deuda no se va a poder cobrar.</span>
      </label>
      <p className="sc-note">
        Para deducirlo en renta, la deuda debe estar manifiestamente perdida o sin valor (art. 146 del Estatuto Tributario). Las ventas y el
        IVA de la factura no cambian.
      </p>
      {error && <p className="text-red-700">{error}</p>}
    </Dialog>
  );
}
