// Resolve the TMDB `language` param from (in order):
//   1. explicit ?language= query
//   2. Accept-Language header (first well-formed tag)
//   3. configured default
// TMDB accepts BCP-47 tags like "en-US", "es-ES", "fr-FR".
const TAG = /^[a-z]{2}(-[A-Z]{2})?$/;

export function normalizeTag(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const [main] = raw.split(",");
  const [tag] = main.trim().split(";");
  if (!tag) return undefined;
  const parts = tag.split("-");
  if (parts.length > 2) return undefined;
  const lang = parts[0]?.toLowerCase();
  const region = parts[1]?.toUpperCase();
  const norm = region ? `${lang}-${region}` : lang;
  return norm && TAG.test(norm) ? norm : undefined;
}

export function resolveLanguage(
  queryLang: string | undefined,
  acceptLanguage: string | undefined,
  fallback: string,
): string {
  return normalizeTag(queryLang) ?? normalizeTag(acceptLanguage) ?? fallback;
}
