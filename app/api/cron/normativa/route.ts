// Tarea diaria (cron de Vercel, 6:00 a. m. de Colombia): revisa las fuentes que vigila SimplyCount,
// deja «cambios detectados» para los administradores y recuerda los valores del año que faltan.
// No cambia ningún valor tributario: eso solo lo hace un administrador desde la app.
//
// Vercel la llama con «Authorization: Bearer CRON_SECRET». La base guarda solo la huella del
// token y lo exige en cada función de la tarea (no hay clave de servicio en el servidor).
import { timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { parseFeed, parsePage, pickNews, type WatchItem } from "@/lib/tax/watch";
import { TAX_PARAMS, joinEs, type TaxKey } from "@/lib/tax/params";
import { todayBogota } from "@/lib/payroll/dates";
import { mailerConfigured, sendTaxWatchEmail } from "@/lib/mailer";

export const maxDuration = 60;

type Source = { id: string; name: string; url: string; kind: "rss" | "pagina"; keywords: string[] };
type Reminder = { year: number; missing: TaxKey[]; urgent: boolean };

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

function authorized(request: Request, secret: string) {
  if (secret.length < 32) return false;
  const got = Buffer.from(request.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  return got.length === want.length && timingSafeEqual(got, want);
}

async function read(source: Source): Promise<WatchItem[]> {
  const res = await fetch(source.url, {
    headers: {
      "user-agent": "SimplyCount/1.0 (vigilante de normas tributarias; +https://simplycount.vercel.app)",
      accept: "application/rss+xml, application/atom+xml, application/xml, text/html;q=0.9, */*;q=0.5",
    },
    redirect: "follow",
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`La fuente respondió ${res.status}`);
  const body = (await res.text()).slice(0, 3_000_000);
  const items = source.kind === "rss" ? parseFeed(body) : parsePage(body, source.url);
  if (source.kind === "rss" && items.length === 0) throw new Error("El canal no trae publicaciones");
  return pickNews(items, source.keywords);
}

export async function GET(request: Request) {
  const token = process.env.CRON_SECRET ?? "";
  if (!authorized(request, token)) return json({ error: "No autorizado" }, 401);

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return json({ error: "Faltan las variables de Supabase" }, 500);
  const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

  const { data: sources, error } = await supabase.rpc("watch_sources", { p_token: token });
  if (error) return json({ error: error.message }, 500);

  const news: { title: string; url: string | null; source: string }[] = [];
  const failed: string[] = [];
  for (const s of (sources ?? []) as Source[]) {
    try {
      const items = await read(s);
      const { data: created, error: e } = await supabase.rpc("watch_report", {
        p_token: token,
        p_source_id: s.id,
        p_ok: true,
        p_error: null,
        p_items: items,
      });
      if (e) throw new Error(e.message);
      for (const c of (created ?? []) as { title: string; url: string | null }[]) news.push({ ...c, source: s.name });
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      failed.push(`${s.name}: ${message}`);
      await supabase.rpc("watch_report", { p_token: token, p_source_id: s.id, p_ok: false, p_error: message, p_items: [] });
    }
  }

  const { data: rem, error: remError } = await supabase.rpc("watch_reminders", { p_token: token, p_today: todayBogota() });
  if (remError) return json({ error: remError.message, news: news.length, failed }, 500);
  const reminders = (rem ?? []) as Reminder[];
  const missing = reminders
    .filter((r) => r.urgent)
    .map((r) => ({ year: r.year, labels: joinEs(r.missing.map((k) => TAX_PARAMS[k]?.article ?? k)), urgent: r.urgent }));

  // Correo solo si hay algo que hacer y el correo está configurado en Vercel
  let emailed = false;
  let emailError: string | null = null;
  if ((news.length > 0 || missing.length > 0) && mailerConfigured()) {
    const { data: emails } = await supabase.rpc("watch_admin_emails", { p_token: token });
    const to = ((emails ?? []) as string[]).filter(Boolean);
    if (to.length > 0) {
      try {
        await sendTaxWatchEmail({ to, news, missing });
        emailed = true;
      } catch (e) {
        emailError = e instanceof Error ? e.message : String(e);
      }
    }
  }

  return json({ sources: (sources ?? []).length, news: news.length, failed, reminders, emailed, emailError });
}
