// Names and addresses end up inside emails sent from Family Drill's own domain, so they must
// read as a person's name, never as a message: letters only, no links, digits, or line breaks.
export const NAME_MAX = 40;
export const RELATIONSHIP_MAX = 30;
const PERSON = /^[\p{L}\p{M}][\p{L}\p{M} .'\u2019-]*$/u;
// "www.evil.example" passes the letter rule, so anything shaped like a domain is refused too.
const DOMAIN_LIKE = /[\p{L}\p{M}]{2,}\.[\p{L}\p{M}]{2,}/u;

function cleanText(value: unknown, max: number) {
  if (typeof value !== "string") return null;
  const text = value.normalize("NFC").replace(/\s+/g, " ").trim();
  return text && text.length <= max && PERSON.test(text) && !DOMAIN_LIKE.test(text) ? text : null;
}

export const cleanName = (value: unknown) => cleanText(value, NAME_MAX);
export const cleanRelationship = (value: unknown) => cleanText(value, RELATIONSHIP_MAX);

export function cleanEmail(value: unknown) {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  return email.length <= 254 && /^[^\s@<>()",;:\\]+@[^\s@<>()",;:\\.]+(?:\.[^\s@<>()",;:\\.]+)+$/.test(email) ? email : null;
}
