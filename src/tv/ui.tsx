import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, Play, X } from "lucide-react";
import type { Episode, Title } from "./types";
import { cleanName } from "./library";
import { useStore } from "./store";

export const KIND_LABEL = {
  series: "Serie",
  movie: "Película",
  anime: "Anime",
  video: "Vídeo",
} as const;

export type Density = "compact" | "normal" | "large";

/** Anchos de tarjeta según la densidad elegida en Ajustes. */
export const CARD_WIDTH: Record<Density, string> = {
  compact: "w-40 sm:w-52 lg:w-60",
  normal: "w-52 sm:w-64 lg:w-72",
  large: "w-64 sm:w-80 lg:w-96",
};
export const POSTER_WIDTH: Record<Density, string> = {
  compact: "w-20 sm:w-24 lg:w-28",
  normal: "w-28 sm:w-36 lg:w-44",
  large: "w-36 sm:w-44 lg:w-56",
};
export const DENSITY_GRID: Record<Density, string> = {
  compact:
    "grid-cols-[repeat(auto-fill,minmax(5rem,1fr))] sm:grid-cols-[repeat(auto-fill,minmax(7rem,1fr))] lg:grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))]",
  normal:
    "grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))] sm:grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] lg:grid-cols-[repeat(auto-fill,minmax(11rem,1fr))]",
  large:
    "grid-cols-[repeat(auto-fill,minmax(8rem,1fr))] sm:grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] lg:grid-cols-[repeat(auto-fill,minmax(14rem,1fr))]",
};

/** Episodios vistos / total, para la insignia de progreso de las tarjetas. */
function watchedCount(t: Title, watched: Record<string, boolean>) {
  const total = t.episodes.length;
  return { total, seen: total > 0 ? t.episodes.filter((e) => watched[e.id]).length : 0 };
}

export function poster(t: Title) {
  return t.meta?.poster ?? t.images?.poster ?? t.images?.folder ?? t.images?.cover;
}
export function backdrop(t: Title) {
  // Arte horizontal alternativo (fanart/background) para carruseles y tarjetas 16:9;
  // solo si no hay, se recurre a la portada vertical principal.
  return t.meta?.background ?? t.images?.fanart ?? t.images?.background ?? poster(t);
}

/* ---------- miniaturas de episodio (cola con 2 a la vez) ---------- */
const thumbCache = new Map<string, Promise<string | null>>();
let running = 0;
const queue: (() => void)[] = [];
function runQueued<T>(fn: () => Promise<T>): Promise<T> {
  return new Promise((res, rej) => {
    const go = () => {
      running++;
      fn()
        .then(res, rej)
        .finally(() => {
          running--;
          queue.shift()?.();
        });
    };
    if (running < 2) go();
    else queue.push(go);
  });
}
export function useThumb(ep?: Episode, fallback?: string) {
  const [url, setUrl] = useState<string | undefined>(fallback);
  useEffect(() => {
    setUrl(fallback);
    if (!ep?.path || !window.nofufa || fallback) return;
    let alive = true;
    if (!thumbCache.has(ep.path))
      thumbCache.set(
        ep.path,
        runQueued(() => window.nofufa!.thumb(ep.path!)),
      );
    thumbCache.get(ep.path)!.then((u) => {
      if (alive && u) setUrl(u);
    });
    return () => {
      alive = false;
    };
  }, [ep?.path, fallback]);
  return url;
}

function imageCandidates(src?: string): string[] {
  if (!src) return [];
  const out = [src];
  const m = src.match(/^(https?:\/\/)(live|images)\.metahub\.space\/poster\/(small|medium|large)\/([^/]+)\/img/i);
  if (m) {
    const proto = m[1];
    const id = m[4];
    for (const host of ["images.metahub.space", "live.metahub.space"]) {
      for (const size of ["large", "medium", "small"]) {
        const url = `${proto}${host}/poster/${size}/${id}/img`;
        if (!out.includes(url)) out.push(url);
      }
    }
  }
  return out;
}

export function Art({
  src,
  alt,
  className = "",
  bare = false,
  onError,
}: {
  src?: string | undefined;
  alt: string;
  className?: string;
  bare?: boolean;
  onError?: (() => void) | undefined;
}) {
  const candidates = useMemo(() => imageCandidates(src), [src]);
  const [idx, setIdx] = useState(0);
  useEffect(() => setIdx(0), [src]);
  const [bad, setBad] = useState(false);
  useEffect(() => setBad(false), [src]);
  const current = candidates[idx];
  if (!current || (bad && !onError && idx >= candidates.length - 1)) {
    return (
      <div className={`bg-art-fallback grid place-items-center p-3 text-center ${className}`}>
        {!bare && (
          <span className="line-clamp-3 text-lg font-bold uppercase leading-tight tracking-tight text-foreground/80">
            {cleanName(alt)}
          </span>
        )}
      </div>
    );
  }
  return (
    <img
      src={current}
      alt={alt}
      loading="eager"
      onError={() => {
        if (idx < candidates.length - 1) {
          setIdx((i) => i + 1);
        } else if (onError) {
          onError();
        } else {
          setBad(true);
        }
      }}
      className={`object-cover ${className}`}
    />
  );
}

export function Progress({ value, className = "" }: { value: number; className?: string }) {
  if (!(value > 0)) return null;
  return (
    <div className={`h-1 overflow-hidden bg-foreground/25 ${className}`}>
      <div className="h-full bg-primary" style={{ width: `${Math.min(100, value * 100)}%` }} />
    </div>
  );
}

/** Permite desplazar una fila manteniendo pulsado el ratón y arrastrando. */
export function useDragScroll<T extends HTMLElement>(ref: React.RefObject<T | null>) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let down = false, moved = false, startX = 0, startLeft = 0;
    const onDown = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || e.button !== 0) return;
      down = true; moved = false; startX = e.clientX; startLeft = el.scrollLeft;
    };
    const onMove = (e: PointerEvent) => {
      if (!down) return;
      const dx = e.clientX - startX;
      if (!moved && Math.abs(dx) > 5) {
        moved = true;
        el.style.scrollBehavior = "auto";
        el.style.cursor = "grabbing";
        el.style.userSelect = "none";
      }
      if (moved) el.scrollLeft = startLeft - dx;
    };
    const onUp = () => {
      if (!down) return;
      down = false;
      el.style.scrollBehavior = "";
      el.style.cursor = "";
      el.style.userSelect = "";
    };
    const onClick = (e: MouseEvent) => {
      if (moved) { e.preventDefault(); e.stopPropagation(); moved = false; }
    };
    const onDrag = (e: DragEvent) => e.preventDefault();
    el.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    el.addEventListener("click", onClick, true);
    el.addEventListener("dragstart", onDrag);
    return () => {
      el.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      el.removeEventListener("click", onClick, true);
      el.removeEventListener("dragstart", onDrag);
    };
  }, [ref]);
}

export function Row({
  title,
  children,
  action,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  const sc = useRef<HTMLDivElement>(null);
  useDragScroll(sc);
  const by = (d: number) =>
    sc.current?.scrollBy({ left: d * sc.current.clientWidth * 0.85, behavior: "smooth" });
  return (
    <section className="group/row relative">
      <div className="mb-1 flex items-baseline gap-4 px-4 sm:mb-2 sm:px-8 lg:px-12">
        <h2 className="text-base font-bold sm:text-xl">{title}</h2>
        {action}
      </div>
      <div
        ref={sc}
        className="scrollbar-none flex cursor-grab gap-2 overflow-x-auto scroll-smooth px-4 pb-5 pt-2 sm:gap-3 sm:px-8 sm:pb-6 lg:px-12"
      >
        {children}
      </div>
      <button
        aria-label="Anterior"
        onClick={() => by(-1)}
        className="absolute bottom-6 left-0 top-11 hidden w-11 place-items-center bg-background/60 opacity-0 transition group-hover/row:opacity-100 md:grid"
      >
        <ChevronLeft className="size-8" />
      </button>
      <button
        aria-label="Siguiente"
        onClick={() => by(1)}
        className="absolute bottom-6 right-0 top-11 hidden w-11 place-items-center bg-background/60 opacity-0 transition group-hover/row:opacity-100 md:grid"
      >
        <ChevronRight className="size-8" />
      </button>
    </section>
  );
}

/** Tarjeta horizontal 16:9 estilo Prime. */
export function Card({
  t,
  onOpen,
  sub,
  progress,
  onRemove,
  onPlay,
  thumbEp,
}: {
  t: Title;
  onOpen: () => void;
  sub?: string;
  progress?: number;
  onRemove?: () => void;
  onPlay?: () => void;
  thumbEp?: Episode | undefined;
}) {
  const bg = backdrop(t);
  const th = useThumb(bg ? undefined : thumbEp);
  const img = bg ?? th;
  const s = useStore();
  const { total, seen } = watchedCount(t, s.watched);
  return (
    <div className={`group/card relative shrink-0 ${CARD_WIDTH[s.settings.density ?? "normal"]}`}>
      <button
        onClick={onOpen}
        className="card-frame block w-full overflow-hidden rounded-lg bg-card text-left outline-none ring-primary transition duration-200 focus-visible:ring-4 group-hover/card:scale-[1.04] group-hover/card:shadow-2xl"
      >
        <div className="relative aspect-video">
          <Art src={img} alt={t.meta?.title ?? t.name} className="absolute inset-0 size-full" />
          <div className="bg-card-fade absolute inset-0 opacity-0 transition group-hover/card:opacity-100" />
          {total > 1 && (
            <span
              className="absolute bottom-2 right-2 rounded bg-background/85 px-1.5 py-0.5 text-[10px] font-bold text-foreground"
              title={`${seen} de ${total} episodios vistos`}
            >
              {seen}/{total}
            </span>
          )}
          <p className="absolute bottom-2 left-3 right-14 truncate text-sm font-bold opacity-0 transition group-hover/card:opacity-100">
            {t.meta?.title ?? t.name}
          </p>
        </div>
        <Progress value={progress ?? 0} />
      </button>
      {sub && <p className="mt-2 truncate text-sm text-muted-foreground">{sub}</p>}
      {onPlay && (
        <button
          onClick={onPlay}
          aria-label="Reproducir"
          className="absolute left-3 top-3 grid size-10 place-items-center rounded-full bg-foreground text-background opacity-0 transition group-hover/card:opacity-100"
        >
          <Play className="size-5 fill-current" />
        </button>
      )}
      {onRemove && (
        <button
          onClick={onRemove}
          aria-label="Quitar de Seguir viendo"
          title="Quitar de Seguir viendo"
          className="absolute right-2 top-2 grid size-8 place-items-center rounded-full bg-background/80 opacity-0 transition hover:bg-destructive group-hover/card:opacity-100"
        >
          <X className="size-4" />
        </button>
      )}
    </div>
  );
}

/** Póster del título; si no hay carátula usa un fotograma del primer episodio. */
export function PosterArt({ t, className = "" }: { t: Title; className?: string }) {
  const p = poster(t);
  const th = useThumb(p ? undefined : t.episodes[0]);
  return <Art src={p ?? th} alt={t.meta?.title ?? t.name} className={className} />;
}

/** Tarjeta vertical (póster). */
export function PosterCard({ t, onOpen }: { t: Title; onOpen: () => void }) {
  const s = useStore();
  const { total, seen } = watchedCount(t, s.watched);
  return (
    <button
      onClick={onOpen}
      className={`group/card shrink-0 text-left outline-none ${POSTER_WIDTH[s.settings.density ?? "normal"]}`}
    >
      <div className="card-frame relative aspect-[2/3] overflow-hidden rounded-lg bg-card ring-primary transition duration-200 group-hover/card:scale-[1.04] group-focus-visible/card:ring-4">
        <PosterArt t={t} className="absolute inset-0 size-full" />
        {total > 1 && (
          <span
            className="absolute bottom-1.5 right-1.5 rounded bg-background/85 px-1.5 py-0.5 text-[10px] font-bold text-foreground"
            title={`${seen} de ${total} episodios vistos`}
          >
            {seen}/{total}
          </span>
        )}
      </div>
      <p className="mt-2 truncate text-xs font-semibold sm:text-sm">{t.meta?.title ?? t.name}</p>
      <p className="truncate text-xs text-muted-foreground">
        {KIND_LABEL[t.kind]}
        {t.meta?.year ? ` · ${t.meta.year}` : ""}
      </p>
    </button>
  );
}
