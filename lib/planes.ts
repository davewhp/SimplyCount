// Precios públicos de SimplyCount. Cámbialos solo aquí: la página de inicio y el panel los leen de este archivo.
export const PLAN = {
  annual: 590_000, // suscripción anual (COP), incluye 1 empresa y usuarios ilimitados
  extraCompany: 50_000, // pago único (COP) por cada empresa adicional
  maxCompanies: 3, // empresas por cuenta
} as const;

export const MONTHLY_EQUIVALENT = Math.round(PLAN.annual / 12);
