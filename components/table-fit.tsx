"use client";

// Mide cada caja de tabla (.sc-table-box): si la tabla cabe, marca data-fits y el encabezado queda fijo al bajar
// la página; si no cabe, la caja deja correr la tabla de lado (nunca se recorta información).
// Solo toca cajas que React ya hidrató: así la marca no choca con el HTML que llegó del servidor.
import { useEffect } from "react";

const hydrated = (el: Element) => Object.keys(el).some((k) => k.startsWith("__reactFiber$"));

export default function TableFit() {
  useEffect(() => {
    let frame = 0;
    const seen = new WeakSet<Element>();
    const check = (box: Element) => {
      const table = box.querySelector(":scope > table");
      if (!table || !hydrated(box)) return;
      const fits = (table as HTMLElement).offsetWidth <= (box as HTMLElement).clientWidth + 1;
      box.toggleAttribute("data-fits", fits);
    };
    const ro = new ResizeObserver((entries) => {
      for (const e of entries) {
        const box = e.target.classList.contains("sc-table-box") ? e.target : e.target.parentElement;
        if (box) check(box);
      }
    });
    const scan = () => {
      frame = 0;
      document.querySelectorAll(".sc-table-box").forEach((box) => {
        const table = box.querySelector(":scope > table");
        if (!hydrated(box)) return;
        if (!seen.has(box)) {
          seen.add(box);
          ro.observe(box);
          if (table) ro.observe(table);
        }
        check(box);
      });
    };
    const mo = new MutationObserver(() => {
      if (!frame) frame = requestAnimationFrame(scan);
    });
    mo.observe(document.body, { childList: true, subtree: true });
    // La página puede terminar de hidratarse un poco después del marco: se vuelve a medir
    const timers = [0, 250, 1000, 2500].map((ms) => window.setTimeout(scan, ms));
    return () => {
      mo.disconnect();
      ro.disconnect();
      timers.forEach((t) => window.clearTimeout(t));
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);
  return null;
}
