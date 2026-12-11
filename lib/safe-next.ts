// Only same-site paths are allowed after sign-in, so the login form can't be used as an open redirect.
// Browsers read "/\evil.com" and "/\t/evil.com" as "//evil.com", so backslashes, control characters
// and whitespace are refused outright, and the path must resolve back to our own origin.
const BASE = "https://family-drill.invalid";

export function safeNext(next: unknown) {
  if (typeof next !== "string" || !next.startsWith("/") || next.startsWith("//") || /[\\\s\u0000-\u001f\u007f]/.test(next)) return "/install";
  try {
    const url = new URL(next, BASE);
    // "/.//evil.example" normalizes to "//evil.example", which a browser reads as another site.
    return url.origin === BASE && !url.pathname.startsWith("//") ? `${url.pathname}${url.search}${url.hash}` : "/install";
  } catch {
    return "/install";
  }
}
