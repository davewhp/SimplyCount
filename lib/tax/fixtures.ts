// Valores de la carga inicial (migraciones 0027 y 0029), solo para las pruebas y el generador de la demo,
// que corren sin base de datos. La app NO usa este archivo: lee los valores de tax_parameters.
import { toTaxTable, type TaxRowInput } from "./params";

const r = (key: string, valid_from: string, valid_to: string | null, value: number): TaxRowInput => ({ key, valid_from, valid_to, value });

export const SEED_TAX_TABLE = toTaxTable([
  r("uvt", "2025-01-01", "2026-01-01", 49799),
  r("uvt", "2026-01-01", "2027-01-01", 52374),
  r("smmlv", "2025-01-01", "2026-01-01", 1423500),
  r("smmlv", "2026-01-01", "2027-01-01", 1750905),
  r("aux_transporte", "2025-01-01", "2026-01-01", 200000),
  r("aux_transporte", "2026-01-01", "2027-01-01", 249095),
  // Decreto 572 de 2025: rige el 1 jun 2025, suspendido del 8 may al 30 jun 2026, vuelve el 1 jul 2026
  ...(["compras", "arrendamientos"] as const).flatMap((c) => [
    r(`ret_${c}_base_uvt`, "2024-01-01", "2025-06-01", 27),
    r(`ret_${c}_base_uvt`, "2025-06-01", "2026-05-08", 10),
    r(`ret_${c}_base_uvt`, "2026-05-08", "2026-07-01", 27),
    r(`ret_${c}_base_uvt`, "2026-07-01", null, 10),
  ]),
  r("ret_servicios_base_uvt", "2024-01-01", "2025-06-01", 4),
  r("ret_servicios_base_uvt", "2025-06-01", "2026-05-08", 2),
  r("ret_servicios_base_uvt", "2026-05-08", "2026-07-01", 4),
  r("ret_servicios_base_uvt", "2026-07-01", null, 2),
  r("ret_honorarios_base_uvt", "2024-01-01", null, 0),
  r("ret_compras_tarifa", "2024-01-01", null, 2.5),
  r("ret_servicios_tarifa", "2024-01-01", null, 4),
  r("ret_honorarios_tarifa", "2024-01-01", null, 11),
  r("ret_arrendamientos_tarifa", "2024-01-01", null, 3.5),
  r("renta_tope_ingresos_uvt", "2024-01-01", null, 1400),
  r("renta_tope_patrimonio_uvt", "2024-01-01", null, 4500),
  r("renta_tope_tarjeta_uvt", "2024-01-01", null, 1400),
  r("renta_tope_compras_uvt", "2024-01-01", null, 1400),
  r("renta_tope_consignaciones_uvt", "2024-01-01", null, 1400),
]);
