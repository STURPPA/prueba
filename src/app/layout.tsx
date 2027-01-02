import type { Metadata, Viewport } from "next";
import { Instrument_Sans, Saira_Semi_Condensed } from "next/font/google";
import "./globals.css";
import { NavProvider } from "@/components/nav-provider";
import { OverlaysProvider } from "@/components/overlays-provider";
import { ServiceWorker } from "@/components/service-worker";

const ui = Instrument_Sans({ variable: "--font-ui", subsets: ["latin"] });
// Cifras e identificadores: angosta y de ancho fijo, para que los números grandes quepan y no bailen.
const figures = Saira_Semi_Condensed({ variable: "--font-figures", subsets: ["latin"], weight: ["400", "500", "600", "700"] });

export const metadata: Metadata = {
  title: "FlyWithFer · Navegación VFR",
  description: "Navegación para aviación general: mapa, Direct-To, aeródromos cercanos y registro de vuelos.",
  applicationName: "FlyWithFer",
  appleWebApp: { capable: true, title: "FlyWithFer", statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = {
  themeColor: "#070c1e",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="es" className={`${ui.variable} ${figures.variable} h-full antialiased`} suppressHydrationWarning>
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
