// Textos de la cuenta personal: de dónde vienen los ingresos sin factura y con qué se soportan, y
// las categorías de las compras.
import type { Category } from "./einvoice";

export type Origin = "salario" | "honorarios" | "arriendo" | "pension" | "rendimientos" | "dividendos" | "otro";

export const ORIGINS: Record<
  Origin,
  { label: string; payer: string; example: string; support: string; missing: string; hint: string }
> = {
  salario: {
    label: "Salario",
    payer: "Empresa que te paga",
    example: "Comercializadora del Caribe S.A.S.",
    support: "Certificado 220",
    missing: "Falta el certificado 220",
    hint: "El salario no lleva factura: se soporta con el certificado de ingresos y retenciones que entrega la empresa (formulario 220).",
  },
  honorarios: {
    label: "Honorarios o servicios",
    payer: "Quién te paga",
    example: "Cliente o empresa",
    support: "Cuentas de cobro",
    missing: "Faltan las cuentas de cobro",
    hint: "Si no facturas, cada pago se soporta con tu cuenta de cobro y el certificado de retenciones que te da quien te paga.",
  },
  arriendo: {
    label: "Arriendo",
    payer: "Inmueble o inquilino",
    example: "Apartamento · 8 meses",
    support: "Contrato",
    missing: "Falta el contrato",
    hint: "Lo que recibes cada mes se soporta con el contrato de arrendamiento.",
  },
  pension: {
    label: "Pensión",
    payer: "Fondo o entidad que te la paga",
    example: "Colpensiones",
    support: "Certificado de la pensión",
    missing: "Falta el certificado",
    hint: "Pídele el certificado de ingresos al fondo o a la entidad que te paga la pensión.",
  },
  rendimientos: {
    label: "Intereses y rendimientos",
    payer: "Banco o entidad",
    example: "CDT, cuenta de ahorros o fondo",
    support: "Certificado del banco",
    missing: "Falta el certificado",
    hint: "El banco te entrega el certificado tributario con los intereses y rendimientos del año.",
  },
  dividendos: {
    label: "Dividendos",
    payer: "Sociedad que te los paga",
    example: "Empresa de la que eres socio",
    support: "Certificado de dividendos",
    missing: "Falta el certificado",
    hint: "La sociedad te entrega el certificado de dividendos y participaciones.",
  },
  otro: {
    label: "Otro ingreso",
    payer: "De quién",
    example: "Descripción corta",
    support: "Soporte",
    missing: "Falta el soporte",
    hint: "Guarda el documento que pruebe el ingreso.",
  },
};

export const ORIGIN_KEYS = Object.keys(ORIGINS) as Origin[];

export const CATEGORIES: Record<Category, string> = {
  alimentacion: "Alimentación",
  salud: "Salud",
  educacion: "Educación",
  vivienda: "Vivienda",
  servicios: "Servicios públicos",
  transporte: "Transporte",
  vestuario: "Vestuario",
  tecnologia: "Tecnología",
  entretenimiento: "Entretenimiento",
  otros: "Otros",
};

export const CATEGORY_KEYS = Object.keys(CATEGORIES) as Category[];

export const DOC_TYPES: Record<string, string> = {
  factura: "Factura",
  nota_credito: "Nota crédito",
  nota_debito: "Nota débito",
  documento_soporte: "Documento soporte",
};
