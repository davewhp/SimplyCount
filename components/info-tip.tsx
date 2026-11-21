"use client";

// Icono (i) con una explicación corta. Se abre al pasar el cursor, con el teclado (foco)
// o tocándolo en el celular; se cierra al tocar fuera o con Escape.
// El globo se ubica solo dentro de la pantalla: centrado sobre la (i) si cabe,
// corrido hacia adentro si no, y debajo si no hay espacio arriba.
import { useEffect, useId, useRef, useState } from "react";

type Pos = { left: number; below: boolean };

export default function InfoTip({
  children,
  label = "Ver explicación",
}: {
  children: React.ReactNode;
  label?: string;
}) {
  const id = useId();
  const ref = useRef<HTMLSpanElement>(null);
  const popRef = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<Pos | null>(null);

  function place() {
    const tip = ref.current;
    const pop = popRef.current;
    if (!tip || !pop) return;
    const r = tip.getBoundingClientRect();
    const width = pop.offsetWidth;
    const height = pop.offsetHeight;
    const viewport = document.documentElement.clientWidth;
    const margin = 8;
    const ideal = r.left + r.width / 2 - width / 2;
    const left = Math.max(margin, Math.min(ideal, viewport - margin - width));
    setPos({ left: left - r.left, below: r.top - height - 12 < 0 });
  }

  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: PointerEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  return (
    <span
      ref={ref}
      className="sc-tip"
      data-open={open ? "" : undefined}
      data-below={pos?.below ? "" : undefined}
      onMouseEnter={place}
      onFocus={place}
    >
      <button
        type="button"
        className="sc-tip-btn"
        aria-label={label}
        aria-describedby={id}
        aria-expanded={open}
        onClick={() => {
          place();
          setOpen((v) => !v);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") setOpen(false);
        }}
      >
        i
      </button>
      <span
        ref={popRef}
        role="tooltip"
        id={id}
        className="sc-tip-pop"
        style={pos ? { left: `${pos.left}px` } : undefined}
      >
        {children}
      </span>
    </span>
  );
}
