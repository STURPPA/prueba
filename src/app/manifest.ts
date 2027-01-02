import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "FlyWithFer · Navegación VFR",
    short_name: "FlyWithFer",
    description: "Navegación para aviación general",
    start_url: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#0a0e13",
    theme_color: "#0a0e13",
    icons: [
      { src: "/icon/192", sizes: "192x192", type: "image/png" },
      { src: "/icon/512", sizes: "512x512", type: "image/png" },
      { src: "/icon/512", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
