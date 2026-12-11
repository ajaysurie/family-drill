import type { MetadataRoute } from "next";
import { appBaseUrl } from "../lib/email-assets";

// Practice links, organizer pages and machine endpoints stay out of search results.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/d/", "/p/", "/api/", "/install", "/household", "/admin", "/oauth", "/stop"] },
    sitemap: `${appBaseUrl()}/sitemap.xml`,
  };
}
