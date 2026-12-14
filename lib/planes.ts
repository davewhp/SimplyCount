// Precios públicos de SimplyCount (COP al mes, antes de IVA). Son los mismos de la tabla simply_planes
// (migración 0033) y de la página de precios de EcoSimply, donde se crea la cuenta y se elige el plan.
export const PRECIOS_URL = "https://ecosimply.vercel.app/precios";
export const cuentaUrl = (plan: string) => `https://ecosimply.vercel.app/cuenta?plan=${plan}&meses=12`;

export const PLANES = [
  { id: "count-personal", nombre: "Personal", para: "Tu declaración de renta y finanzas personales", mes: 19_000 },
  { id: "count-emprendedor", nombre: "Emprendedor", para: "1 empresa: ventas, compras, cartera e informes", mes: 49_000 },
  { id: "count-empresa", nombre: "Empresa", para: "Todos los módulos: inventario, nómina e impuestos", mes: 89_000, destacado: true },
  { id: "count-contador", nombre: "Contador", para: "Hasta 10 empresas en una cuenta", mes: 149_000 },
] as const;

// Pagando el año se pagan 10 meses (2 gratis). También hay pagos por 3 y 6 meses.
export const mesConAnual = (mes: number) => Math.round((mes * 10) / 12);

export const PLAN = { maxCompanies: 10 } as const;
