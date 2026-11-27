"use client";

// El Inicio guardado de la persona en esta empresa: se lee al entrar y se guarda solo, poco después de cada
// cambio. Si queda igual al Inicio de siempre, se borra la fila (así le llegan las mejoras del Inicio de siempre).
import { useCallback, useEffect, useRef, useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import { inicioDeSiempre, leerLayout, mismoInicio, paraGuardar, type Item, type Scope } from "./tableros";

export type EstadoGuardado = "listo" | "guardando" | "error";

// inicial: la columna layout ya leída (null si la persona no tiene Inicio guardado); sin ella, se lee aquí
export function useInicioGuardado(companyId: string, scope: Scope | null, inicial?: unknown) {
  const [items, setItemsState] = useState<Item[] | null>(() =>
    scope && inicial !== undefined ? (leerLayout(inicial, scope) ?? inicioDeSiempre(scope)) : null,
  );
  const precargado = inicial !== undefined;
  const [estado, setEstado] = useState<EstadoGuardado>("listo");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const porGuardar = useRef<Item[] | null>(null);
  const cadena = useRef<Promise<void>>(Promise.resolve());
  const uid = useRef<string | null>(null);

  useEffect(() => {
    if (!scope || precargado) return;
    let active = true;
    const sb = createSupabaseBrowserClient();
    sb.from("home_layouts")
      .select("layout")
      .eq("company_id", companyId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!active) return;
        const saved = error ? null : leerLayout((data as { layout?: unknown } | null)?.layout, scope);
        setItemsState(saved ?? inicioDeSiempre(scope));
      });
    return () => {
      active = false;
    };
  }, [companyId, scope, precargado]);

  // Guarda lo último que haya; los guardados van en fila para que nunca gane uno viejo
  const guardar = useCallback(() => {
    cadena.current = cadena.current.then(async () => {
      const next = porGuardar.current;
      if (!next || !scope) return;
      porGuardar.current = null;
      setEstado("guardando");
      const sb = createSupabaseBrowserClient();
      if (!uid.current) uid.current = (await sb.auth.getUser()).data.user?.id ?? null;
      if (!uid.current) {
        setEstado("error");
        return;
      }
      const { error } = mismoInicio(next, inicioDeSiempre(scope))
        ? await sb.from("home_layouts").delete().eq("company_id", companyId).eq("user_id", uid.current)
        : await sb.from("home_layouts").upsert({ company_id: companyId, user_id: uid.current, layout: paraGuardar(next) }, { onConflict: "company_id,user_id" });
      if (error) {
        porGuardar.current ??= next;
        setEstado("error");
        return;
      }
      if (!porGuardar.current) setEstado("listo");
    });
    return cadena.current;
  }, [companyId, scope]);

  const setItems = useCallback(
    (next: Item[]) => {
      setItemsState(next);
      porGuardar.current = next;
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        timer.current = null;
        void guardar();
      }, 500);
    },
    [guardar],
  );

  // Guarda ya (al terminar de personalizar)
  const flush = useCallback(() => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    return guardar();
  }, [guardar]);

  // Si la persona se va de la página antes de que se guarde, se guarda igual
  useEffect(() => {
    const pending = timer;
    return () => {
      if (pending.current) {
        clearTimeout(pending.current);
        pending.current = null;
        void guardar();
      }
    };
  }, [guardar]);

  return { items, setItems, flush, estado };
}
