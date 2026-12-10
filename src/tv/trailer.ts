/** Extrae el id de YouTube de una URL (watch, youtu.be, embed, shorts) o lo devuelve tal cual si ya es un id. */
export function youtubeId(value: unknown): string | undefined {
  const s = String(value ?? "").trim();
  if (!s) return undefined;
  if (/^[A-Za-z0-9_-]{11}$/.test(s)) return s;
  const m =
    s.match(
      /(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:embed\/|watch\?v=|shorts\/|v\/))([A-Za-z0-9_-]{11})/,
    ) ?? s.match(/[?&]v=([A-Za-z0-9_-]{11})/);
  return m?.[1];
}

/** URL del embed del tráiler (sin cookies de YouTube hasta reproducir). */
export const trailerEmbed = (id: string) => `https://www.youtube-nocookie.com/embed/${id}?rel=0`;

/** Embed del tráiler para el destacado: autoplay silenciado, en bucle y sin controles (se controla desde la app). */
export const trailerHeroEmbed = (id: string) =>
  `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&mute=1&controls=0&loop=1&playlist=${id}&modestbranding=1&rel=0&enablejsapi=1&playsinline=1&iv_load_policy=3&disablekb=1`;
