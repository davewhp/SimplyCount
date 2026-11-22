import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // La ruta de la demo lee la migración 0019 en tiempo de ejecución
  outputFileTracingIncludes: { "/api/demo-sql": ["./supabase/migrations/0019_compras_inventario_impuestos.sql"] },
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
