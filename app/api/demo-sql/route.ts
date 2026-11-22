// Datos de demostración (y la migración 0019) para cargarlos desde Supabase con la extensión http.
// Solo responde si DEMO_SQL_TOKEN está configurado en Vercel y el token coincide; si no, 404.
import { timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { generateDemoSql } from "@/scripts/demo/generar-demo";

const MIGRATION = "supabase/migrations/0019_compras_inventario_impuestos.sql";

function sameToken(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

const text = (body: string, status = 200) =>
  new Response(body, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" } });

export async function GET(request: Request) {
  const expected = process.env.DEMO_SQL_TOKEN ?? "";
  const url = new URL(request.url);
  if (expected.length < 24 || !sameToken(url.searchParams.get("token") ?? "", expected)) return text("No encontrado", 404);
  if (url.searchParams.get("parte") === "migracion") return text(readFileSync(join(process.cwd(), MIGRATION), "utf8"));
  const email = url.searchParams.get("email") ?? "";
  const hoy = url.searchParams.get("hoy") ?? undefined;
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || (hoy !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(hoy))) return text("Datos no válidos", 400);
  try {
    return text(generateDemoSql(email, { hoy }).sql);
  } catch (e) {
    return text(`No se pudo generar: ${(e as Error).message}`, 500);
  }
}
