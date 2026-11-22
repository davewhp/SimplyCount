"use client";

// Ventana modal: usa el <dialog> del navegador, que atrapa el foco, cierra con Escape
// y deja el resto de la página inactiva mientras está abierta.
import { useEffect, useId, useRef } from "react";
import { Icon, type IconName } from "@/components/icons";

export default function Dialog({
  open,
  onClose,
  title,
  subtitle,
  icon,
  children,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: React.ReactNode;
  icon?: IconName;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  return (
    <dialog ref={ref} className="sc-dialog" aria-labelledby={id} onClose={onClose}>
      {open && (
        <div className="sc-dialog-body">
          <header className="sc-dialog-head">
            <div>
              <h2 id={id}>
                {icon && <Icon name={icon} size={20} />}
                {title}
              </h2>
              {subtitle && <p>{subtitle}</p>}
            </div>
            <button type="button" className="sc-btn text-sm" aria-label="Cerrar" onClick={onClose}>
              <Icon name="x" size={16} />
            </button>
          </header>
          {children}
          {footer && <footer className="sc-dialog-foot">{footer}</footer>}
        </div>
      )}
    </dialog>
  );
}
