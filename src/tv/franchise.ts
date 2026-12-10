/** Nombre de franquicia: las dos primeras palabras sin signos (":", "-", "(2014)"...), así "John Wick" y "John Wick: Capítulo 2" coinciden. */
export function franchiseKey(title: string): string {
  const words = title
    .replace(/\(\d{4}\)/g, " ")
    .split(/\s+/)
    .map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ""))
    .filter(Boolean);
  return words.slice(0, 2).join(" ");
}

/** Fecha de estreno comparable: año, mes y día (los ausentes cuentan como 0). */
function parseRelease(text: string): [number, number, number] | null {
  const m = text.match(/((?:19|20)\d{2})(?:[-/.](\d{1,2})(?:[-/.](\d{1,2}))?)?/);
  if (!m) return null;
  return [Number(m[1]), Number(m[2] ?? 0), Number(m[3] ?? 0)];
}

/** Clave de orden por fecha de estreno: usa el año de la metadata y, si falta, el "(YYYY)" del título. Sin fecha queda al final. */
export function releaseKey(year: string | undefined, title: string): [number, number, number] {
  return parseRelease(String(year ?? "")) ?? parseRelease(title) ?? [9999, 12, 31];
}

/** Ordena de más vieja a más nueva por fecha de estreno (año, mes y día si se conocen). */
export function sortByRelease<T extends { title: string; year?: string | undefined }>(items: T[]): T[] {
  const key = (x: T) => releaseKey(x.year, x.title);
  return [...items].sort((a, b) => {
    const ka = key(a);
    const kb = key(b);
    return ka[0] - kb[0] || ka[1] - kb[1] || ka[2] - kb[2];
  });
}
