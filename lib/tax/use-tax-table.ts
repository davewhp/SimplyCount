"use client";

// Parámetros tributarios vigentes para los componentes del navegador. Se leen una vez y se
// reutilizan unos minutos entre pantallas; mientras cargan, `table` es null.
import { useEffect, useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import { loadTaxTable } from "./load";
import type { TaxTable } from "./params";

const TTL_MS = 10 * 60 * 1000;
let cached: { at: number; promise: Promise<TaxTable> } | null = null;

function fetchTable(): Promise<TaxTable> {
  if (cached && Date.now() - cached.at < TTL_MS) return cached.promise;
  const promise = loadTaxTable(createSupabaseBrowserClient()).then(({ table, error }) => {
    if (!table) throw new Error(error ?? "No se pudieron leer los parámetros tributarios");
    return table;
  });
  cached = { at: Date.now(), promise };
  promise.catch(() => {
    cached = null;
  });
  return promise;
}

// Después de aprobar o anular un valor, para que las pantallas lo lean de nuevo
export function forgetTaxTable() {
  cached = null;
}

export function useTaxTable(): { table: TaxTable | null; error: string | null } {
  const [state, setState] = useState<{ table: TaxTable | null; error: string | null }>({ table: null, error: null });
  useEffect(() => {
    let active = true;
    fetchTable().then(
      (table) => {
        if (active) setState({ table, error: null });
      },
      (e: Error) => {
        if (active) setState({ table: null, error: e.message });
      },
    );
    return () => {
      active = false;
    };
  }, []);
  return state;
}
