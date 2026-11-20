import type { NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase-proxy";

// En esta versión de Next.js el archivo se llama proxy.ts (antes middleware.ts).
export async function proxy(request: NextRequest) {
  return updateSession(request);
}

export const config = {
  matcher: [
    // Excluye archivos estáticos e imágenes
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
