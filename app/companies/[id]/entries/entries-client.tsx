"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import EmptyState from "@/components/empty-state";
import InfoTip from "@/components/info-tip";
import DateFilter, { useDateFilter } from "@/components/date-filter";
import { inRange } from "@/lib/periodos";
import { plural } from "@/lib/format";

type Nature = "debit" | "credit";
type Role = "owner" | "accountant" | "viewer";
type Account = { id: string; code: string; name: string; nature: Nature };
type Line = { accountId: string; debit: string; credit: string };
type EntryRow = {
  id: string;
  entry_date: string;
  description: string;
  status: "draft" | "posted" | "voided";
  is_opening: boolean;
  reversal_of: string | null;
  reversed_by: string | null;
  journal_lines: {
    debit: number;
    credit: number;
    accounts: { code: string; name: string; nature: Nature } | null;
  }[];
};

const emptyLine = (): Line => ({ accountId: "", debit: "", credit: "" });
const money = new Intl.NumberFormat("es-CO", { style: "currency", currency: "COP" });
const longDate = new Intl.DateTimeFormat("es-CO", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
// Trabajamos en centavos enteros para evitar errores de punto flotante
const toCents = (value: string) => Math.round((Number(value) || 0) * 100);
// Fecha de hoy en Colombia (no en UTC: después de las 7 p. m. UTC ya es el día siguiente)
const todayBogota = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Bogota" });

// Tipos de cuenta del PUC, en palabras simples
const CLASSES: Record<string, { group: string; short: string }> = {
  "1": { group: "Activos: lo que la empresa tiene o le deben", short: "Activo" },
  "2": { group: "Pasivos: lo que la empresa debe", short: "Pasivo" },
  "3": { group: "Patrimonio: lo que es de los dueños", short: "Patrimonio" },
  "4": { group: "Ingresos: lo que la empresa gana", short: "Ingreso" },
  "5": { group: "Gastos: lo que cuesta funcionar", short: "Gasto" },
  "6": { group: "Costo de ventas: lo que cuesta lo que se vende", short: "Costo de ventas" },
  "7": { group: "Costos de producción", short: "Costo de producción" },
  "8": { group: "Cuentas de orden (control)", short: "Cuenta de orden" },
  "9": { group: "Cuentas de orden (control)", short: "Cuenta de orden" },
};

// Según su naturaleza, una cuenta aumenta por el débito o por el crédito
const effectOf = (nature: Nature, side: Nature) => (nature === side ? "aumenta" : "disminuye");

function entryStatus(en: EntryRow): { label: string; key: string } {
  if (en.status === "draft") return { label: "Borrador", key: "draft" };
  if (en.reversed_by) return { label: "Anulado", key: "reversed" };
  if (en.reversal_of) return { label: "Anulación", key: "reversed" };
  if (en.status === "voided") return { label: "Anulado", key: "reversed" };
  return { label: "Contabilizado", key: "posted" };
}

export default function EntriesClient({ companyId }: { companyId: string }) {
  const router = useRouter();
  const userIdRef = useRef<string | null>(null);

  const [accounts, setAccounts] = useState<Account[]>([]);
  const [entries, setEntries] = useState<EntryRow[]>([]);
  const [role, setRole] = useState<Role | null>(null);
  const [openingAvailable, setOpeningAvailable] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [entryDate, setEntryDate] = useState(todayBogota);
  const [description, setDescription] = useState("");
  const [lines, setLines] = useState<Line[]>([emptyLine(), emptyLine()]);
  const [postNow, setPostNow] = useState(true);
  const [isOpening, setIsOpening] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const today = todayBogota();
  const { selection, range, setSelection } = useDateFilter({ screen: "asientos", companyId, today, defaultValue: { kind: "preset", key: "mes" } });
  const shownEntries = entries.filter((en) => inRange(en.entry_date, range));

  const canWrite = role === "owner" || role === "accountant";

  const totals = useMemo(() => {
    const debit = lines.reduce((sum, l) => sum + toCents(l.debit), 0);
    const credit = lines.reduce((sum, l) => sum + toCents(l.credit), 0);
    return { debit, credit, diff: debit - credit, balanced: debit > 0 && debit === credit };
  }, [lines]);

  // Solo cuentas de último nivel: si 1105 Caja ya tiene subcuentas (las cajas de Tesorería),
  // se registra en la subcuenta para que el saldo de Tesorería quede al día.
  const leafAccounts = useMemo(
    () =>
      accounts.filter(
        (a) => !accounts.some((o) => o.code.length > a.code.length && o.code.startsWith(a.code)),
      ),
    [accounts],
  );

  const groups = useMemo(() => {
    const map = new Map<string, Account[]>();
    for (const a of leafAccounts) {
      const cls = a.code.charAt(0);
      if (isOpening && !["1", "2", "3"].includes(cls)) continue;
      map.set(cls, [...(map.get(cls) ?? []), a]);
    }
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [leafAccounts, isOpening]);

  const accountById = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);

  async function loadAll() {
    const supabase = createSupabaseBrowserClient();
    const uid = userIdRef.current ?? "";
    const [accRes, entRes, compRes, memRes] = await Promise.all([
      supabase
        .from("accounts")
        .select("id, code, name, nature")
        .eq("company_id", companyId)
        .eq("is_active", true)
        .order("code"),
      supabase
        .from("journal_entries")
        .select(
          "id, entry_date, description, status, is_opening, reversal_of, reversed_by, journal_lines(debit, credit, accounts(code, name, nature))",
        )
        .eq("company_id", companyId)
        .order("entry_date", { ascending: false })
        .order("created_at", { ascending: false }),
      supabase.from("companies").select("setup_completed").eq("id", companyId).single(),
      supabase.from("memberships").select("role").eq("company_id", companyId).eq("user_id", uid).maybeSingle(),
    ]);

    if (accRes.error) {
      setError(`No se pudieron cargar las cuentas: ${accRes.error.message}`);
      return;
    }
    if (entRes.error) {
      setError(`No se pudieron cargar los asientos: ${entRes.error.message}`);
      return;
    }
    const list = (entRes.data as unknown as EntryRow[]) ?? [];
    // Solo cuentas imputables (código de 4 dígitos o más)
    setAccounts(((accRes.data ?? []) as Account[]).filter((a) => a.code.length >= 4));
    setEntries(list);
    setRole((memRes.data?.role as Role | undefined) ?? null);
    // La apertura solo aplica a empresas que no usaron la configuración inicial y aún no tienen movimientos
    setOpeningAvailable(
      !compRes.data?.setup_completed && !list.some((e) => e.status === "posted" || e.is_opening),
    );
    setLoaded(true);
  }

  useEffect(() => {
    const supabase = createSupabaseBrowserClient();
    supabase.auth.getUser().then(({ data }) => {
      if (!data.user) {
        router.replace("/login");
        return;
      }
      userIdRef.current = data.user.id;
      loadAll();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId, router]);

  function updateLine(index: number, patch: Partial<Line>) {
    setLines((prev) => prev.map((l, i) => (i === index ? { ...l, ...patch } : l)));
  }

  // Escribe la diferencia en la primera línea vacía (o en una nueva) para que el asiento cuadre
  function fillDifference() {
    setLines((prev) => {
      const diff =
        prev.reduce((s, l) => s + toCents(l.debit), 0) - prev.reduce((s, l) => s + toCents(l.credit), 0);
      if (diff === 0) return prev;
      const amount = String(Math.abs(diff) / 100);
      const patch = diff > 0 ? { credit: amount, debit: "" } : { debit: amount, credit: "" };
      const idx = prev.findIndex((l) => toCents(l.debit) === 0 && toCents(l.credit) === 0);
      if (idx >= 0) return prev.map((l, i) => (i === idx ? { ...l, ...patch } : l));
      return [...prev, { ...emptyLine(), ...patch }];
    });
  }

  async function handleSave(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setStatus(null);

    // Mensajes por línea, en palabras simples
    for (const [i, l] of lines.entries()) {
      const hasAmount = toCents(l.debit) > 0 || toCents(l.credit) > 0;
      if (!hasAmount && !l.accountId) continue;
      if (!l.accountId) {
        setError(`La línea ${i + 1} tiene un valor pero le falta la cuenta.`);
        return;
      }
      if (!hasAmount) {
        setError(`La línea ${i + 1} tiene cuenta pero no tiene valor. Escríbelo en débito o en crédito, o quita la línea.`);
        return;
      }
    }

    const filled = lines.filter((l) => l.accountId);
    if (filled.length < 2) {
      setError("Un asiento necesita al menos dos líneas: de dónde sale el valor y a dónde va.");
      return;
    }

    if (!totals.balanced) {
      setError(
        totals.diff > 0
          ? `El asiento no cuadra: faltan ${money.format(totals.diff / 100)} en créditos.`
          : `El asiento no cuadra: faltan ${money.format(-totals.diff / 100)} en débitos.`,
      );
      return;
    }

    const payloadLines = filled.map((l) => ({
      account_id: l.accountId,
      debit: toCents(l.debit) / 100,
      credit: toCents(l.credit) / 100,
    }));

    setSaving(true);
    const supabase = createSupabaseBrowserClient();
    const opening = isOpening && openingAvailable;
    const { error: rpcError } = await supabase.rpc("create_journal_entry", {
      p_company_id: companyId,
      p_entry_date: entryDate,
      p_description: description,
      p_lines: payloadLines,
      p_post: opening ? true : postNow,
      p_is_opening: opening,
    });
    setSaving(false);

    if (rpcError) {
      setError(rpcError.message);
      return;
    }
    setStatus(
      opening ? "Asiento de apertura contabilizado." : postNow ? "Asiento contabilizado." : "Borrador guardado.",
    );
    setIsOpening(false);
    setDescription("");
    setLines([emptyLine(), emptyLine()]);
    loadAll();
  }

  async function handlePostDraft(en: EntryRow) {
    setError(null);
    setStatus(null);
    const supabase = createSupabaseBrowserClient();
    const { error: rpcError } = await supabase.rpc("post_journal_entry", { p_entry_id: en.id });
    if (rpcError) {
      setError(rpcError.message);
      return;
    }
    setStatus(`"${en.description}" quedó contabilizado.`);
    loadAll();
  }

  async function handleDeleteDraft(en: EntryRow) {
    if (!window.confirm(`¿Eliminar el borrador "${en.description}"? Esta acción no se puede deshacer.`)) return;
    setError(null);
    setStatus(null);
    const supabase = createSupabaseBrowserClient();
    const { error: rpcError } = await supabase.rpc("delete_draft_entry", { p_entry_id: en.id });
    if (rpcError) {
      setError(rpcError.message);
      return;
    }
    setStatus("Borrador eliminado.");
    loadAll();
  }

  // Anula un asiento creando su inverso; el original queda en el libro, marcado como anulado
  async function handleReverse(en: EntryRow) {
    const ok = window.confirm(
      `¿Anular el asiento "${en.description}"? Se creará un asiento inverso con fecha de hoy. El original queda en el libro.`,
    );
    if (!ok) return;

    setError(null);
    setStatus(null);
    const supabase = createSupabaseBrowserClient();
    const { error: revError } = await supabase.rpc("reverse_journal_entry", {
      p_entry_id: en.id,
      p_date: todayBogota(),
      p_reason: null,
    });
    if (revError) {
      setError(revError.message);
      return;
    }
    setStatus("Asiento anulado con su asiento inverso.");
    loadAll();
  }

  const balanceState = totals.debit === 0 && totals.credit === 0 ? "empty" : totals.balanced ? "ok" : "missing";
  const balanceMessage =
    balanceState === "empty"
      ? "Escribe los valores en la columna de débito o de crédito."
      : balanceState === "ok"
        ? "Cuadra: los débitos y los créditos suman lo mismo."
        : totals.diff > 0
          ? `Faltan ${money.format(totals.diff / 100)} en créditos para que cuadre.`
          : `Faltan ${money.format(-totals.diff / 100)} en débitos para que cuadre.`;

  return (
    <main className="sc-page gap-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="text-3xl">Asientos contables</h1>
          <p className="text-sm text-gray-600">
            Cada operación de la empresa se anota aquí. Toca la <strong>(i)</strong> para ver qué va en cada campo.
          </p>
        </div>
        <div className="flex gap-2">
          <Link href={`/companies/${companyId}/reports`} className="sc-btn">
            Balance y mayor
          </Link>
          <Link href="/dashboard" className="sc-btn">
            Volver
          </Link>
        </div>
      </header>

      {loaded && !canWrite && (
        <p className="sc-alert">
          Tu rol en esta empresa es <strong>Lector</strong>: puedes consultar los asientos, pero no registrarlos ni
          cambiarlos.
        </p>
      )}

      {loaded && canWrite && (
        <section className="flex flex-col gap-4">
          <h2 className="text-xl">Nuevo asiento</h2>

          <details className="sc-guide">
            <summary>¿Cómo se hace un asiento? Guía rápida</summary>
            <div className="sc-guide-body">
              <p>
                Un asiento anota una operación con <strong>al menos dos líneas</strong>: de dónde sale el valor y a
                dónde va. La suma de los <strong>débitos</strong> (columna izquierda) debe ser igual a la de los{" "}
                <strong>créditos</strong> (columna derecha).
              </p>
              <div className="sc-rule">
                <div>
                  <h4>Aumentan con débito</h4>
                  <p>Activos: caja, bancos, clientes, inventario.</p>
                  <p>Gastos y costos.</p>
                </div>
                <div>
                  <h4>Aumentan con crédito</h4>
                  <p>Pasivos: proveedores, impuestos, préstamos.</p>
                  <p>Patrimonio (capital) e ingresos (ventas).</p>
                </div>
              </div>
              <div className="sc-examples">
                {[
                  {
                    title: "Vendiste mercancía de contado por $100.000",
                    rows: [
                      ["Caja", "100.000", "", "entra dinero a la caja"],
                      ["Comercio al por mayor y al por menor (4135)", "", "100.000", "aumentan las ventas"],
                    ],
                  },
                  {
                    title: "Pagaste el internet desde el banco por $150.000",
                    rows: [
                      ["Servicios (5135)", "150.000", "", "aumenta el gasto"],
                      ["Bancos", "", "150.000", "sale dinero del banco"],
                    ],
                  },
                  {
                    title: "Compraste mercancía a crédito por $500.000",
                    rows: [
                      ["Mercancías no fabricadas por la empresa (1435)", "500.000", "", "aumenta el inventario"],
                      ["Proveedores nacionales (2205)", "", "500.000", "aumenta lo que debes"],
                    ],
                  },
                ].map((ex) => (
                  <div key={ex.title} className="sc-example">
                    <p className="sc-example-title">{ex.title}</p>
                    <table>
                      <thead>
                        <tr>
                          <th className="text-left">Cuenta</th>
                          <th className="text-right">Débito</th>
                          <th className="text-right">Crédito</th>
                        </tr>
                      </thead>
                      <tbody>
                        {ex.rows.map(([cuenta, deb, cred, efecto]) => (
                          <tr key={cuenta}>
                            <td>
                              {cuenta}
                              <span className="sc-effect">{efecto}</span>
                            </td>
                            <td className="text-right">{deb}</td>
                            <td className="text-right">{cred}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ))}
              </div>
              <p className="sc-guide-tip">
                ¿Entra o sale dinero de una caja, un banco o una billetera? Es más fácil registrarlo en{" "}
                <Link href={`/companies/${companyId}/treasury`} className="underline">
                  Tesorería
                </Link>
                : el asiento se arma solo. Si la operación lleva IVA, se agrega una línea en IVA por pagar (2408); ante
                la duda, consúltalo con tu contador.
              </p>
            </div>
          </details>

          <form onSubmit={handleSave} className="flex flex-col gap-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1">
                <span className="flex items-center">
                  <label htmlFor="entry-date">Fecha</label>
                  <InfoTip>
                    El día en que ocurrió la operación (la venta, el pago, la compra), no el día en que la registras.
                  </InfoTip>
                </span>
                <input
                  id="entry-date"
                  type="date"
                  required
                  value={entryDate}
                  onChange={(e) => setEntryDate(e.target.value)}
                  className="sc-input"
                />
              </div>
              <div className="flex flex-col gap-1">
                <span className="flex items-center">
                  <label htmlFor="entry-desc">Descripción</label>
                  <InfoTip>
                    Qué pasó, en pocas palabras. Por ejemplo: «Venta a Juan Pérez, factura 001» o «Pago de energía de
                    marzo». Sirve para encontrar el asiento después.
                  </InfoTip>
                </span>
                <input
                  id="entry-desc"
                  required
                  placeholder="Ej.: Venta de contado, factura 001"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="sc-input"
                />
              </div>
            </div>

            <div className="flex flex-col">
              <div className="sc-lines-head grid grid-cols-12 gap-x-2 gap-y-1">
                <span className="col-span-12 flex items-center sm:col-span-6">
                  Cuenta
                  <InfoTip>
                    Dónde se anota el valor: caja, bancos, clientes, ventas, gastos… Están agrupadas por tipo. Debajo
                    de cada línea verás, en palabras, qué le pasa a esa cuenta.
                  </InfoTip>
                </span>
                <span className="col-span-5 flex items-center sm:col-span-2">
                  Débito
                  <InfoTip>
                    Columna izquierda. Aumenta lo que la empresa tiene (caja, bancos, inventario) y lo que gasta.
                    Disminuye lo que debe y lo que gana.
                  </InfoTip>
                </span>
                <span className="col-span-5 flex items-center sm:col-span-2">
                  Crédito
                  <InfoTip>
                    Columna derecha. Aumenta lo que la empresa debe (proveedores, impuestos), el capital de los dueños
                    y lo que gana (ventas). Disminuye lo que tiene.
                  </InfoTip>
                </span>
              </div>

              {lines.map((line, i) => {
                const account = accountById.get(line.accountId);
                const debit = toCents(line.debit);
                const credit = toCents(line.credit);
                const cls = account ? CLASSES[account.code.charAt(0)] : undefined;
                return (
                  <div key={i} className="sc-line">
                    <div className="grid grid-cols-12 items-center gap-2">
                      <select
                        aria-label={`Cuenta de la línea ${i + 1}`}
                        value={line.accountId}
                        onChange={(e) => updateLine(i, { accountId: e.target.value })}
                        className="sc-input col-span-12 sm:col-span-6"
                      >
                        <option value="">Elige una cuenta…</option>
                        {groups.map(([cls, list]) => (
                          <optgroup key={cls} label={CLASSES[cls]?.group ?? `Clase ${cls}`}>
                            {list.map((a) => (
                              <option key={a.id} value={a.id}>
                                {a.name} · {a.code}
                              </option>
                            ))}
                          </optgroup>
                        ))}
                      </select>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        inputMode="decimal"
                        aria-label={`Débito de la línea ${i + 1}`}
                        placeholder="Débito"
                        value={line.debit}
                        onChange={(e) => updateLine(i, { debit: e.target.value, credit: "" })}
                        className="sc-input col-span-5 sm:col-span-2"
                      />
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        inputMode="decimal"
                        aria-label={`Crédito de la línea ${i + 1}`}
                        placeholder="Crédito"
                        value={line.credit}
                        onChange={(e) => updateLine(i, { credit: e.target.value, debit: "" })}
                        className="sc-input col-span-5 sm:col-span-2"
                      />
                      <button
                        type="button"
                        onClick={() => setLines((prev) => prev.filter((_, idx) => idx !== i))}
                        disabled={lines.length <= 2}
                        aria-label={`Quitar la línea ${i + 1}`}
                        className="sc-btn col-span-2 px-0"
                      >
                        <span className="hidden sm:inline">Quitar</span>
                        <span className="sm:hidden" aria-hidden="true">✕</span>
                      </button>
                    </div>
                    {account && (
                      <p className="sc-line-hint">
                        {debit > 0 || credit > 0 ? (
                          <>
                            <strong>
                              {account.name} {effectOf(account.nature, debit > 0 ? "debit" : "credit")}{" "}
                              {money.format((debit || credit) / 100)}
                            </strong>
                            {cls && <> · {cls.short.toLowerCase()}</>}
                          </>
                        ) : (
                          <>
                            {cls?.short ?? "Cuenta"}: con débito {effectOf(account.nature, "debit")}, con crédito{" "}
                            {effectOf(account.nature, "credit")}.
                          </>
                        )}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => setLines((prev) => [...prev, emptyLine()])}
              className="sc-btn w-fit"
            >
              Agregar línea
            </button>

            <div className="sc-balance" data-state={balanceState}>
              <div className="sc-balance-figures">
                <span>
                  Débitos <strong>{money.format(totals.debit / 100)}</strong>
                </span>
                <span>
                  Créditos <strong>{money.format(totals.credit / 100)}</strong>
                </span>
              </div>
              <p className="sc-balance-msg">
                {balanceMessage}
                <InfoTip>
                  Es la regla de la partida doble: todo valor que entra a una cuenta sale de otra. Por eso la suma de
                  los débitos siempre es igual a la de los créditos.
                </InfoTip>
              </p>
              {balanceState === "missing" && (
                <button type="button" onClick={fillDifference} className="sc-btn text-sm">
                  Completar la diferencia
                </button>
              )}
            </div>

            {openingAvailable && (
              <div className="flex items-center">
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={isOpening} onChange={(e) => setIsOpening(e.target.checked)} />
                  Es el asiento de apertura
                </label>
                <InfoTip>
                  Se usa una sola vez, al empezar: carga los saldos con los que la empresa llega a SimplyCount (lo que
                  tiene, lo que debe y su capital). Solo admite cuentas de activo, pasivo y patrimonio, y se
                  contabiliza de inmediato.
                </InfoTip>
              </div>
            )}

            <div className="flex items-center">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={isOpening ? true : postNow}
                  disabled={isOpening}
                  onChange={(e) => setPostNow(e.target.checked)}
                />
                Contabilizar ahora
              </label>
              <InfoTip>
                Contabilizado: queda en firme y aparece en los reportes; ya no se edita, solo se anula. Si lo desmarcas,
                queda como borrador: no afecta los reportes y después lo puedes contabilizar o eliminar.
              </InfoTip>
            </div>

            <button type="submit" disabled={saving} className="sc-btn-primary">
              {saving
                ? "Guardando..."
                : isOpening
                  ? "Contabilizar apertura"
                  : postNow
                    ? "Contabilizar asiento"
                    : "Guardar borrador"}
            </button>
          </form>
        </section>
      )}

      {status && <p className="text-green-700">{status}</p>}
      {error && <p className="text-red-700">{error}</p>}

      <section className="flex flex-col gap-3">
        <h2 className="flex items-center text-xl">
          Asientos registrados
          <InfoTip>
            Contabilizado: está en firme y cuenta en los reportes. Borrador: guardado sin afectar los reportes.
            Anulado: se canceló con un asiento al revés; los dos quedan en el libro para que se vea qué pasó.
          </InfoTip>
        </h2>
        {entries.length > 0 && (
          <DateFilter
            value={selection}
            onChange={setSelection}
            today={today}
            presets={["todo", "mes", "mes-anterior", "anio"]}
            summary={plural(shownEntries.length, "asiento", "asientos")}
            label="Fecha de los asientos"
          />
        )}
        {loaded && entries.length === 0 ? (
          <EmptyState title="Aún no hay asientos">Registra el primero con el formulario de arriba.</EmptyState>
        ) : loaded && shownEntries.length === 0 ? (
          <p className="sc-alert">No hay asientos en estas fechas. Prueba con otro periodo o con «Todo».</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {shownEntries.map((en) => {
              const st = entryStatus(en);
              const sumDebit = en.journal_lines.reduce((s, jl) => s + Number(jl.debit), 0);
              const sumCredit = en.journal_lines.reduce((s, jl) => s + Number(jl.credit), 0);
              return (
                <li key={en.id} className="sc-card">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <span className="font-medium">
                      {longDate.format(new Date(`${en.entry_date}T00:00:00Z`))} · {en.description}
                      {en.is_opening && <span className="sc-tag ml-2">Apertura</span>}
                    </span>
                    <span className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="sc-tag" data-status={st.key}>
                        {st.label}
                      </span>
                      {canWrite && en.status === "draft" && (
                        <>
                          <button type="button" onClick={() => handlePostDraft(en)} className="sc-btn-primary text-sm">
                            Contabilizar
                          </button>
                          <button type="button" onClick={() => handleDeleteDraft(en)} className="sc-btn text-sm">
                            Eliminar
                          </button>
                        </>
                      )}
                      {canWrite &&
                        en.status === "posted" &&
                        !en.is_opening &&
                        !en.reversed_by &&
                        !en.reversal_of && (
                          <button type="button" onClick={() => handleReverse(en)} className="sc-btn text-sm">
                            Anular
                          </button>
                        )}
                    </span>
                  </div>
                  <table className="sc-entry-table mt-2 w-full text-sm">
                    <thead>
                      <tr>
                        <th className="text-left">Cuenta</th>
                        <th className="text-right">Débito</th>
                        <th className="text-right">Crédito</th>
                      </tr>
                    </thead>
                    <tbody>
                      {en.journal_lines.map((jl, idx) => (
                        <tr key={idx}>
                          <td>
                            {jl.accounts?.name}
                            {jl.accounts && <span className="sc-code">{jl.accounts.code}</span>}
                            {jl.accounts && (
                              <span className="sc-effect">
                                {effectOf(jl.accounts.nature, Number(jl.debit) > 0 ? "debit" : "credit")}
                              </span>
                            )}
                          </td>
                          <td className="text-right">{jl.debit > 0 ? money.format(jl.debit) : ""}</td>
                          <td className="text-right">{jl.credit > 0 ? money.format(jl.credit) : ""}</td>
                        </tr>
                      ))}
                      <tr className="sc-total-row">
                        <td>Totales</td>
                        <td className="text-right">{money.format(sumDebit)}</td>
                        <td className="text-right">{money.format(sumCredit)}</td>
                      </tr>
                    </tbody>
                  </table>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </main>
  );
}
