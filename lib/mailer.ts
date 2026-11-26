// Envío de correos transaccionales por SMTP (Brevo).
// Las credenciales van en .env.local (SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM).
// Nunca se suben a Git: .env* está en .gitignore.
import nodemailer from "nodemailer";

function transporter() {
  const host = process.env.SMTP_HOST;
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  if (!host || !user || !pass) {
    throw new Error("Faltan SMTP_HOST, SMTP_USER o SMTP_PASS en .env.local");
  }
  return nodemailer.createTransport({
    host,
    port: Number(process.env.SMTP_PORT ?? 587),
    secure: false,
    auth: { user, pass },
  });
}

const ROLE_NAME = { accountant: "Contador", viewer: "Lector" } as const;

export async function sendMemberEmail(opts: {
  to: string;
  companyName: string;
  role: "accountant" | "viewer";
  inviterEmail: string;
  pending: boolean; // true: la persona aún no tiene cuenta confirmada
}) {
  const appUrl = process.env.APP_URL ?? "http://localhost:3000";
  const roleName = ROLE_NAME[opts.role];
  const action = opts.pending
    ? `Para aceptar, crea tu cuenta o inicia sesión con este mismo correo en ${appUrl}/login. La empresa aparecerá en tu panel cuando confirmes tu correo.`
    : `Ya puedes ingresar a la empresa desde tu panel en ${appUrl}/dashboard.`;

  const text = [
    `Hola,`,
    ``,
    `${opts.inviterEmail} te agregó a la empresa "${opts.companyName}" en SimplyCount con el rol de ${roleName}.`,
    ``,
    action,
    ``,
    `Si no esperabas este correo, puedes ignorarlo.`,
    ``,
    `SimplyCount`,
  ].join("\n");

  await transporter().sendMail({
    from: process.env.SMTP_FROM ?? `SimplyCount <${process.env.SMTP_USER}>`,
    to: opts.to,
    subject: `Acceso a "${opts.companyName}" en SimplyCount`,
    text,
  });
}

// Resumen de una factura de venta para el cliente (no reemplaza la factura electrónica)
export async function sendInvoiceEmail(opts: {
  to: string;
  companyName: string;
  customerName: string;
  number: string;
  issueDate: string;
  dueDate: string;
  total: string;
  toPay: string;
  balance: string;
  lines: { description: string; quantity: string; total: string }[];
}) {
  const text = [
    `Hola, ${opts.customerName}:`,
    ``,
    `${opts.companyName} te comparte el resumen de la factura ${opts.number}.`,
    ``,
    `Fecha: ${opts.issueDate}`,
    `Vence: ${opts.dueDate}`,
    ``,
    ...opts.lines.map((l) => `- ${l.description} × ${l.quantity}: ${l.total}`),
    ``,
    `Total de la factura: ${opts.total}`,
    `Valor a pagar (después de retenciones): ${opts.toPay}`,
    `Saldo pendiente hoy: ${opts.balance}`,
    ``,
    `Este correo es un resumen. La factura electrónica válida es la que recibiste de nuestro sistema de facturación electrónica.`,
    ``,
    opts.companyName,
  ].join("\n");

  await transporter().sendMail({
    from: process.env.SMTP_FROM ?? `SimplyCount <${process.env.SMTP_USER}>`,
    to: opts.to,
    subject: `Factura ${opts.number} de ${opts.companyName}`,
    text,
  });
}

// ¿Hay correo configurado? La tarea diaria solo intenta enviar si lo está.
export function mailerConfigured(): boolean {
  return !!(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
}

// Aviso de la tarea diaria a los administradores de SimplyCount: novedades en las fuentes y
// valores del año que faltan. No cambia nada: los valores se aprueban en la app.
export async function sendTaxWatchEmail(opts: {
  to: string[];
  news: { title: string; url: string | null; source: string }[];
  missing: { year: number; labels: string; urgent: boolean }[];
}) {
  const appUrl = process.env.APP_URL ?? "http://localhost:3000";
  const text = [
    `Hola:`,
    ``,
    ...(opts.missing.length > 0
      ? [
          `Faltan valores tributarios por aprobar:`,
          ...opts.missing.map((m) => `- ${m.year}: ${m.labels}${m.urgent ? " (urgente)" : ""}`),
          `Mientras falten, SimplyCount no liquida nóminas ni guarda facturas con retención de ese año.`,
          ``,
        ]
      : []),
    ...(opts.news.length > 0
      ? [`Novedades en las fuentes que vigilamos:`, ...opts.news.map((n) => `- ${n.title} (${n.source})${n.url ? `\n  ${n.url}` : ""}`), ``]
      : []),
    `Revisa y aprueba los valores en ${appUrl}/admin/parametros`,
    ``,
    `SimplyCount`,
  ].join("\n");
  const subject =
    opts.missing.some((m) => m.urgent)
      ? `SimplyCount: faltan valores tributarios de ${opts.missing.map((m) => m.year).join(" y ")}`
      : `SimplyCount: cambios tributarios por revisar`;
  await transporter().sendMail({
    from: process.env.SMTP_FROM ?? `SimplyCount <${process.env.SMTP_USER}>`,
    to: opts.to,
    subject,
    text,
  });
}
