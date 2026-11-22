import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { nitMatches, readCertificate } from "./certificate";

// Certificados de prueba autofirmados (clave Prueba123); no sirven para nada fuera de estas pruebas.
const fx = (name: string) => readFileSync(join(process.cwd(), "lib", "dian", "fixtures", name));
const errorOf = (r: ReturnType<typeof readCertificate>) => (r.ok ? "" : r.error);

test("lee un certificado RSA (formato actual) y encuentra el NIT del titular", () => {
  const r = readCertificate(fx("rsa.p12"), "Prueba123");
  assert.equal(r.ok, true, errorOf(r));
  if (!r.ok) return;
  assert.equal(r.info.keyType, "RSA de 2048 bits");
  assert.deepEqual(r.info.nits, ["900123456"]);
  assert.equal(r.info.commonName, "COMERCIALIZADORA CARIBE SAS");
  assert.ok(new Date(r.info.validTo) > new Date(r.info.validFrom));
  assert.ok(r.info.serial.length > 0);
  assert.equal(nitMatches(r.info.nits, "900123456"), true);
  assert.equal(nitMatches(r.info.nits, "900.123.456-7"), true);
  assert.equal(nitMatches(["9001234567"], "900123456"), true); // con dígito de verificación pegado
  assert.equal(nitMatches(r.info.nits, "999000101"), false);
  assert.equal(nitMatches(r.info.nits, ""), false);
});

test("lee certificados de curva elíptica y en formato antiguo", () => {
  const ec = readCertificate(fx("ec.p12"), "Prueba123");
  assert.equal(ec.ok, true, errorOf(ec));
  if (ec.ok) assert.match(ec.info.keyType, /^Curva elíptica/);
  const legacy = readCertificate(fx("legacy.p12"), "Prueba123");
  assert.equal(legacy.ok, true, errorOf(legacy));
});

test("rechaza clave errada, archivo sin llave y archivo que no es certificado", () => {
  assert.match(errorOf(readCertificate(fx("rsa.p12"), "otra")), /La clave no abre/);
  assert.match(errorOf(readCertificate(fx("nokey.p12"), "Prueba123")), /no trae la llave privada/);
  assert.match(errorOf(readCertificate(Buffer.from("esto no es un certificado"), "Prueba123")), /no es un certificado/);
});

test("revisa la vigencia contra la fecha dada", () => {
  assert.match(errorOf(readCertificate(fx("rsa.p12"), "Prueba123", new Date(Date.UTC(2100, 0, 1)))), /venció/);
  assert.match(errorOf(readCertificate(fx("rsa.p12"), "Prueba123", new Date(Date.UTC(1990, 0, 1)))), /todavía no está vigente/);
});
