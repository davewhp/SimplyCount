import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";

// Inter (licencia SIL OFL 1.1, ver app/fonts/OFL.txt), servida desde la app: no depende de Google Fonts
const inter = localFont({
  src: "./fonts/inter-latin-var.woff2",
  weight: "100 900",
  display: "swap",
  variable: "--font-inter",
});

// Space Grotesk (licencia SIL OFL 1.1, ver app/fonts/OFL-space-grotesk.txt): títulos de la app y de la página de inicio
const grotesk = localFont({
  src: "./fonts/space-grotesk-latin-wght-normal.woff2",
  weight: "300 700",
  display: "swap",
  variable: "--font-grotesk",
});

export const metadata: Metadata = {
  title: "SimplyCount",
  description: "Sistema contable multiempresa",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="es" className={`${inter.variable} ${grotesk.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
