import { useEffect, useState } from "react";
import { fold } from "./match";

/**
 * Tráilers por título y temporada. trailers.json lo genera GitHub Actions
 * (scripts/update-trailers.mjs) a partir de TMDB; si no existe, se usan los
 * tráilers de la metadata (Cinemeta/AniList).
 */
export interface TrailerEntry {
  /** tráiler general del título */
  base?: string;
  /** tráiler de cada temporada: { "1": "<id de YouTube>", ... } */
  seasons?: Record<string, string>;
  /** cuándo se actualizó la entrada (ms), para refrescarla pasado un tiempo */
  at?: number;
}
export type TrailerIndex = Record<string, TrailerEntry>;

/** Clave normalizada (sin acentos, signos ni espacios) para buscar en trailers.json. */
export const titleKey = (name: string) => fold(name).replace(/\s+/g, "");

let indexPromise: Promise<TrailerIndex> | null = null;

export function loadTrailerIndex(): Promise<TrailerIndex> {
  if (!indexPromise) {
    indexPromise = fetch(`${import.meta.env?.BASE_URL ?? "./"}trailers.json`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : {}))
      .then((j) => (j && typeof j === "object" && !Array.isArray(j) ? (j as TrailerIndex) : {}))
      .catch(() => ({}));
  }
  return indexPromise;
}

/**
 * Tráiler a reproducir: primero el de la temporada pedida y, si no hay,
 * el general del título o el de la metadata. Prueba varios nombres (el de
 * la metadata y el del catálogo) porque trailers.json puede estar indexado
 * por cualquiera de ellos.
 */
export function resolveTrailer(
  index: TrailerIndex | null,
  names: (string | undefined)[],
  season?: number | undefined,
  fallback?: string | undefined,
): string | undefined {
  if (!index) return fallback;
  let base: string | undefined;
  for (const name of names) {
    if (!name) continue;
    const entry = index[titleKey(name)];
    if (!entry) continue;
    const bySeason = season != null ? entry.seasons?.[String(season)] : undefined;
    if (bySeason) return bySeason;
    base ??= entry.base;
  }
  return base ?? fallback;
}

/** Tráiler específico de una temporada (sin recurrir al general). */
export function resolveSeasonTrailer(
  index: TrailerIndex | null,
  names: (string | undefined)[],
  season?: number | undefined,
): string | undefined {
  if (!index || season == null) return undefined;
  for (const name of names) {
    if (!name) continue;
    const id = index[titleKey(name)]?.seasons?.[String(season)];
    if (id) return id;
  }
  return undefined;
}

/** Índice cargado en el componente (una sola descarga por sesión). */
export function useTrailerIndex(): TrailerIndex | null {
  const [index, setIndex] = useState<TrailerIndex | null>(null);
  useEffect(() => {
    let alive = true;
    loadTrailerIndex().then((i) => {
      if (alive) setIndex(i);
    });
    return () => {
      alive = false;
    };
  }, []);
  return index;
}

/* ---------- TMDB opcional desde el navegador ----------
 * Si el visitante guarda su clave de TMDB en Ajustes, los tráilers que falten
 * (sobre todo los de cada temporada) se piden a TMDB y se cachean aquí.
 * La clave nunca sale del navegador ni se incluye en el build.
 */
const TMDB_CACHE_KEY = "nofufa-tmdb-trailers-v1";
type TmdbCache = Record<string, { id?: string; at: number }>;
function readTmdbCache(): TmdbCache {
  try {
    return JSON.parse(localStorage.getItem(TMDB_CACHE_KEY) ?? "{}");
  } catch {
    return {};
  }
}
function writeTmdbCache(c: TmdbCache) {
  try {
    localStorage.setItem(TMDB_CACHE_KEY, JSON.stringify(c));
  } catch {
    /* lleno */
  }
}
const tmdbCacheKey = (names: (string | undefined)[], season?: number) =>
  `${titleKey(names.find(Boolean) ?? "")}:${season ?? "base"}`;

async function tmdbFetch(path: string, key: string, params: Record<string, string> = {}) {
  const u = new URL(`https://api.themoviedb.org/3${path}`);
  u.searchParams.set("api_key", key);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  const r = await fetch(u);
  if (!r.ok) throw new Error(String(r.status));
  return r.json();
}

async function pickTmdbVideo(path: string, key: string): Promise<string | undefined> {
  for (const language of ["es-ES", "en-US"]) {
    const j = await tmdbFetch(`${path}/videos`, key, { language });
    const list = (j.results ?? []).filter(
      (v: { site?: string; type?: string }) =>
        v.site === "YouTube" && (v.type === "Trailer" || v.type === "Teaser"),
    );
    if (!list.length) continue;
    const best =
      list.find((v: { type?: string; official?: boolean }) => v.type === "Trailer" && v.official) ??
      list.find((v: { type?: string }) => v.type === "Trailer") ??
      list[0];
    return best.key;
  }
  return undefined;
}

async function fetchTmdbTrailer(
  names: (string | undefined)[],
  season: number | undefined,
  key: string,
): Promise<string | undefined> {
  const cacheKey = tmdbCacheKey(names, season);
  const cache = readTmdbCache();
  const hit = cache[cacheKey];
  if (hit && Date.now() - hit.at < 7 * 24 * 3600_000) return hit.id;
  let found: { id: number; media_type: string } | null = null;
  for (const name of names) {
    if (found || !name) continue;
    const j = await tmdbFetch("/search/multi", key, {
      query: name,
      include_adult: "false",
      language: "es-ES",
    });
    const wanted = titleKey(name);
    const results = (j.results ?? []).filter(
      (r: { media_type?: string }) => r.media_type === "movie" || r.media_type === "tv",
    );
    found =
      results.find((r: { title?: string; name?: string }) => titleKey(r.title ?? r.name) === wanted) ??
      results.find((r: { title?: string; name?: string }) => {
        const n = titleKey(r.title ?? r.name);
        return n.startsWith(wanted) || wanted.startsWith(n);
      }) ??
      null;
  }
  let id: string | undefined;
  if (found) {
    id =
      found.media_type === "movie"
        ? await pickTmdbVideo(`/movie/${found.id}`, key)
        : (season != null ? await pickTmdbVideo(`/tv/${found.id}/season/${season}`, key) : undefined) ??
          (await pickTmdbVideo(`/tv/${found.id}`, key));
  }
  cache[cacheKey] = { id, at: Date.now() };
  writeTmdbCache(cache);
  return id;
}

/** Tráiler de TMDB para estos nombres/temporada (si hay clave guardada). */
export function useTmdbTrailer(
  names: (string | undefined)[],
  season: number | undefined,
  apiKey: string | undefined,
): string | undefined {
  const [id, setId] = useState<string | undefined>(undefined);
  const nameKey = names.filter(Boolean).join("|");
  useEffect(() => {
    let alive = true;
    setId(undefined);
    if (!apiKey?.trim() || !nameKey) return;
    fetchTmdbTrailer(names, season, apiKey.trim())
      .then((x) => {
        if (alive) setId(x);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nameKey, season, apiKey]);
  return id;
}
