// Lectura y validación del certificado digital (.p12 / .pfx) antes de guardarlo cifrado.
// Solo se usa en el servidor: abre el archivo con la clave, toma el certificado que corresponde a la llave
// privada y revisa vigencia y NIT. Funciona con llaves RSA y de curva elíptica.
import forge from "node-forge";
import { createPrivateKey, X509Certificate, type KeyObject } from "node:crypto";

export type CertificateInfo = {
  subject: string;
  issuer: string;
  serial: string;
  commonName: string;
  validFrom: string; // ISO
  validTo: string; // ISO
  keyType: string;
  nits: string[]; // números de 8 a 11 cifras que aparecen en el titular
};
export type CertificateResult = { ok: true; info: CertificateInfo } | { ok: false; error: string };

const toBuffer = (bytes: string) => Buffer.from(bytes, "binary");
const fmtDate = (d: Date) => d.toLocaleDateString("es-CO", { day: "numeric", month: "long", year: "numeric", timeZone: "America/Bogota" });

export function readCertificate(file: Buffer, password: string, now: Date = new Date()): CertificateResult {
  let p12: forge.pkcs12.Pkcs12Pfx;
  try {
    const asn1 = forge.asn1.fromDer(forge.util.createBuffer(file.toString("binary")));
    p12 = forge.pkcs12.pkcs12FromAsn1(asn1, false, password);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/MAC could not be verified|Invalid password|decrypt/i.test(msg)) {
      return { ok: false, error: "La clave no abre el certificado. Revísala: distingue mayúsculas y minúsculas." };
    }
    return { ok: false, error: "El archivo no es un certificado digital válido (.p12 o .pfx)." };
  }

  // Llave privada: RSA la entrega lista; otras (curva elíptica) llegan como estructura PKCS#8
  const keyBags = [
    ...(p12.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })[forge.pki.oids.pkcs8ShroudedKeyBag] ?? []),
    ...(p12.getBags({ bagType: forge.pki.oids.keyBag })[forge.pki.oids.keyBag] ?? []),
  ];
  const keys: KeyObject[] = [];
  for (const bag of keyBags) {
    try {
      const der = bag.key
        ? forge.asn1.toDer(forge.pki.wrapRsaPrivateKey(forge.pki.privateKeyToAsn1(bag.key as forge.pki.rsa.PrivateKey))).getBytes()
        : bag.asn1
          ? forge.asn1.toDer(bag.asn1).getBytes()
          : null;
      if (der) keys.push(createPrivateKey({ key: toBuffer(der), format: "der", type: "pkcs8" }));
    } catch {
      // una llave que no se puede leer se ignora; si no queda ninguna, se avisa abajo
    }
  }
  if (keys.length === 0) {
    return { ok: false, error: "El archivo no trae la llave privada. Descárgalo de nuevo desde la entidad, con la opción que incluye la llave (.p12 o .pfx)." };
  }

  const certs: X509Certificate[] = [];
  for (const bag of p12.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag] ?? []) {
    try {
      const asn1 = bag.cert ? forge.pki.certificateToAsn1(bag.cert) : bag.asn1;
      if (asn1) certs.push(new X509Certificate(toBuffer(forge.asn1.toDer(asn1).getBytes())));
    } catch {
      // certificados de la cadena que no se pueden leer no importan
    }
  }
  const pair = certs.flatMap((c) => keys.filter((k) => safeCheck(c, k)).map((k) => ({ cert: c, key: k })))[0];
  if (!pair) {
    return { ok: false, error: "La llave privada del archivo no corresponde a su certificado. Pide a la entidad que lo genere de nuevo." };
  }

  const { cert } = pair;
  const validFrom = new Date(cert.validFrom);
  const validTo = new Date(cert.validTo);
  if (Number.isNaN(validFrom.getTime()) || Number.isNaN(validTo.getTime())) {
    return { ok: false, error: "No se pudo leer la vigencia del certificado." };
  }
  if (validTo <= now) {
    return { ok: false, error: `El certificado venció el ${fmtDate(validTo)}. Pide uno nuevo a la entidad de certificación.` };
  }
  if (validFrom > now) {
    return { ok: false, error: `El certificado todavía no está vigente: empieza el ${fmtDate(validFrom)}.` };
  }
  const details = cert.publicKey.asymmetricKeyDetails;
  const kind = cert.publicKey.asymmetricKeyType;
  const keyType = kind === "rsa" ? `RSA de ${details?.modulusLength ?? "?"} bits` : kind === "ec" ? `Curva elíptica ${details?.namedCurve ?? ""}`.trim() : String(kind ?? "desconocida");
  const subject = cert.subject.replace(/\n/g, ", ");
  return {
    ok: true,
    info: {
      subject,
      issuer: cert.issuer.replace(/\n/g, ", "),
      serial: cert.serialNumber,
      commonName: /(?:^|\n)CN=([^\n]+)/.exec(cert.subject)?.[1] ?? subject,
      validFrom: validFrom.toISOString(),
      validTo: validTo.toISOString(),
      keyType,
      nits: [...new Set([cert.subject, cert.subjectAltName ?? ""].join("\n").match(/\d{8,11}/g) ?? [])],
    },
  };
}

function safeCheck(cert: X509Certificate, key: KeyObject) {
  try {
    return cert.checkPrivateKey(key);
  } catch {
    return false;
  }
}

// ¿Alguno de los números del certificado es el NIT de la empresa (con o sin dígito de verificación)?
export function nitMatches(found: string[], companyNit: string) {
  const nit = companyNit.split("-")[0].replace(/\D/g, ""); // sin el dígito de verificación
  if (!nit) return false;
  return found.some((n) => n === nit || (n.length === nit.length + 1 && n.startsWith(nit)));
}
