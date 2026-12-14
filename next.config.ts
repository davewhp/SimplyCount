import type { NextConfig } from "next";


// Cabeceras de seguridad: bloquean que otra página incruste la app, cargue scripts ajenos
// o se conecte a servidores distintos de Supabase.
const dev = process.env.NODE_ENV !== "production";
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "img-src 'self' data: blob:",
  "font-src 'self' data: https://fonts.gstatic.com",
  `connect-src 'self' https://*.supabase.co wss://*.supabase.co${dev ? " http://127.0.0.1:54321 http://localhost:54321 ws:" : ""}`,
  "worker-src 'self'",
  "manifest-src 'self'",
  "frame-src 'self'",
  "frame-ancestors 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  ...(dev ? [] : ["upgrade-insecure-requests"]),
].join("; ");
const seguridad = [
  { key: "Content-Security-Policy", value: csp },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // La ruta de la demo lee la migración 0019 en tiempo de ejecución
  outputFileTracingIncludes: { "/api/demo-sql": ["./supabase/migrations/0019_compras_inventario_impuestos.sql"] },
  // La guía para clientes es una página estática en public/guia; /guia la muestra sin iniciar sesión
  async rewrites() {
    return [{ source: "/guia", destination: "/guia/index.html" }];
  },
  async headers() {
    return [{ source: "/(.*)", headers: seguridad }];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
