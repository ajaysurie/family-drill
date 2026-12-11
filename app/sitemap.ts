import type { MetadataRoute } from "next";
import { appBaseUrl } from "../lib/email-assets";
import scenarios from "../lib/scenarios.json";

export default function sitemap(): MetadataRoute.Sitemap {
  const paths = ["/", "/examples", ...scenarios.map((scenario) => `/examples/${scenario.id}`), "/learn", "/docs/bot", "/docs/start", "/docs/safety", "/docs/privacy", "/docs/contact"];
  return paths.map((path) => ({ url: `${appBaseUrl()}${path}` }));
}
