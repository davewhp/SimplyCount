"use client";

// Datos de la cuenta personal para un año: perfil (RUT e IVA), ingresos sin factura, facturas
// electrónicas y lo que la persona indicó para la renta.
import { useCallback, useEffect, useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import type { Origin } from "./catalog";
import type { Category, DocType } from "./einvoice";

export type PersonalProfile = { has_rut: boolean | null; iva_responsible: boolean | null };
export type PersonalIncome = { id: string; year: number; origin: Origin; payer: string; amount: number; has_support: boolean; note: string | null };
export type StoredKind = "ingreso" | "compra" | "revisar" | "descartada";
export type PersonalInvoice = {
  id: string;
  cufe: string;
  doc_type: DocType;
  kind: StoredKind;
  number: string | null;
  issue_date: string;
  issuer_id: string | null;
  issuer_name: string | null;
  customer_id: string | null;
  customer_name: string | null;
  currency: string;
  subtotal: number;
  taxes: number;
  total: number;
  category: Category;
  description: string | null;
  file_name: string | null;
};
export type RentaInputs = { patrimonio_bruto: number | null; consignaciones: number | null; consumos_tarjeta: number | null };
export type PersonalData = {
  company: { name: string; nit: string };
  role: string | null;
  profile: PersonalProfile;
  incomes: PersonalIncome[];
  invoices: PersonalInvoice[];
  inputs: RentaInputs;
};

export const INVOICE_COLUMNS =
  "id, cufe, doc_type, kind, number, issue_date, issuer_id, issuer_name, customer_id, customer_name, currency, subtotal, taxes, total, category, description, file_name";

const numOrNull = (v: unknown) => (v === null || v === undefined ? null : Number(v));

export function usePersonal(companyId: string, year: number) {
  const [state, setState] = useState<{ key: string; data: PersonalData } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((n) => n + 1), []);
  const key = `${companyId}:${year}`;

  useEffect(() => {
    let active = true;
    (async () => {
      const supabase = createSupabaseBrowserClient();
      const { data: userData } = await supabase.auth.getUser();
      const [comp, mem, prof, inc, inv, inp] = await Promise.all([
        supabase.from("companies").select("name, nit").eq("id", companyId).single(),
        supabase.from("memberships").select("role").eq("company_id", companyId).eq("user_id", userData.user?.id ?? "").maybeSingle(),
        supabase.from("personal_profiles").select("has_rut, iva_responsible").eq("company_id", companyId).maybeSingle(),
        supabase
          .from("personal_incomes")
          .select("id, year, origin, payer, amount, has_support, note")
          .eq("company_id", companyId)
          .eq("year", year)
          .order("amount", { ascending: false }),
        supabase
          .from("personal_invoices")
          .select(INVOICE_COLUMNS)
          .eq("company_id", companyId)
          .gte("issue_date", `${year}-01-01`)
          .lte("issue_date", `${year}-12-31`)
          .order("issue_date", { ascending: false }),
        supabase.from("personal_renta_inputs").select("patrimonio_bruto, consignaciones, consumos_tarjeta").eq("company_id", companyId).eq("year", year).maybeSingle(),
      ]);
      if (!active) return;
      const failed = comp.error ?? prof.error ?? inc.error ?? inv.error ?? inp.error;
      if (failed) {
        setError(failed.message);
        return;
      }
      setError(null);
      const p = prof.data as PersonalProfile | null;
      const i = inp.data as Record<string, unknown> | null;
      setState({
        key: `${companyId}:${year}`,
        data: {
          company: comp.data as { name: string; nit: string },
          role: (mem.data?.role as string | undefined) ?? null,
          profile: { has_rut: p?.has_rut ?? null, iva_responsible: p?.iva_responsible ?? null },
          incomes: ((inc.data ?? []) as PersonalIncome[]).map((r) => ({ ...r, amount: Number(r.amount) })),
          invoices: ((inv.data ?? []) as PersonalInvoice[]).map((r) => ({ ...r, subtotal: Number(r.subtotal), taxes: Number(r.taxes), total: Number(r.total) })),
          inputs: {
            patrimonio_bruto: numOrNull(i?.patrimonio_bruto),
            consignaciones: numOrNull(i?.consignaciones),
            consumos_tarjeta: numOrNull(i?.consumos_tarjeta),
          },
        },
      });
    })();
    return () => {
      active = false;
    };
  }, [companyId, year, tick]);

  // Solo los datos del año pedido: al cambiar de año se muestra «Cargando…»; al recargar el mismo año,
  // los datos anteriores siguen en pantalla hasta que llegan los nuevos
  return { data: state && state.key === key ? state.data : null, error, reload };
}

// Años que se pueden revisar: el que corre y los dos anteriores
export function yearOptions(today: string): number[] {
  const y = Number(today.slice(0, 4));
  return [y, y - 1, y - 2];
}
