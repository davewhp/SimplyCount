// Piezas del panel de inicio: saludo, franja de resumen, indicadores y eventos próximos.
import Link from "next/link";

export function greeting() {
  const hour = Number(
    new Date().toLocaleString("en-US", { timeZone: "America/Bogota", hour: "numeric", hour12: false }),
  );
  if (hour < 12) return "Buenos días";
  if (hour < 19) return "Buenas tardes";
  return "Buenas noches";
}

export function PanelHeader({ name, subtitle }: { name: string; subtitle: string }) {
  return (
    <header className="sc-panel-header">
      <h1>
        ¡{greeting()}, {name}!
      </h1>
      <p>{subtitle}</p>
    </header>
  );
}

type Icon = "calendar" | "people" | "money" | "cost" | "bank" | "up" | "down";

function StatIcon({ name }: { name: Icon }) {
  const paths: Record<Icon, string> = {
    calendar: "M7 3v3M17 3v3M4 9h16M5 5h14v15H5z",
    people: "M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 20c.6-3 3-5 6-5s5.4 2 6 5M17 11a2.5 2.5 0 1 0 0-5M21 19c-.4-2.3-1.9-3.9-4-4.5",
    money: "M12 3v18M16.5 7.5c-.7-1.2-2.4-2-4.5-2-2.5 0-4.5 1.3-4.5 3.2 0 4.6 9 2.6 9 7.1 0 1.9-2 3.2-4.5 3.2-2.1 0-3.8-.8-4.5-2",
    cost: "M4 19h16M6 16V9M10 16V5M14 16v-6M18 16v-9",
    bank: "M3 9l9-5 9 5M5 10v7M9.5 10v7M14.5 10v7M19 10v7M3 20h18",
    up: "M12 19V5M6 11l6-6 6 6",
    down: "M12 5v14M6 13l6 6 6-6",
  };
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
      <path d={paths[name]} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function SummaryStrip({
  items,
  action,
}: {
  items: { label: string; value: string; icon: Icon; hint?: string }[];
  action?: { label: string; href: string };
}) {
  return (
    <section className="sc-summary" aria-label="Resumen">
      {items.map((it) => (
        <div key={it.label} className="sc-stat">
          <span className="sc-stat-label">
            <StatIcon name={it.icon} />
            {it.label}
          </span>
          <span className="sc-stat-value">{it.value}</span>
          {it.hint && <span className="sc-stat-hint">{it.hint}</span>}
        </div>
      ))}
      {action && (
        <Link href={action.href} className="sc-btn-primary sc-summary-action">
          {action.label}
        </Link>
      )}
    </section>
  );
}

export function IndicatorsCard({ items }: { items: { label: string; sub: string; value: string }[] }) {
  return (
    <section className="sc-panel-card">
      <header className="sc-panel-card-head">
        <div>
          <h3>Indicadores</h3>
        </div>
      </header>
      <ul className="sc-indicators">
        {items.map((it) => (
          <li key={it.label}>
            <span className="sc-ind-icon" aria-hidden="true">
              <StatIcon name="money" />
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
}: {
  title?: string;
  events: { key: string; when: string; title: string; detail: string; href?: string; tone?: "warn"; action?: string }[];
  empty: string;
}) {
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
          {events.map((ev) => (
            <li key={ev.key} data-tone={ev.tone}>
              <span className="sc-ev-icon" aria-hidden="true">
                <StatIcon name="calendar" />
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
    </section>
  );
}
