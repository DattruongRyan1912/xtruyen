import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "NovellaThai",
    short_name: "NovellaThai",
    description: "คลังนิยายออนไลน์และนิยายเสียงภาษาไทย อัปเดตตอนใหม่ต่อเนื่องทุกวัน",
    start_url: "/",
    display: "standalone",
    background_color: "#f6f4ef",
    theme_color: "#9b2c38",
    lang: "th-TH",
    icons: [],
  };
}
