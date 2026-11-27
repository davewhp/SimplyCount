"use client";

// Inicio a tu medida: la cuadrícula de 12 columnas con los tableros de la persona y el modo «Personalizar»
// (mover arrastrando o con el teclado, cambiar el tamaño desde la esquina o el menú, quitar y agregar).
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@/components/icons";
import {
  agregar,
  cambiar,
  catalogo,
  columnas,
  disponible,
  mismoInicio,
  moverJunto,
  quitar,
  SIZE_LABEL,
  SIZES,
  tablero,
  tamanoPorColumnas,
  type Item,
  type Scope,
  type TableroId,
} from "@/lib/inicio/tableros";
import type { EstadoGuardado } from "@/lib/inicio/use-inicio";
import type { ModuleKey } from "@/lib/modules";

type Props = {
  scope: Scope;
  items: Item[]; // todo lo guardado, también lo de módulos apagados (no se muestra, pero no se pierde)
  on: ReadonlySet<ModuleKey> | null;
  editing: boolean;
  estado: EstadoGuardado;
  porDefecto: Item[];
  onChange: (items: Item[]) => void;
  onDone: () => void;
  onEdit: () => void;
  render: (item: Item) => React.ReactNode;
};

// El contenedor que se desplaza (la ventana o el del contenido)
function scroller(el: HTMLElement | null): HTMLElement | null {
  for (let p = el?.parentElement ?? null; p; p = p.parentElement) {
    const oy = getComputedStyle(p).overflowY;
    if ((oy === "auto" || oy === "scroll") && p.scrollHeight > p.clientHeight) return p;
  }
  return null;
}

export function InicioGrid({ scope, items, on, editing, estado, porDefecto, onChange, onDone, onEdit, render }: Props) {
  const visible = useMemo(() => items.filter((i) => disponible(tablero(i.id), on)), [items, on]);
  const lg = columnas(visible, "lg");
  const md = columnas(visible, "md");
  const sm = columnas(visible, "sm");
  const faltan = catalogo(scope, on).filter((d) => !visible.some((v) => v.id === d.id));

  const [sel, setSel] = useState<TableroId | null>(null);
  const [drag, setDrag] = useState<TableroId | null>(null);
  const [aviso, setAviso] = useState("");
  const [antesDeRestablecer, setAntes] = useState<Item[] | null>(null);
  const [catAbierto, setCatAbierto] = useState(false);
  const selected = editing ? sel : null;
  const esDeSiempre = mismoInicio(visible, porDefecto.filter((i) => disponible(tablero(i.id), on)));

  const gridRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const tiles = useRef(new Map<string, HTMLDivElement>());
  const dragRef = useRef<{ id: TableroId; x: number; y: number } | null>(null);
  const resizeRef = useRef<TableroId | null>(null);
  const scrollTo = useRef<TableroId | null>(null);
  const rects = useRef(new Map<string, { x: number; y: number }>());

  // Cambio hecho por la persona: el «Deshacer» del restablecer deja de aplicar
  function change(next: Item[]) {
    setAntes(null);
    onChange(next);
  }

  // Al empezar a personalizar, el foco va a la barra (el botón «Personalizar» desaparece)
  useEffect(() => {
    if (editing) barRef.current?.focus();
  }, [editing]);

  // Cuando se mueven, los tableros se deslizan a su nuevo lugar (salvo el que se arrastra)
  const orden = visible.map((v) => `${v.id}:${v.size}`).join(",");
  useLayoutEffect(() => {
    const grid = gridRef.current;
    if (!grid) return;
    const g = grid.getBoundingClientRect();
    const quieto = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const next = new Map<string, { x: number; y: number }>();
    tiles.current.forEach((el, id) => {
      const r = el.getBoundingClientRect();
      const pos = { x: r.left - g.left, y: r.top - g.top };
      next.set(id, pos);
      const prev = rects.current.get(id);
      if (!editing || quieto || !prev || id === dragRef.current?.id) return;
      const dx = prev.x - pos.x;
      const dy = prev.y - pos.y;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
      el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "translate(0, 0)" }], { duration: 200, easing: "cubic-bezier(0.2, 0.7, 0.2, 1)" });
    });
    rects.current = next;
    if (scrollTo.current) {
      tiles.current.get(scrollTo.current)?.scrollIntoView({ block: "nearest", behavior: quieto ? "auto" : "smooth" });
      scrollTo.current = null;
    }
  }, [orden, editing]);

  // ¿Sobre qué tablero va el que se arrastra? Se pone antes o después según la mitad en que esté el puntero
  function hitTest(x: number, y: number) {
    const d = dragRef.current;
    const grid = gridRef.current;
    if (!d || !grid) return;
    const gw = grid.getBoundingClientRect().width;
    for (const it of visible) {
      if (it.id === d.id) continue;
      const r = tiles.current.get(it.id)?.getBoundingClientRect();
      if (!r || x < r.left || x > r.right || y < r.top || y > r.bottom) continue;
      const after = r.width > gw * 0.9 ? y > r.top + r.height / 2 : x > r.left + r.width / 2;
      const next = moverJunto(items, d.id, it.id, after);
      if (next.map((i) => i.id).join() !== items.map((i) => i.id).join()) change(next);
      return;
    }
  }
  const hitRef = useRef(hitTest);
  useEffect(() => {
    hitRef.current = hitTest;
  });

  // Al arrastrar cerca del borde de la pantalla, la página se desplaza sola
  useEffect(() => {
    if (!drag) return;
    const box = scroller(gridRef.current);
    let raf = 0;
    const tick = () => {
      const d = dragRef.current;
      if (d) {
        const top = box ? box.getBoundingClientRect().top : 0;
        const bottom = box ? box.getBoundingClientRect().bottom : window.innerHeight;
        const edge = 72;
        const dy = d.y < top + edge ? -Math.ceil((top + edge - d.y) / 5) : d.y > bottom - edge ? Math.ceil((d.y - (bottom - edge)) / 5) : 0;
        if (dy !== 0) {
          if (box) box.scrollBy(0, dy);
          else window.scrollBy(0, dy);
          hitRef.current(d.x, d.y);
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [drag]);

  function endDrag() {
    dragRef.current = null;
    setDrag(null);
  }

  function moveBy(id: TableroId, key: string) {
    const k = visible.findIndex((v) => v.id === id);
    const target =
      key === "ArrowLeft" || key === "ArrowUp" ? visible[k - 1] : key === "ArrowRight" || key === "ArrowDown" ? visible[k + 1] : key === "Home" ? visible[0] : visible[visible.length - 1];
    if (!target || target.id === id) return;
    const after = key === "ArrowRight" || key === "ArrowDown" || key === "End";
    const next = moverJunto(items, id, target.id, after);
    change(next);
    const pos = next.filter((i) => disponible(tablero(i.id), on)).findIndex((i) => i.id === id) + 1;
    setAviso(`${tablero(id).title}: posición ${pos} de ${visible.length}`);
  }

  function add(id: TableroId) {
    change(agregar(items, id));
    setSel(id);
    scrollTo.current = id;
    setAviso(`${tablero(id).title} quedó al final de tu Inicio`);
  }

  function remove(id: TableroId) {
    const k = visible.findIndex((v) => v.id === id);
    change(quitar(items, id));
    setAviso(`${tablero(id).title} salió de tu Inicio; lo puedes volver a agregar`);
    const next = visible[k + 1] ?? visible[k - 1];
    if (next) requestAnimationFrame(() => tiles.current.get(next.id)?.querySelector<HTMLButtonElement>(".sc-tile-grip")?.focus());
  }

  function restablecer() {
    setAntes(items);
    onChange(porDefecto.map((i) => ({ ...i })));
    setSel(null);
    setAviso("Volviste al Inicio de siempre");
  }

  function deshacer() {
    if (antesDeRestablecer) onChange(antesDeRestablecer);
    setAntes(null);
    setAviso("Recuperaste tu Inicio");
  }

  function startResize(e: React.PointerEvent<HTMLSpanElement>, id: TableroId) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    resizeRef.current = id;
    setSel(id);
  }

  function moveResize(e: React.PointerEvent<HTMLSpanElement>) {
    const id = resizeRef.current;
    const grid = gridRef.current;
    const tile = id ? tiles.current.get(id) : null;
    if (!id || !grid || !tile) return;
    const g = grid.getBoundingClientRect();
    const t = tile.getBoundingClientRect();
    const gap = parseFloat(getComputedStyle(grid).columnGap) || 0;
    const col = (g.width - 11 * gap) / 12;
    const size = tamanoPorColumnas((e.clientX - t.left + gap) / (col + gap));
    const cur = items.find((i) => i.id === id);
    if (cur && cur.size !== size) change(cambiar(items, id, { size }));
  }

  const estadoTexto = estado === "guardando" ? "Guardando…" : estado === "error" ? "No se pudo guardar; lo intento de nuevo con el próximo cambio" : "Se guarda solo";

  return (
    <div className="sc-home" data-editing={editing || undefined}>
      {editing && (
        <div ref={barRef} tabIndex={-1} className="sc-editbar" role="region" aria-label="Personalizando tu Inicio">
          <span className="sc-editbar-icon" aria-hidden="true">
            <Icon name="grid" size={18} />
          </span>
          <p>
            <strong>Personalizando tu Inicio.</strong> <span className="sc-editbar-wide">Arrastra desde ⠿ para mover; la esquina cambia el tamaño.</span>
            <span className="sc-editbar-narrow">Arrastra desde ⠿ para mover.</span>
            <small data-tone={estado === "error" ? "warn" : undefined}>{estadoTexto}</small>
          </p>
          <div className="sc-editbar-actions">
            {antesDeRestablecer ? (
              <button type="button" className="sc-editbar-ghost" onClick={deshacer}>
                Deshacer
              </button>
            ) : (
              <button type="button" className="sc-editbar-ghost" onClick={restablecer} disabled={esDeSiempre} title="Volver al Inicio de siempre">
                Restablecer
              </button>
            )}
            <button type="button" className="sc-editbar-done" onClick={onDone}>
              Listo
            </button>
          </div>
        </div>
      )}

      <div className="sc-home-body">
        <div
          ref={gridRef}
          className="sc-home-grid"
          onPointerDown={(e) => {
            if (editing && e.target === e.currentTarget) setSel(null);
          }}
        >
          {visible.map((it, k) => {
            const def = tablero(it.id);
            const style = { "--sm": sm[k], "--md": md[k], "--lg": lg[k] } as React.CSSProperties;
            return (
              <div
                key={it.id}
                ref={(el) => {
                  if (el) tiles.current.set(it.id, el);
                  return () => {
                    tiles.current.delete(it.id);
                  };
                }}
                className="sc-tile"
                style={style}
                data-id={it.id}
                data-size={it.size}
                data-selected={selected === it.id || undefined}
                data-dragging={drag === it.id || undefined}
                onClick={editing ? () => setSel(it.id) : undefined}
              >
                {editing && (
                  <div className="sc-tile-tools">
                    <button
                      type="button"
                      className="sc-tile-grip"
                      aria-label={`Mover ${def.title} (posición ${k + 1} de ${visible.length}; usa las flechas)`}
                      aria-describedby="sc-home-ayuda"
                      onPointerDown={(e) => {
                        if (e.button !== 0) return;
                        e.preventDefault();
                        e.currentTarget.setPointerCapture(e.pointerId);
                        dragRef.current = { id: it.id, x: e.clientX, y: e.clientY };
                        setDrag(it.id);
                        setSel(it.id);
                      }}
                      onPointerMove={(e) => {
                        const d = dragRef.current;
                        if (!d) return;
                        d.x = e.clientX;
                        d.y = e.clientY;
                        hitTest(e.clientX, e.clientY);
                      }}
                      onPointerUp={endDrag}
                      onPointerCancel={endDrag}
                      onLostPointerCapture={endDrag}
                      onFocus={() => setSel(it.id)}
                      onKeyDown={(e) => {
                        if (!["ArrowLeft", "ArrowUp", "ArrowRight", "ArrowDown", "Home", "End"].includes(e.key)) return;
                        e.preventDefault();
                        moveBy(it.id, e.key);
                      }}
                    >
                      <Icon name="grip" size={18} stroke={3} />
                    </button>
                    <button type="button" className="sc-tile-x" aria-label={`Quitar ${def.title}`} onClick={() => remove(it.id)}>
                      <Icon name="x" size={15} stroke={2} />
                    </button>
                  </div>
                )}
                {selected === it.id && (
                  <div className="sc-seg sc-tile-size" role="group" aria-label={`Tamaño de ${def.title}`}>
                    {SIZES.map((s) => (
                      <button key={s} type="button" aria-pressed={it.size === s} onClick={() => change(cambiar(items, it.id, { size: s }))}>
                        {SIZE_LABEL[s]}
                      </button>
                    ))}
                  </div>
                )}
                <div className="sc-tile-body" inert={editing || undefined}>
                  {render(it)}
                </div>
                {editing && (
                  <span
                    className="sc-tile-resize"
                    aria-hidden="true"
                    title="Arrastra para cambiar el tamaño"
                    onPointerDown={(e) => startResize(e, it.id)}
                    onPointerMove={moveResize}
                    onPointerUp={() => {
                      resizeRef.current = null;
                    }}
                    onPointerCancel={() => {
                      resizeRef.current = null;
                    }}
                  />
                )}
              </div>
            );
          })}
          {visible.length === 0 && (
            <div className="sc-home-empty">
              <Icon name="grid" size={22} />
              <p>
                <strong>Tu Inicio está vacío.</strong>
                {editing ? " Agrega tableros desde la lista." : " Personalízalo para escoger qué ver."}
              </p>
              {!editing && (
                <button type="button" className="sc-btn" onClick={onEdit}>
                  Personalizar
                </button>
              )}
            </div>
          )}
        </div>

        {editing && (
          <aside className="sc-home-catalog" aria-label="Agregar tableros" data-open={catAbierto || undefined}>
            <button type="button" className="sc-home-catalog-toggle" aria-expanded={catAbierto} onClick={() => setCatAbierto((v) => !v)}>
              <span>Agregar tableros</span>
              <span className="sc-home-catalog-count">{faltan.length}</span>
              <Icon name="plus" size={16} />
            </button>
            <p className="sc-home-catalog-title">Agregar tableros</p>
            {faltan.length === 0 ? (
              <p className="sc-home-catalog-empty">Ya tienes todos los tableros en tu Inicio.</p>
            ) : (
              <ul>
                {faltan.map((d) => (
                  <li key={d.id}>
                    <button type="button" onClick={() => add(d.id)} aria-label={`Agregar ${d.title}`}>
                      <span className="sc-cat-icon" aria-hidden="true">
                        <Icon name={d.icon} size={16} />
                      </span>
                      <span className="sc-cat-text">
                        <strong>{d.title}</strong>
                        <small>{d.desc}</small>
                      </span>
                      <span className="sc-cat-plus" aria-hidden="true">
                        <Icon name="plus" size={14} stroke={2.2} />
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </aside>
        )}
      </div>
      <p id="sc-home-ayuda" className="sr-only">
        Con el botón de mover enfocado, las flechas lo llevan antes o después; Inicio y Fin, al principio o al final.
      </p>
      <p className="sr-only" aria-live="polite">
        {aviso}
      </p>
    </div>
  );
}
