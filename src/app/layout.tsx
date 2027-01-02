import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import { NavProvider } from "@/components/nav-provider";
import { OverlaysProvider } from "@/components/overlays-provider";
import { ServiceWorker } from "@/components/service-worker";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });
const mono = JetBrains_Mono({ variable: "--font-mono-nums", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "FlyWithFer · Navegación VFR",
  description: "Navegación para aviación general: mapa, Direct-To, aeródromos cercanos y registro de vuelos.",
  applicationName: "FlyWithFer",
  appleWebApp: { capable: true, title: "FlyWithFer", statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = {
  themeColor: "#0a0e13",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="es" className={`${inter.variable} ${mono.variable} h-full antialiased`} suppressHydrationWarning>
      <head>
        {/* Aplica el modo día/noche guardado antes de pintar, para que no parpadee al abrir. */}
        <script dangerouslySetInnerHTML={{ __html: `try{document.documentElement.dataset.theme=JSON.parse(localStorage.getItem("rumbo.settings")||"{}").theme||"noche"}catch(e){}` }} />
      </head>
      <body className="h-full overflow-hidden font-sans">
        <NavProvider>
          <OverlaysProvider>{children}</OverlaysProvider>
        </NavProvider>
        <ServiceWorker />
      </body>
    </html>
  );
}
