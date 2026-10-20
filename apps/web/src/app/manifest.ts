import type { MetadataRoute } from "next";

// PWA installable (spec, Dashboard web).
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "hapaxio",
    short_name: "hapaxio",
    description: "Équipe d'agents personnelle",
    start_url: "/today",
    display: "standalone",
    background_color: "#0a0a0a",
    theme_color: "#0a0a0a",
    lang: "fr",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
