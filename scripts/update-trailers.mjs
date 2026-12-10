// Descarga tráilers de TMDB para cada título del catálogo y los guarda en
// public/trailers.json: un tráiler general por título y uno por temporada.
// Necesita el secreto TMDB_API_KEY (gratis en themoviedb.org).
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const KEY = process.env.TMDB_API_KEY;
if (!KEY) {
  console.error("Falta el secreto TMDB_API_KEY");
  process.exit(1);
}

const OUT = "public/trailers.json";
const MAX = Number(process.env.TRAILERS_MAX ?? 40);
const REFRESH_DAYS = 30;
const now = Date.now();
let index = {};
try {
  if (existsSync(OUT)) index = JSON.parse(readFileSync(OUT, "utf8")) || {};
} catch {
  index = {};
}

const norm = (s) =>
  String(s ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");

/** Nombre de serie/película a partir del título de un archivo de LuluStream. */
function cleanName(raw) {
  return String(raw ?? "")
    .replace(/\.[a-z0-9]{2,4}$/i, "")
    .replace(/\bS\d{1,2}\s*[ ._-]?\s*E\d{1,4}\b/gi, "")
    .replace(/\b\d{1,2}x\d{1,3}\b/g, "")
    .replace(/\b(?:cap(?:itulo|ítulo)?|ep(?:isodio|isode)?)\s*[ ._-]?\d{1,4}\b/gi, "")
    .replace(/[[(](?:lat|esp|eng|jap|vose|dual|1080p|720p|480p|4k|hd)[^\])]*[\])]/gi, "")
    .replace(/\s+/g, " ")
    .trim();
}

const readJson = (f) => {
  try {
    return JSON.parse(readFileSync(f, "utf8"));
  } catch {
    return [];
  }
};

/** Títulos únicos del catálogo: nombre normalizado -> { name, kind? }. */
const catalog = new Map();
function addTitle(name, kind) {
  const clean = String(name ?? "").trim();
  if (!clean) return;
  const key = norm(clean);
  if (!key) return;
  const prev = catalog.get(key);
  catalog.set(key, { name: prev?.name ?? clean, kind: prev?.kind ?? kind });
}
for (const f of ["anime.json", "pelisflix.json", "verhora.json"]) {
  for (const t of readJson(`public/${f}`)) {
    const kind = t?.kind === "movie" ? "movie" : "tv";
    addTitle(t?.name, kind);
    addTitle(t?.meta?.title, kind);
  }
}
for (const v of readJson("public/videos.json")) addTitle(cleanName(v?.title), undefined);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let requests = 0;
// Admite la API key v3 (api_key=) o el token de lectura v4 (Authorization: Bearer).
const BEARER = KEY.split(".").length === 3;
async function tmdb(path, params = {}) {
  const u = new URL(`https://api.themoviedb.org/3${path}`);
  if (!BEARER) u.searchParams.set("api_key", KEY);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, String(v));
  requests++;
  const headers = { Accept: "application/json" };
  if (BEARER) headers.Authorization = `Bearer ${KEY}`;
  const r = await fetch(u, { headers });
  if (!r.ok) throw new Error(`TMDB ${r.status} en ${path}`);
  return r.json();
}

/** Primer tráiler/teaser de YouTube de un título, temporada, película... */
async function pickVideo(path) {
  for (const language of ["es-ES", "en-US"]) {
    const j = await tmdb(`${path}/videos`, { language });
    const list = (j.results ?? []).filter(
      (v) => v.site === "YouTube" && (v.type === "Trailer" || v.type === "Teaser"),
    );
    if (!list.length) continue;
    const best =
      list.find((v) => v.type === "Trailer" && v.official) ??
      list.find((v) => v.type === "Trailer") ??
      list[0];
    return best.key;
  }
  return undefined;
}

/** Busca el título en TMDB y acepta solo coincidencias razonables. */
async function findTmdb(name, kindHint) {
  const j = await tmdb("/search/multi", { query: name, include_adult: "false", language: "es-ES" });
  const key = norm(name);
  const results = (j.results ?? []).filter((r) => r.media_type === "movie" || r.media_type === "tv");
  const ranked = results.map((r) => ({ r, n: norm(r.title ?? r.name) }));
  const sameKind = ranked.filter(({ r }) => !kindHint || r.media_type === kindHint);
  const pool = sameKind.length ? sameKind : ranked;
  return (
    pool.find(({ n }) => n === key)?.r ??
    pool.find(({ n }) => n.startsWith(key) || key.startsWith(n))?.r ??
    null
  );
}

let done = 0;
for (const [key, info] of catalog) {
  if (done >= MAX) break;
  const prev = index[key];
  const fresh = prev?.at && now - prev.at < REFRESH_DAYS * 24 * 3600_000;
  if (fresh && (prev.base || prev.seasons)) continue;
  try {
    const found = await findTmdb(info.name, info.kind);
    if (!found) continue;
    const entry = { at: now };
    if (found.media_type === "movie") {
      entry.base = await pickVideo(`/movie/${found.id}`);
    } else {
      entry.base = await pickVideo(`/tv/${found.id}`);
      const details = await tmdb(`/tv/${found.id}`, { language: "es-ES" });
      const seasons = (details.seasons ?? [])
        .map((x) => x.season_number)
        .filter((n) => n > 0)
        .slice(0, 30);
      const map = {};
      for (const n of seasons) {
        const id = await pickVideo(`/tv/${found.id}/season/${n}`);
        if (id) map[String(n)] = id;
      }
      if (Object.keys(map).length) entry.seasons = map;
    }
    if (entry.base || entry.seasons) index[key] = entry;
    done++;
    await sleep(80);
  } catch (e) {
    console.error(`${info.name}:`, e.message);
  }
}

writeFileSync(OUT, JSON.stringify(index, null, 2));
console.log(`OK: ${done} títulos actualizados (${requests} peticiones), ${Object.keys(index).length} en ${OUT}`);
