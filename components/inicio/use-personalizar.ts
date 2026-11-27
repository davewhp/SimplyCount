"use client";

// Entrar y salir del modo «Personalizar»: mientras tanto el menú se recoge a solo íconos para dar espacio,
// y al terminar se guarda lo pendiente. Esc también termina.
import { useCallback, useEffect, useState } from "react";
import { setMenuOrganizing } from "@/components/shell";

export function usePersonalizar(flush: () => Promise<void>) {
  const [editing, setEditing] = useState(false);
  const start = useCallback(() => setEditing(true), []);
  const done = useCallback(() => {
    setEditing(false);
    void flush();
    requestAnimationFrame(() => document.getElementById("sc-personalizar")?.focus());
  }, [flush]);

  useEffect(() => {
    if (!editing) return;
    setMenuOrganizing(true);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") done();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      setMenuOrganizing(false);
    };
  }, [editing, done]);

  return { editing, start, done };
}
