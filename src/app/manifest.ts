import type { MetadataRoute } from "next";
import { BRAND_BACKGROUND } from "@/lib/brand";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "HARU Admin",
    short_name: "HARU",
    start_url: "/",
    display: "standalone",
    background_color: BRAND_BACKGROUND,
    theme_color: BRAND_BACKGROUND,
    icons: [
      { src: "/brand/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/brand/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
