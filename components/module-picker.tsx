"use client";

// Tarjetas para escoger los módulos de la empresa (paso 2 del asistente y Empresa › Tu panel).
// Persona natural: marca lo que quiera. Persona jurídica: lo básico viene incluido y solo apaga lo demás.
import { Icon } from "@/components/icons";
import { MODULES, MODULE_GROUPS, MODULE_KEYS, type ModuleDef, type ModuleKey, type PersonKind } from "@/lib/modules";

export function ModulePicker({
  person,
  value,
  onChange,
  disabled,
}: {
  person: PersonKind;
  value: Set<ModuleKey>;
  onChange: (next: Set<ModuleKey>) => void;
  disabled?: boolean;
}) {
  const toggle = (k: ModuleKey) => {
    const next = new Set(value);
    if (next.has(k)) next.delete(k);
    else next.add(k);
    onChange(next);
  };

  if (person === "juridica") {
    const fixed = MODULES.filter((m) => m.fixed);
    const optional = MODULES.filter((m) => !m.fixed);
    const on = optional.filter((m) => value.has(m.key)).length;
    return (
      <div className="sc-mods">
        <Section title="Incluido en tu empresa" meta={`${fixed.length} módulos`}>
          <div className="sc-mod-grid" data-fixed="">
            {fixed.map((m) => (
              <FixedCard key={m.key} m={m} />
            ))}
          </div>
        </Section>
        <Section title="Puedes apagarlo" meta={`${on} de ${optional.length} encendidos`}>
          <div className="sc-mod-grid">
            {optional.map((m) => (
              <PickCard key={m.key} m={m} on={value.has(m.key)} onToggle={() => toggle(m.key)} disabled={disabled} />
            ))}
          </div>
        </Section>
      </div>
    );
  }

  return (
    <div className="sc-mods">
      <div className="sc-mod-bar">
        <strong>
          Marcaste {value.size} de {MODULES.length}
        </strong>
        <span>
          <button type="button" className="sc-btn sc-btn-sm" disabled={disabled || value.size === MODULES.length} onClick={() => onChange(new Set(MODULE_KEYS))}>
            Marcar todos
          </button>
          <button type="button" className="sc-btn sc-btn-sm" disabled={disabled || value.size === 0} onClick={() => onChange(new Set())}>
            Quitar todos
          </button>
        </span>
      </div>
      {MODULE_GROUPS.map((g) => {
        const items = MODULES.filter((m) => m.group === g.key);
        const marked = items.filter((m) => value.has(m.key)).length;
        return (
          <Section key={g.key} title={g.title} meta={`${marked} de ${items.length} marcados`}>
            <div className="sc-mod-grid">
              {items.map((m) => (
                <PickCard key={m.key} m={m} on={value.has(m.key)} onToggle={() => toggle(m.key)} disabled={disabled} />
              ))}
            </div>
          </Section>
        );
      })}
    </div>
  );
}

function Section({ title, meta, children }: { title: string; meta: string; children: React.ReactNode }) {
  return (
    <div className="sc-mod-section">
      <div className="sc-mod-section-head">
        <h3>{title}</h3>
        <small>{meta}</small>
      </div>
      {children}
    </div>
  );
}

function PickCard({ m, on, onToggle, disabled }: { m: ModuleDef; on: boolean; onToggle: () => void; disabled?: boolean }) {
  return (
    <label className="sc-mod" data-on={on ? "" : undefined}>
      <span className="sc-mod-icon" aria-hidden="true">
        <Icon name={m.icon} size={20} />
      </span>
      <span className="sc-mod-text">
        <strong>{m.name}</strong>
        <small>{m.desc}</small>
        {m.hint && (
          <small className="sc-mod-hint">
            <Icon name="info" size={14} />
            {m.hint}
          </small>
        )}
      </span>
      <input type="checkbox" checked={on} onChange={onToggle} disabled={disabled} />
    </label>
  );
}

function FixedCard({ m }: { m: ModuleDef }) {
  return (
    <div className="sc-mod" data-fixed="">
      <span className="sc-mod-icon" aria-hidden="true">
        <Icon name={m.icon} size={20} />
      </span>
      <span className="sc-mod-text">
        <strong>{m.name}</strong>
        <small>{m.desc}</small>
        <span className="sc-mod-included">
          <Icon name="lock" size={14} stroke={2} />
          Incluido
        </span>
      </span>
      <span className="sc-mod-lock" role="img" aria-label="Incluido">
        <Icon name="lock" size={18} />
      </span>
    </div>
  );
}
