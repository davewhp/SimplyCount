"use client";

// Piezas del panel de inicio: saludo, indicadores del mes, indicadores y eventos próximos.
import Link from "next/link";
import { useState } from "react";
import { Icon, type IconName } from "@/components/icons";

export function greeting() {
  const hour = Number(
    new Date().toLocaleString("en-US", { timeZone: "America/Bogota", hour: "numeric", hour12: false }),
  );
  if (hour < 12) return "Buenos días";
  if (hour < 19) return "Buenas tardes";
  return "Buenas noches";
}

// Encabezado de un panel: título, explicación y, a la derecha, la acción principal
export function PanelHead({ title, subtitle, actions }: { title: React.ReactNode; subtitle: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <header className="sc-panel-header sc-panel-head">
      <div>
        <h1>{title}</h1>
        <p>{subtitle}</p>
      </div>
      {actions && <div className="sc-head-actions">{actions}</div>}
    </header>
  );
}

export function PanelHeader({ name, subtitle, actions }: { name: string; subtitle: string; actions?: React.ReactNode }) {
  return <PanelHead title={`¡${greeting()}, ${name}!`} subtitle={subtitle} actions={actions} />;
}

// Fecha de corte de las cifras, junto a la acción principal
export function DateChip({ children }: { children: React.ReactNode }) {
  return (
    <span className="sc-date-chip">
      <Icon name="calendar" size={16} />
      {children}
    </span>
  );
}

type StatIcon = "calendar" | "people" | "money" | "cost" | "bank" | "up" | "down" | IconName;
export type StatTone = "indigo" | "mint" | "coral" | "lav";

export type StatItem = {
  label: string;
  value: string;
  icon: StatIcon;
  hint?: string;
  tone?: StatTone;
  // Si la nota es una comparación: "good" sube en verde, "bad" en coral
  trend?: "good" | "bad";
  trendIcon?: "up" | "down" | "warn";
};

function statIconName(name: StatIcon): IconName {
  return name === "cost" ? "bars" : name;
}

export function StatCard({ item: it, as: Tag = "div" }: { item: StatItem; as?: "div" | "section" }) {
  return (
    <Tag className="sc-stat" data-tone={it.tone ?? "indigo"} aria-label={Tag === "section" ? it.label : undefined}>
      <span className="sc-stat-icon" aria-hidden="true">
        <Icon name={statIconName(it.icon)} size={22} />
      </span>
      <span className="sc-stat-label">{it.label}</span>
      <span className="sc-stat-value">{it.value}</span>
      {it.hint && (
        <span className="sc-stat-hint" data-trend={it.trend}>
          {it.trendIcon && <Icon name={it.trendIcon} size={14} stroke={2} />}
          {it.hint}
        </span>
      )}
    </Tag>
  );
}

export function SummaryStrip({ items, cols }: { items: StatItem[]; cols?: 3 | 4 }) {
  return (
    <section className="sc-summary" data-cols={cols} aria-label="Resumen">
      {items.map((it) => (
        <StatCard key={it.label} item={it} />
      ))}
    </section>
  );
}

export function IndicatorsCard({ items, title = "Indicadores" }: { items: { label: string; sub: string; value: string }[]; title?: string }) {
  return (
    <section className="sc-panel-card">
      <header className="sc-panel-card-head">
        <div>
          <h3>{title}</h3>
        </div>
      </header>
      <ul className="sc-indicators">
        {items.map((it) => (
          <li key={it.label}>
            <span className="sc-ind-icon" aria-hidden="true">
              <Icon name="money" size={20} />
            </span>
            <span className="sc-ind-text">
              <strong>{it.label}</strong>
              <small>{it.sub}</small>
            </span>
            <span className="sc-ind-value">{it.value}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function EventsCard({
  title = "Eventos próximos",
  events,
  empty,
  max,
}: {
  title?: string;
  events: { key: string; when: string; title: string; detail: string; href?: string; tone?: "warn"; action?: string }[];
  empty: string;
  max?: number; // muestra los primeros y un botón para ver los demás
}) {
  const [all, setAll] = useState(false);
  const shown = max && !all ? events.slice(0, max) : events;
  return (
    <section className="sc-panel-card">
      <header className="sc-panel-card-head">
        <div>
          <h3>{title}</h3>
        </div>
      </header>
      {events.length === 0 ? (
        <p className="text-sm text-gray-600">{empty}</p>
      ) : (
        <ul className="sc-events">
          {shown.map((ev) => (
            <li key={ev.key} data-tone={ev.tone}>
              <span className="sc-ev-icon" aria-hidden="true">
                <Icon name={ev.tone === "warn" ? "alert" : "calendar"} size={19} />
              </span>
              <span className="sc-ev-text">
                <strong>{ev.title}</strong>
                <small>{ev.detail}</small>
                <small className="sc-ev-when">{ev.when}</small>
              </span>
              {ev.href && (
                <Link href={ev.href} className="sc-ev-go" aria-label={`${ev.action ?? "Ir"}: ${ev.title}`}>
                  {ev.action ?? "Ir"}
                </Link>
              )}
            </li>
          ))}
        </ul>
      )}
      {max !== undefined && events.length > max && (
        <button type="button" className="sc-link-btn sc-events-more" aria-expanded={all} onClick={() => setAll((v) => !v)}>
          {all ? "Ver menos" : `Ver ${events.length - max} más`}
        </button>
      )}
    </section>
  );
}
