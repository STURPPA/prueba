import type { CapacitorConfig } from "@capacitor/cli";

// App de iPad/iPhone: es un "envoltorio" que abre la FlyWithFer publicada en Vercel.
// Así cada cambio que se publica en la web llega solo a la app, sin recompilar ni reinstalar.
// Lo único que va dentro de la app es ios-shell/ (la pantalla de "sin conexión").
const config: CapacitorConfig = {
  // No cambiar: con otro identificador iOS la instala como otra app y se pierde lo guardado.
  appId: "cl.rumbo.app",
  appName: "FlyWithFer",
  webDir: "ios-shell",
  server: {
    url: "https://prueba-one-umber.vercel.app",
    // Si no hay red y la app aún no guardó nada, se muestra esta página local.
    errorPath: "offline.html",
  },
  ios: {
    // Necesario para que el service worker (modo sin conexión) funcione dentro de la app.
    // Los dominios están en ios/App/App/Info.plist (WKAppBoundDomains).
    limitsNavigationsToAppBoundDomains: true,
    contentInset: "never",
    backgroundColor: "#0a0e13",
  },
};

export default config;
