import type { MetadataRoute } from "next";

/** The PWA manifest: the approved hiker-at-sunset icon. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Traike",
    short_name: "Traike",
    start_url: "/app",
    display: "standalone",
    theme_color: "#D4421A",
    background_color: "#D4421A",
    icons: [
      { src: "/icons/Traike-icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/Traike-icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
