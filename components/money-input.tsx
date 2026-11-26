"use client";

// Campo para escribir pesos enteros: muestra los puntos de mil mientras se escribe («62.400.000»)
// y entrega el número, o null si está vacío.
export function parsePesos(text: string): number | null {
  const digits = text.replace(/\D/g, "").slice(0, 14);
  return digits ? Number(digits) : null;
}

export default function MoneyInput({
  value,
  onChange,
  id,
  required,
  placeholder = "0",
  ariaDescribedBy,
}: {
  value: number | null;
  onChange: (v: number | null) => void;
  id?: string;
  required?: boolean;
  placeholder?: string;
  ariaDescribedBy?: string;
}) {
  return (
    <span className="sc-money-input">
      <span aria-hidden="true">$</span>
      <input
        id={id}
        className="sc-input"
        inputMode="numeric"
        autoComplete="off"
        required={required}
        placeholder={placeholder}
        aria-describedby={ariaDescribedBy}
        value={value === null ? "" : value.toLocaleString("es-CO")}
        onChange={(e) => onChange(parsePesos(e.target.value))}
      />
    </span>
  );
}
