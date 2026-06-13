import type { Metadata } from "next";
import { Geist, JetBrains_Mono, Archivo } from "next/font/google";
import "./globals.css";

import { Toaster } from "@/components/ui/sonner";
import { Providers } from "./providers";

// Sans para nombres/cuerpo
const geistSans = Geist({
  variable: "--font-sans",
  subsets: ["latin"],
});

// Mono para chrome/labels/códigos (estética terminal)
const jetbrainsMono = JetBrains_Mono({
  variable: "--font-mono",
  subsets: ["latin"],
});

// Display pesado para títulos grandes (EL VESTUARIO, LOS INMORTALES)
const archivo = Archivo({
  variable: "--font-display",
  subsets: ["latin"],
  weight: ["800", "900"],
});

export const metadata: Metadata = {
  title: "Mundialazo",
  description: "Armá tu XI ideal y enfrentalo en un Mundial simulado.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="es"
      className={`dark ${geistSans.variable} ${jetbrainsMono.variable} ${archivo.variable} h-full antialiased`}
    >
      <body className="bg-background text-foreground min-h-full flex flex-col">
        <Providers>{children}</Providers>
        <Toaster />
      </body>
    </html>
  );
}
