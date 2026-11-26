// Pruebas del motor de nómina con casos calculados a mano (valores 2026).
// Ejecutar con: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { calculatePayroll, daysInPeriod, emptyNovelties, fspRate, withholdingTableUvt } from "./calc";
import { days360, periodAfter, periodContaining, pilaBusinessDay, upcomingPayrollEvents } from "./dates";
import { paramsFor } from "./params";
import { SEED_TAX_TABLE } from "../tax/fixtures";
import { missingMessage } from "../tax/params";

// Liquida con los valores de la carga inicial (los mismos de la base en producción)
const calc = (...a: [Parameters<typeof calculatePayroll>[0], Parameters<typeof calculatePayroll>[1], string, { exonerated: boolean }]) =>
  calculatePayroll(a[0], a[1], a[2], a[3], paramsFor(a[2], SEED_TAX_TABLE));

const minimo = { salary: 1_750_905, integral: false, transportAid: true, arlClass: 1 };

test("parámetros 2026 y jornada por fecha", () => {
  const nov = paramsFor("2026-11-30", SEED_TAX_TABLE);
  assert.equal(nov.smmlv, 1_750_905);
  assert.equal(nov.auxTransporte, 249_095);
  assert.equal(nov.uvt, 52_374);
  assert.equal(nov.monthlyHours, 210);
  assert.equal(nov.sundaySurcharge, 0.9);
  const jun = paramsFor("2026-06-30", SEED_TAX_TABLE);
  assert.equal(jun.monthlyHours, 220);
  assert.equal(jun.sundaySurcharge, 0.8);
  assert.equal(paramsFor("2026-07-14", SEED_TAX_TABLE).monthlyHours, 220);
  assert.equal(paramsFor("2026-07-15", SEED_TAX_TABLE).monthlyHours, 210);
  assert.deepEqual(paramsFor("2027-03-31", SEED_TAX_TABLE).missing, ["uvt", "smmlv", "aux_transporte"]);
});

test("sin los valores del año no se liquida: no usa los del año anterior", () => {
  const res = calc(minimo, emptyNovelties(30), "2027-01-31", { exonerated: true });
  assert.equal(res.blocked, missingMessage(["uvt", "smmlv", "aux_transporte"], 2027));
  assert.equal(res.blocked, "Faltan la UVT, el salario mínimo y el auxilio de transporte de 2027 en SimplyCount. No calculamos con valores de otro año; te avisamos cuando quede cargado.");
  assert.equal(res.netPay, 0);
  assert.equal(res.totalCost, 0);
  // Con el valor ya aprobado, el freno se levanta solo
  const conMinimo = [
    ...SEED_TAX_TABLE,
    { key: "uvt" as const, validFrom: "2027-01-01", validTo: "2028-01-01", value: 55_673 },
    { key: "smmlv" as const, validFrom: "2027-01-01", validTo: "2028-01-01", value: 1_900_000 },
    { key: "aux_transporte" as const, validFrom: "2027-01-01", validTo: "2028-01-01", value: 270_000 },
  ];
  const ok = calculatePayroll({ ...minimo, salary: 1_900_000 }, emptyNovelties(30), "2027-01-31", { exonerated: true }, paramsFor("2027-01-31", conMinimo));
  assert.equal(ok.blocked, null);
  assert.equal(ok.transportAid, 270_000);
});

test("salario mínimo, mes completo, empresa exonerada", () => {
  const res = calc(minimo, emptyNovelties(30), "2026-11-30", { exonerated: true });
  assert.equal(res.basicPay, 1_750_905);
  assert.equal(res.transportAid, 249_095);
  assert.equal(res.totalEarned, 2_000_000);
  assert.equal(res.ibc, 1_750_905);
  assert.equal(res.healthEmployee, 70_036);
  assert.equal(res.pensionEmployee, 70_036);
  assert.equal(res.fsp, 0);
  assert.equal(res.withholding, 0);
  assert.equal(res.netPay, 1_859_928);
  assert.equal(res.healthEmployer, 0);
  assert.equal(res.pensionEmployer, 210_109);
  assert.equal(res.arl, 9_140);
  assert.equal(res.ccf, 70_036);
  assert.equal(res.icbf, 0);
  assert.equal(res.sena, 0);
  assert.equal(res.severance, 166_667);
  assert.equal(res.severanceInterest, 20_000);
  assert.equal(res.serviceBonus, 166_667);
  assert.equal(res.vacation, 72_954);
  assert.equal(res.totalCost, 2_715_573);
  assert.deepEqual(res.warnings, []);
});

test("salario de 10 millones, empresa no exonerada, con retención", () => {
  const emp = { salary: 10_000_000, integral: false, transportAid: true, arlClass: 1 };
  const res = calc(emp, emptyNovelties(30), "2026-11-30", { exonerated: false });
  assert.equal(res.transportAid, 0);
  assert.equal(res.healthEmployee, 400_000);
  assert.equal(res.pensionEmployee, 400_000);
  assert.equal(res.fsp, 100_000);
  assert.equal(res.withholding, 351_000);
  assert.equal(res.netPay, 8_749_000);
  assert.equal(res.employerTotal, 3_002_200);
  assert.equal(res.provisionsTotal, 2_183_333);
  assert.equal(res.totalCost, 15_185_533);
  // La retención digitada a mano reemplaza la calculada, pero esta se conserva
  const manual = calc(emp, { ...emptyNovelties(30), withholdingOverride: 300_000 }, "2026-11-30", {
    exonerated: false,
  });
  assert.equal(manual.withholding, 300_000);
  assert.equal(manual.withholdingCalculated, 351_000);
});

test("horas extras: cambia la jornada y el recargo dominical en julio de 2026", () => {
  const emp = { salary: 2_000_000, integral: false, transportAid: true, arlClass: 1 };
  const jun = calc(emp, { ...emptyNovelties(30), hours: { HED: 10, HEDDF: 4 } }, "2026-06-30", {
    exonerated: true,
  });
  assert.equal(jun.overtimeDetail.HED, 113_636);
  assert.equal(jun.overtimeDetail.HEDDF, 74_545);
  const nov = calc(emp, { ...emptyNovelties(30), hours: { HEDDF: 4 } }, "2026-11-30", {
    exonerated: true,
  });
  assert.equal(nov.overtimeDetail.HEDDF, 81_905);
  // Las extras son salario: suben el IBC y la base de prestaciones
  assert.equal(nov.ibc, 2_081_905);
  assert.equal(nov.severance, Math.round((2_081_905 + 249_095) / 12));
});

test("quincena con salario mínimo", () => {
  const res = calc(minimo, emptyNovelties(15), "2026-11-15", { exonerated: true });
  assert.equal(res.basicPay, 875_453);
  assert.equal(res.transportAid, 124_548);
  assert.equal(res.ibc, 875_453);
  assert.equal(res.healthEmployee, 35_018);
  assert.equal(res.fsp, 0);
});

test("salario integral: cotiza sobre el 70 % y solo provisiona vacaciones", () => {
  const emp = { salary: 30_000_000, integral: true, transportAid: true, arlClass: 1 };
  const res = calc(emp, emptyNovelties(30), "2026-11-30", { exonerated: true });
  assert.equal(res.transportAid, 0);
  assert.equal(res.ibc, 21_000_000);
  assert.equal(res.fsp, 210_000);
  assert.equal(res.exonerated, false);
  assert.equal(res.healthEmployer, 1_785_000);
  assert.equal(res.severance, 0);
  assert.equal(res.serviceBonus, 0);
  assert.equal(res.vacation, 1_250_000);
});

test("pagos no salariales por encima del 40 % suben el IBC (Ley 1393)", () => {
  const emp = { salary: 2_000_000, integral: false, transportAid: false, arlClass: 1 };
  const res = calc(emp, { ...emptyNovelties(30), nonSalaryPay: 2_000_000 }, "2026-11-30", {
    exonerated: true,
  });
  assert.equal(res.ibc, 2_400_000);
  // Lo no salarial no entra a la base de prestaciones
  assert.equal(res.severance, Math.round(2_000_000 / 12));
});

test("advertencias de salarios por debajo del mínimo", () => {
  const bajo = calc({ ...minimo, salary: 1_000_000 }, emptyNovelties(30), "2026-11-30", {
    exonerated: true,
  });
  assert.equal(bajo.warnings.length, 1);
  const integralBajo = calc(
    { salary: 15_000_000, integral: true, transportAid: false, arlClass: 1 },
    emptyNovelties(30),
    "2026-11-30",
    { exonerated: true },
  );
  assert.match(integralBajo.warnings[0], /13 salarios mínimos/);
});

test("tablas: retención y fondo de solidaridad", () => {
  assert.equal(withholdingTableUvt(95), 0);
  assert.ok(Math.abs(withholdingTableUvt(150) - 10.45) < 1e-9);
  assert.equal(withholdingTableUvt(360), 0.28 * 210 + 10);
  assert.equal(fspRate(3.99 * 100, 100), 0);
  assert.equal(fspRate(4 * 100, 100), 0.01);
  assert.equal(fspRate(16 * 100, 100), 0.012);
  assert.equal(fspRate(20 * 100, 100), 0.018);
  assert.equal(fspRate(20.5 * 100, 100), 0.02);
});

test("días comerciales y periodos", () => {
  assert.equal(days360("2026-11-01", "2026-11-30"), 30);
  assert.equal(days360("2026-11-01", "2026-11-15"), 15);
  assert.equal(days360("2026-11-16", "2026-11-30"), 15);
  assert.equal(days360("2026-01-16", "2026-01-31"), 15);
  assert.equal(days360("2026-02-01", "2026-02-28"), 30);
  assert.equal(days360("2026-02-16", "2026-02-28"), 15);
  assert.equal(daysInPeriod("2026-11-01", "2026-11-30", "2026-11-10", null, days360), 21);
  assert.equal(daysInPeriod("2026-11-01", "2026-11-30", "2026-01-01", "2026-11-20", days360), 20);
  assert.equal(daysInPeriod("2026-11-01", "2026-11-30", "2026-12-01", null, days360), 0);
  assert.deepEqual(periodContaining("2026-11-21", "quincenal"), { start: "2026-11-16", end: "2026-11-30" });
  assert.deepEqual(periodAfter("2026-11-30", "quincenal"), { start: "2026-12-01", end: "2026-12-15" });
  assert.deepEqual(periodAfter("2026-12-31", "mensual"), { start: "2027-01-01", end: "2027-01-31" });
});

test("PILA según los dos últimos dígitos del NIT", () => {
  assert.equal(pilaBusinessDay("900123400"), 2);
  assert.equal(pilaBusinessDay("900123407-1"), 2);
  assert.equal(pilaBusinessDay("900123408"), 3);
  assert.equal(pilaBusinessDay("900123469"), 11);
  assert.equal(pilaBusinessDay("900123499"), 16);
  assert.equal(pilaBusinessDay("9"), null);
  const events = upcomingPayrollEvents("2026-11-21", { nit: "900123456", nextPaymentDate: "2026-11-30" });
  assert.equal(events[0].title, "Pago de nómina");
  assert.ok(events.some((e) => e.title.startsWith("Prima de servicios (2.ª)") && e.date === "2026-12-20"));
  assert.ok(events.every((e) => e.date >= "2026-11-21"));
});
