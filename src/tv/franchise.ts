/** Nombre de franquicia: las dos primeras palabras sin signos (":", "-", "(2014)"...), así "John Wick" y "John Wick: Capítulo 2" coinciden. */
export function franchiseKey(title: string): string {
  const words = title
    .replace(/\(\d{4}\)/g, " ")
    .split(/\s+/)
    .map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ""))
    .filter(Boolean);
  return words.slice(0, 2).join(" ");
}
