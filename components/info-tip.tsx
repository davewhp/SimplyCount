"use client";

// Icono (i) con una explicación corta. Se abre al pasar el cursor, con el teclado (foco)
// o tocándolo en el celular; se cierra al tocar fuera o con Escape.
// El globo se ubica solo dentro de la pantalla: centrado sobre la (i) si cabe,
// corrido hacia adentro si no, y debajo si no hay espacio arriba.
import { useEffect, useId, useRef, useState } from "react";

type Pos = { left: number; below: boolean };

// Zona donde el globo se ve completo: la pantalla o, si la (i) está dentro de un contenedor
// que recorta (por ejemplo una tabla con desplazamiento horizontal), ese contenedor.
function visibleArea(el: HTMLElement) {
  const viewport = document.documentElement.clientWidth;
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    const s = getComputedStyle(p);
    if (s.overflowX !== "visible" || s.overflowY !== "visible") {
      const b = p.getBoundingClientRect();
      return { left: Math.max(0, b.left), right: Math.min(viewport, b.right), top: Math.max(0, b.top) };
    }
  }
  return { left: 0, right: viewport, top: 0 };
}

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
    const area = visibleArea(tip);
    const margin = 8;
    pop.style.maxWidth = `${Math.max(180, Math.min(290, area.right - area.left - margin * 2))}px`;
    const r = tip.getBoundingClientRect();
    const width = pop.offsetWidth;
    const height = pop.offsetHeight;
    const ideal = r.left + r.width / 2 - width / 2;
    const left = Math.max(area.left + margin, Math.min(ideal, area.right - margin - width));
    setPos({ left: left - r.left, below: r.top - height - 12 < area.top });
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
