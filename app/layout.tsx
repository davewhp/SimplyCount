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

export const metadata: Metadata = {
  title: "SimplyCount",
  description: "Sistema contable multiempresa",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="es" className={`${inter.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
