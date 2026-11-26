// Lee los parámetros tributarios vigentes de la base. Sirve en el navegador y en el servidor.
import type { SupabaseClient } from "@supabase/supabase-js";
import { toTaxTable, type TaxRowInput, type TaxTable } from "./params";

export async function loadTaxTable(supabase: SupabaseClient): Promise<{ table: TaxTable | null; error: string | null }> {
  const { data, error } = await supabase
    .from("tax_parameters")
    .select("key, valid_from, valid_to, value, status")
    .eq("status", "vigente");
  if (error) return { table: null, error: `No se pudieron leer los parámetros tributarios: ${error.message}` };
  return { table: toTaxTable((data ?? []) as TaxRowInput[]), error: null };
}
