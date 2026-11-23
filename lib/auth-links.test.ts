import { test } from "node:test";
import assert from "node:assert/strict";
import { parseRecoveryLink, passwordChecks, recoveryErrorText, updateErrorText } from "./auth-links";

test("enlace del correo: token, código, error o nada", () => {
  assert.deepEqual(parseRecoveryLink("?token_hash=abc123&type=recovery", ""), { kind: "token", tokenHash: "abc123" });
  assert.deepEqual(parseRecoveryLink("?token_hash=abc123", ""), { kind: "token", tokenHash: "abc123" });
  assert.deepEqual(parseRecoveryLink("?token_hash=abc123&type=signup", ""), { kind: "none" });
  assert.deepEqual(parseRecoveryLink("?code=xyz", ""), { kind: "code" });
  assert.deepEqual(parseRecoveryLink("", "#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid"), { kind: "error", code: "otp_expired" });
  assert.deepEqual(parseRecoveryLink("?error=access_denied", ""), { kind: "error", code: "access_denied" });
  assert.deepEqual(parseRecoveryLink("", ""), { kind: "none" });
});

test("reglas de la contraseña nueva", () => {
  assert.deepEqual(passwordChecks("corta", "corta"), { long: false, same: true });
  assert.deepEqual(passwordChecks("SimplyCount2026", "SimplyCount2025"), { long: true, same: false });
  assert.deepEqual(passwordChecks("SimplyCount2026", "SimplyCount2026"), { long: true, same: true });
  assert.deepEqual(passwordChecks("", ""), { long: false, same: false });
});

test("errores en palabras claras", () => {
  assert.equal(recoveryErrorText("over_email_send_rate_limit", "For security purposes, you can only request this after 42 seconds."), "Por seguridad, espera 42 segundos antes de pedir otro enlace.");
  assert.match(recoveryErrorText("over_email_send_rate_limit", "Email rate limit exceeded"), /Espera unos minutos/);
  assert.match(recoveryErrorText("email_address_invalid", "invalid"), /mal escrito/);
  assert.equal(updateErrorText("same_password", "x"), "La nueva contraseña debe ser distinta de la anterior.");
  assert.match(updateErrorText(undefined, "boom"), /boom/);
});
