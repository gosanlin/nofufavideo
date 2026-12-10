import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FolderOpen, RefreshCw, Search, Settings, X, ChevronDown, ArrowLeft, Trash2, FolderPlus, Home as HomeIcon, Film, Tv, Sparkles, Bookmark, Plus, Pencil, History as HistoryIcon, Download, Upload, RotateCcw } from "lucide-react";
import type { Episode, Keys, Meta, Title } from "./types";
import { demoTitles, shuffleQueue, slugMap, titlesFromRoots } from "./library";
import {
  EMPTY_FILTER,
  applyOverride,
  filterTitles,
  genresOf,
  loadOverrides,
  saveOverride,
  type LibFilter,
  type Overrides,
} from "./features";
import { useTvNavigation } from "./tvnav";
import { fetchMeta, clearMetaCache } from "./metadata";
import { actions, useStore, getProfiles, getActiveProfileId, createProfile, updateProfile, deleteProfile, switchProfile } from "./store";
import type { Profile } from "./store";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { Home, Browse } from "./Home";
import { TitlePage } from "./TitlePage";
import { Player } from "./Player";
import logo from "./logo.png";
import { loadLulu, readCatalogCache } from "./lulu";
import { loadVerHora } from "./verhora";
import { mergeTitles } from "./merge";

type Page = "home" | "movie" | "series" | "anime" | "video" | "list" | "search" | "title" | "history";
interface View {
  page: Page;
  id?: string;
  /** episodio concreto para enlaces profundos: t1e5 = temporada 1, episodio 5 */
  ep?: string;
}
interface Playing {
  epId: string;
  titleId: string;
  at: number;
  queue: string[] | null;
  /** episodios ya vistos en la emisión aleatoria, para poder volver atrás */
  history?: string[];
}

const NAV: [Page, string, typeof HomeIcon][] = [
  ["home", "Inicio", HomeIcon],
  ["movie", "Películas", Film],
  ["series", "Series", Tv],
  ["anime", "Anime", Sparkles],
];

const PAGES: Page[] = ["home", "movie", "series", "anime", "video", "list", "search", "title", "history"];

/** Clave de episodio para la URL: t1e5 = temporada 1, episodio 5. */
export const epKey = (e: { season: number; number: number }) => `t${e.season}e${e.number}`;
export const parseEpKey = (k: string): { season: number; number: number } | null => {
  const m = k.match(/^t(\d+)e(\d+)$/i);
  return m ? { season: Number(m[1]), number: Number(m[2]) } : null;
};

/** Ruta en la URL (#/series, #/title/abc, #/title/abc/t1e5) para que F5 mantenga la página en GitHub Pages. */
export function viewFromHash(h: string): View {
  const [p, ...rest] = h.replace(/^#\/?/, "").split("/");
  const page = PAGES.includes(p as Page) ? (p as Page) : "home";
  const id = rest.length ? decodeURIComponent(rest[0]!) : undefined;
  const ep = rest.length > 1 ? decodeURIComponent(rest[1]!) : undefined;
  if (page === "title" && !id) return { page: "home" };
  return id ? (page === "title" && ep ? { page, id, ep } : { page, id }) : { page };
}
export const hashFromView = (v: View) =>
  v.page === "home"
    ? "#/"
    : `#/${v.page}${v.id ? "/" + encodeURIComponent(v.id) : ""}${v.page === "title" && v.ep ? "/" + encodeURIComponent(v.ep) : ""}`;

export function TvApp() {
  const s = useStore();
  const [titles, setTitles] = useState<Title[]>([]);
  const [view, setView] = useState<View>(() =>
    typeof window === "undefined" ? { page: "home" } : viewFromHash(window.location.hash),
  );
  useEffect(() => {
    const h = hashFromView(view);
    if (window.location.hash !== h) window.history.pushState(null, "", h);
  }, [view]);
  useEffect(() => {
    const on = () => setView(viewFromHash(window.location.hash));
    window.addEventListener("popstate", on);
    return () => window.removeEventListener("popstate", on);
  }, []);
  const [history, setHistory] = useState<View[]>([]);
  const [q, setQ] = useState("");
  const [play, setPlay] = useState<Playing | null>(null);
  const [roots, setRoots] = useState<string[]>([]);
  const root = roots[0] ?? null;
  const [ov, setOv] = useState<Overrides>({});
  const [heights, setHeights] = useState<Record<string, number>>({});
  const [filter, setFilter] = useState<LibFilter>(EMPTY_FILTER);
  const [playHidden, setPlayHidden] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [profilesOpen, setProfilesOpen] = useState(false);
  const [manageProfiles, setManageProfiles] = useState(false);
  const [addingProfile, setAddingProfile] = useState(false);
  const [listMenuOpen, setListMenuOpen] = useState(false);
  const [newProfileName, setNewProfileName] = useState("");
  const [newProfileAvatar, setNewProfileAvatar] = useState("");
  const [cropSrc, setCropSrc] = useState<string | null>(null);
  const [cropProfileId, setCropProfileId] = useState<string | null>(null);
  const [cropZoom, setCropZoom] = useState(1);
  const [cropX, setCropX] = useState(0);
  const [cropY, setCropY] = useState(0);
  const cropImgRef = useRef<HTMLImageElement | null>(null);
  const consumedDeepLink = useRef<string | null>(null);
  const profiles = getProfiles();
  const activeProfileId = getActiveProfileId();
  const activeProfile = profiles.find((p) => p.id === activeProfileId) ?? profiles[0];
  const [loading, setLoading] = useState(true);
  const [syncAt, setSyncAt] = useState<number | null>(null);
  const [scrolled, setScrolled] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [catalogMsg, setCatalogMsg] = useState("");
  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove("theme-light", "theme-hc", "theme-amoled", "theme-custom");
    if (s.settings.theme && s.settings.theme !== "dark") root.classList.add(`theme-${s.settings.theme}`);
    if (s.settings.primaryColor) root.style.setProperty("--primary", s.settings.primaryColor);
    else root.style.removeProperty("--primary");
    // tema personalizado
    if (s.settings.theme === "custom") {
      for (const [k, v] of Object.entries(s.settings.customTheme ?? {})) {
        root.style.setProperty(k, v);
      }
    }
    // logo hue
    const logoEl = document.querySelector(".app-logo") as HTMLElement | null;
    if (logoEl) logoEl.style.filter = `hue-rotate(${s.settings.logoHue || 0}deg) saturate(1.2)`;
  }, [s.settings.theme, s.settings.primaryColor, s.settings.customTheme, s.settings.logoHue]);

  // Zoom de texto global: la interfaz usa rem, así que basta con cambiar el tamaño base.
  useEffect(() => {
    document.documentElement.style.fontSize = `${Math.round(16 * (s.settings.fontScale || 1))}px`;
  }, [s.settings.fontScale]);

  const main = useRef<HTMLDivElement>(null);

  const META_ALIASES: Record<string, string> = {
    "Hora de Aventura": "Adventure Time",
    "Hora de Aventura: Fionna y Cake": "Adventure Time: Fionna and Cake",
    "Hora de Aventura: Misiones Secundarias": "Adventure Time: Side Quests",
    "Hora de Aventura: Tierras Lejanas": "Adventure Time: Distant Lands",
  };
  const enrich = useCallback((list: Title[]) => {
    const o = loadOverrides();
    list.forEach((t) => {
      if (o[t.id]) return; // corregido a mano: no se vuelve a buscar
      if (t.meta?.source === "local" && t.meta.description && t.images?.poster) return;
      const searchName = META_ALIASES[t.name] ?? t.name;
      fetchMeta(searchName, t.kind)
        .then((meta) => {
          if (!meta) return;
          setTitles((cs) =>
            cs.map((x) =>
              x.id === t.id
                ? {
                    ...x,
                    meta: {
                      ...meta,
                      title: x.id.startsWith("verhora-") ? t.name : meta.title,
                      ...(x.meta?.source === "local" ? x.meta : {}),
                      kind: x.kind === "anime" || meta.kind === "anime" ? "anime" : (x.meta?.source === "local" ? x.meta?.kind : meta.kind) ?? meta.kind,
                    },
                    kind: x.kind === "anime" || meta.kind === "anime" ? "anime" : x.kind,
                  }
                : x,
            ),
          );
        })
        .catch(() => {});
    });
  }, []);

  const load = useCallback(
    (list: Title[]) => {
      setTitles(list);
      enrich(list);
    },
    [enrich],
  );
  /** Resolución de cada título (primer archivo), en segundo plano, para el filtro 4K/1080p. */
  const probeHeights = useCallback(async (list: Title[]) => {
    const b = window.nofufa;
    if (!b) return;
    const todo = list.filter((t) => t.episodes[0]?.path);
    let i = 0;
    const worker = async () => {
      while (i < todo.length) {
        const t = todo[i++]!;
        const p = await b.probe(t.episodes[0]!.path!).catch(() => null);
        if (p?.height) setHeights((h) => ({ ...h, [t.id]: p.height }));
      }
    };
    await Promise.all([worker(), worker()]);
  }, []);
  const rescan = useCallback(
    async (rs: string[]) => {
      setLoading(true);
      try {
        const list = rs.length ? await titlesFromRoots(rs) : [];
        load(list);
        probeHeights(list);
      } finally {
        setLoading(false);
      }
    },
    [load, probeHeights],
  );

  useEffect(() => {
    setOv(loadOverrides());
    const b = window.nofufa;
    if (b)
      (b.getRoots ? b.getRoots() : b.getRoot().then((r) => (r ? [r] : []))).then((rs) => {
        if (rs.length) {
          setRoots(rs);
          rescan(rs);
        } else enrich(titles);
        setLoading(false);
      });
    else loadCatalog();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Catálogo online de Luluvido (GitHub Pages). Si está vacío se muestra contenido de muestra. */
  const loadCatalog = async (fresh = false) => {
    setLoading(true);
    try {
      if (fresh) clearMetaCache();
      const [lulu, verhora] = await Promise.all([loadLulu(fresh), loadVerHora(fresh)]);
      const list = mergeTitles([...verhora, ...lulu]);
      setSyncAt(readCatalogCache()?.at ?? null);
      load(list.length ? list : demoTitles());
      if (fresh) setCatalogMsg(list.length ? `Catálogo actualizado: ${list.length} títulos.` : "No se encontraron vídeos.");
    } catch {
      load(demoTitles());
    } finally {
      setLoading(false);
    }
  };
  const pickFolder = async () => {
    const b = window.nofufa;
    if (b) {
      const rs = b.addRoot ? await b.addRoot() : await b.pickFolder().then((r) => (r ? [r] : null));
      if (rs) {
        setRoots(rs);
        rescan(rs);
        go({ page: "home" });
      }
    } else loadCatalog(true);
  };
  const removeRoot = async (r: string) => {
    const b = window.nofufa;
    if (!b?.removeRoot) return;
    const rs = await b.removeRoot(r);
    setRoots(rs);
    rescan(rs);
  };
  const fixMeta = (id: string, m: Meta | null) => {
    saveOverride(id, m);
    setOv(loadOverrides());
    if (!m) {
      const t = titles.find((x) => x.id === id);
      if (t) {
        setTitles((cs) => cs.map((x) => (x.id === id ? { ...x, meta: undefined } : x)));
        enrich([t]);
      }
    }
  };

  const go = (v: View) => {
    setHistory((h) => [...h, view].slice(-30));
    setView(v);
    main.current?.scrollTo(0, 0);
  };
  const back = () => {
    setHistory((h) => {
      const p = h[h.length - 1];
      if (p) setView(p);
      return h.slice(0, -1);
    });
  };
  const open = (t: Title) => go({ page: "title", id: slugs.get(t.id) ?? t.id });

  // la corrección manual ("Corregir datos") manda sobre los datos automáticos
  const shown = useMemo(() => titles.map((t) => applyOverride(t, ov)), [titles, ov]);
  const byId = useMemo(() => new Map(shown.map((t) => [t.id, t])), [shown]);
  // URL con el nombre del título (#/title/adventure-time) en vez de su código interno
  const slugs = useMemo(() => slugMap(titles), [titles]);
  const bySlug = useMemo(() => new Map([...slugs].map(([id, sl]) => [sl, id])), [slugs]);
  const allEps = useMemo(() => titles.flatMap((t) => t.episodes), [titles]);
  const epById = useMemo(() => new Map(allEps.map((e) => [e.id, e])), [allEps]);

  const startEp = (ep: Episode, at = 0) => {
    setPlayHidden(false);
    if (document.pictureInPictureElement) document.exitPictureInPicture().catch(() => {});
    startPlay(ep, at);
  };
  const startPlay = (ep: Episode, at: number) =>
    setPlay({ epId: ep.id, titleId: ep.titleId, at: s.settings.resume ? at : 0, queue: null });
  const cur = play ? epById.get(play.epId) : undefined;
  const curTitle = cur ? byId.get(cur.titleId) : undefined;
  const nextEp = useMemo(() => {
    if (!play || !cur || !curTitle) return undefined;
    if (play.queue) return epById.get(play.queue[0] ?? "") ?? undefined;
    const i = curTitle.episodes.findIndex((e) => e.id === cur.id);
    return curTitle.episodes[i + 1];
  }, [play, cur, curTitle, epById]);
  const prevEp = useMemo(() => {
    if (!play || !cur || !curTitle) return undefined;
    if (play.queue) return epById.get(play.history?.[play.history.length - 1] ?? "") ?? undefined;
    const i = curTitle.episodes.findIndex((e) => e.id === cur.id);
    return i > 0 ? curTitle.episodes[i - 1] : undefined;
  }, [play, cur, curTitle, epById]);

  const goPrev = () =>
    setPlay((p) => {
      if (!p || !prevEp) return p;
      if (p.queue)
        return {
          epId: prevEp.id,
          titleId: prevEp.titleId,
          at: 0,
          queue: [p.epId, ...p.queue],
          history: (p.history ?? []).slice(0, -1),
        };
      return { epId: prevEp.id, titleId: prevEp.titleId, at: s.progress[prevEp.id]?.t ?? 0, queue: null };
    });

  const goNext = () =>
    setPlay((p) => {
      if (!p) return p;
      if (p.queue) {
        let qu = p.queue;
        if (!qu.length) qu = shuffleQueue(poolFor(), Math.random, p.epId);
        const id = qu[0];
        if (!id) return null;
        return {
          epId: id,
          titleId: epById.get(id)!.titleId,
          at: 0,
          queue: qu.slice(1),
          history: [...(p.history ?? []), p.epId].slice(-50),
        };
      }
      return nextEp
        ? {
            epId: nextEp.id,
            titleId: nextEp.titleId,
            at: s.progress[nextEp.id]?.t ?? 0,
            queue: null,
          }
        : null;
    });
  const poolFor = () => allEps.map((e) => e.id);
  const randomNow = () => {
    if (!cur) return;
    const pool = play?.queue
      ? allEps
      : (curTitle?.episodes ?? allEps);
    const others = pool.filter((e) => e.id !== cur.id);
    const e = others[Math.floor(Math.random() * others.length)];
    if (e) setPlay((p) => p && { ...p, epId: e.id, titleId: e.titleId, at: 0 });
  };

  const filtered = (k: Page) => {
    if (k === "list") return s.watchlist.map((id) => byId.get(id)).filter(Boolean) as Title[];
    if (k === "search") {
      const n = q.trim().toLowerCase();
      return n
        ? shown.filter((t) =>
            [
              t.name,
              t.meta?.title,
              ...(t.meta?.genres ?? []),
              ...t.episodes.map((e) => e.name),
            ].some((x) => x?.toLowerCase().includes(n)),
          )
        : [];
    }
    return shown.filter((t) => t.kind === k);
  };
  useEffect(() => setFilter(EMPTY_FILTER), [view.page]);
  useTvNavigation({
    enabled: s.settings.tvMode,
    playerOpen: !!play && !playHidden,
    onBack: () => {
      if (settingsOpen) setSettingsOpen(false);
      else back();
    },
  });
  const HEAD: Record<string, string> = {
    movie: "Películas",
    series: "Series",
    anime: "Anime",
    list: "Mi lista",
    search: q ? `Resultados para “${q}”` : "Buscar",
  };
  const titleView =
    view.page === "title" ? byId.get(bySlug.get(view.id!) ?? view.id!) : undefined;

  // Enlace profundo #/title/slug/t1e5: abre el episodio una sola vez y deja la URL del título.
  useEffect(() => {
    if (view.page !== "title" || !view.ep || !titleView) return;
    const key = `${view.id}:${view.ep}`;
    if (consumedDeepLink.current === key) return;
    const target = parseEpKey(view.ep);
    if (!target) return;
    const ep = titleView.episodes.find(
      (e) => e.season === target.season && e.number === target.number,
    );
    if (!ep) return;
    consumedDeepLink.current = key;
    startEp(ep, 0);
    setView({ page: "title", id: view.id });
  }, [view, titleView]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="h-screen bg-background text-foreground">
      <header
        className={`fixed inset-x-0 top-0 z-40 flex h-14 items-center gap-3 px-4 transition-colors sm:h-16 sm:gap-6 sm:px-8 lg:px-12 ${scrolled || view.page !== "home" ? "bg-nav" : "bg-nav-fade"}`}
      >
        {history.length > 0 && view.page === "title" && (
          <button onClick={back} aria-label="Atrás" className="text-muted-foreground hover:text-foreground">
            <ArrowLeft className="size-5" />
          </button>
        )}
        <button
          onClick={() => go({ page: "home" })}
          className={`flex shrink-0 items-center gap-2 ${searchOpen ? "hidden sm:flex" : ""}`}
        >
          <img src={logo} alt="" className="app-logo size-7 rounded-full sm:size-8" />
          <span className="text-base font-extrabold tracking-tight sm:text-lg">
            Nofufa<span className="text-primary"> Video</span>
          </span>
        </button>
        <nav className="hidden items-center gap-1 md:flex">
          {NAV.map(([p, l]) => (
            <button
              key={p}
              onClick={() => go({ page: p })}
              className={`nav-link ${view.page === p ? "nav-link-active" : ""}`}
            >
              {l}
            </button>
          ))}
        </nav>
        <div className="ml-auto flex min-w-0 items-center gap-1 sm:gap-2">
          <label
            className={`h-9 min-w-0 items-center gap-2 rounded-md bg-foreground/10 px-3 focus-within:ring-2 focus-within:ring-primary ${searchOpen ? "flex" : "hidden sm:flex"}`}
          >
            <Search className="size-4 shrink-0 text-muted-foreground" />
            <input
              value={q}
              autoFocus={searchOpen}
              onChange={(e) => {
                setQ(e.target.value);
                if (view.page !== "search") go({ page: "search" });
              }}
              placeholder="Buscar"
              className="w-full min-w-0 bg-transparent text-sm outline-none placeholder:text-muted-foreground sm:w-44"
            />
            {(q || searchOpen) && (
              <button
                onClick={() => {
                  setQ("");
                  setSearchOpen(false);
                }}
                aria-label="Borrar búsqueda"
              >
                <X className="size-4" />
              </button>
            )}
          </label>
          {!searchOpen && (
            <button
              onClick={() => setSearchOpen(true)}
              aria-label="Buscar"
              className="grid size-9 place-items-center rounded-full hover:bg-foreground/10 sm:hidden"
            >
              <Search className="size-5" />
            </button>
          )}
          <div className="relative shrink-0">
            <button
              onClick={() => setListMenuOpen((o) => !o)}
              aria-label="Mi lista"
              title="Mi lista"
              className={`bookmark-btn ${view.page === "list" || listMenuOpen ? "bookmark-btn-active" : ""}`}
            >
              <Bookmark className="size-4" fill={s.watchlist.length ? "currentColor" : "none"} />
              {s.watchlist.length > 0 && <span className="bookmark-count">{s.watchlist.length}</span>}
            </button>
            {listMenuOpen && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setListMenuOpen(false)} />
                <div className="list-menu absolute right-0 top-12 z-50 w-72 overflow-hidden rounded-lg border border-border/60 bg-popover text-popover-foreground shadow-2xl">
                  <div className="flex items-center gap-2 border-b border-border/60 px-4 py-3">
                    <Bookmark className="size-4 text-primary" fill="currentColor" />
                    <span className="font-bold">Mi lista</span>
                    <span className="ml-auto text-xs text-muted-foreground">{s.watchlist.length}</span>
                  </div>
                  <ul className="max-h-80 overflow-y-auto py-1">
                    {filtered("list").slice(0, 8).map((t, i) => (
                      <li key={t.id} className="list-menu-item" style={{ animationDelay: `${i * 35}ms` }}>
                        <button
                          onClick={() => { setListMenuOpen(false); open(t); }}
                          className="flex w-full items-center gap-3 px-4 py-2 text-left transition-colors hover:bg-accent/60"
                        >
                          <div className="h-12 w-8 shrink-0 overflow-hidden rounded bg-card">
                            {(t.images?.poster ?? t.meta?.poster) && <img src={t.images?.poster ?? t.meta?.poster} alt="" className="size-full object-cover" />}
                          </div>
                          <span className="min-w-0 flex-1 truncate text-sm font-semibold">{t.meta?.title ?? t.name}</span>
                        </button>
                      </li>
                    ))}
                    {s.watchlist.length === 0 && (
                      <li className="px-4 py-6 text-center text-sm text-muted-foreground">Añade títulos con el botón + para verlos aquí.</li>
                    )}
                  </ul>
                  <button
                    onClick={() => { setListMenuOpen(false); go({ page: "list" }); }}
                    className="w-full border-t border-border/60 px-4 py-2.5 text-sm font-bold text-primary transition-colors hover:bg-accent/60"
                  >
                    Ver toda la lista
                  </button>
                </div>
              </>
            )}
          </div>
          <button
            onClick={() => setProfilesOpen(true)}
            aria-label="Perfiles"
            className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-full border border-border/60 bg-card/70 hover:bg-accent/60"
            title="Perfiles"
          >
            {activeProfile?.avatar ? (
              <img src={activeProfile.avatar} alt={activeProfile.name} className="size-full object-cover" />
            ) : (
              <span className="text-sm font-bold">{(activeProfile?.name ?? "P").charAt(0).toUpperCase()}</span>
            )}
          </button>
          <button
            onClick={() => setSettingsOpen(true)}
            aria-label="Ajustes"
            className="grid size-9 shrink-0 place-items-center rounded-full hover:bg-foreground/10"
          >
            <Settings className="size-5" />
          </button>
        </div>
      </header>

      <nav className="bg-nav fixed inset-x-0 bottom-0 z-40 flex justify-around pb-[env(safe-area-inset-bottom)] md:hidden">
        {NAV.map(([p, l, Icon]) => (
          <button
            key={p}
            onClick={() => go({ page: p })}
            className={`tab-link ${view.page === p ? "tab-link-active" : ""}`}
          >
            <Icon className="size-5" />
            {l}
          </button>
        ))}
      </nav>

      <div
        ref={main}
        onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 40)}
        className="h-full overflow-y-auto overflow-x-hidden"
      >
        <div key={view.page + (view.id ?? "")} className="page-enter">
        {view.page === "home" && (
          <Home
            titles={shown}
            onOpen={open}
            onPlay={(_t, ep, at) => startEp(ep, at)}
          />
        )}
        {view.page === "title" && titleView && (
          <TitlePage
            key={titleView.id}
            t={titleView}
            onPlay={startEp}
            hasOverride={!!ov[titleView.id]}
            onFixMeta={(m) => fixMeta(titleView.id, m)}
          />
        )}
        {view.page === "title" && !titleView && (
          <Browse
            titles={[]}
            heading="No encontrado"
            onOpen={open}
            empty="Este título ya no está en tu biblioteca."
          />
        )}
        {["movie", "series", "anime", "list", "search"].includes(view.page) && (
          <Browse
            titles={filterTitles(filtered(view.page), filter, heights)}
            toolbar={
              <FilterBar
                f={filter}
                set={setFilter}
                titles={filtered(view.page)}
                hasRes={Object.keys(heights).length > 0}
              />
            }
            heading={HEAD[view.page]!}
            onOpen={open}
            empty={
              view.page === "list"
                ? "Añade títulos con el botón + para verlos aquí."
                : view.page === "search"
                  ? "Escribe para buscar en tu biblioteca."
                  : "No hay nada aquí todavía."
            }
          />
        )}
        </div>
      </div>


      {cropSrc && cropProfileId && (
        <div className="tv-modal fixed inset-0 z-50 grid place-items-center bg-scrim/70 p-3 sm:p-6">
          <div className="w-full max-w-md rounded-xl bg-popover p-5 sm:p-6 text-popover-foreground shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-xl font-bold">Recortar avatar</h2>
              <button onClick={() => { setCropSrc(null); setCropProfileId(null); }} aria-label="Cerrar">
                <X className="size-5" />
              </button>
            </div>
            <div
              className="relative mx-auto size-64 overflow-hidden rounded-full border-2 border-border/60 bg-card"
              onMouseDown={(e) => {
                const startX = e.clientX;
                const startY = e.clientY;
                const origX = cropX;
                const origY = cropY;
                const move = (ev: MouseEvent) => {
                  setCropX(origX + (ev.clientX - startX));
                  setCropY(origY + (ev.clientY - startY));
                };
                const up = () => {
                  window.removeEventListener("mousemove", move);
                  window.removeEventListener("mouseup", up);
                };
                window.addEventListener("mousemove", move);
                window.addEventListener("mouseup", up);
              }}
              style={{ cursor: "grab" }}
            >
              <img
                ref={cropImgRef}
                src={cropSrc}
                alt="crop"
                draggable={false}
                style={{
                  position: "absolute",
                  left: "50%",
                  top: "50%",
                  transform: `translate(calc(-50% + ${cropX}px), calc(-50% + ${cropY}px)) scale(${cropZoom})`,
                  transformOrigin: "center",
                  maxWidth: "none",
                }}
              />
            </div>
            <div className="mt-4 space-y-2 text-sm">
              <label className="flex items-center justify-between gap-3">
                <span>Zoom</span>
                <input
                  type="range"
                  min={1}
                  max={3}
                  step={0.01}
                  value={cropZoom}
                  onChange={(e) => setCropZoom(Number(e.target.value))}
                  className="w-40"
                />
              </label>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => { setCropSrc(null); setCropProfileId(null); }}
                className="rounded-md bg-secondary px-4 py-2 text-sm font-semibold hover:bg-accent"
              >
                Cancelar
              </button>
              <button
                onClick={() => {
                  const img = cropImgRef.current;
                  if (!img || !cropProfileId) return;
                  const canvas = document.createElement("canvas");
                  const size = 256;
                  canvas.width = size;
                  canvas.height = size;
                  const ctx = canvas.getContext("2d");
                  if (!ctx) return;
                  ctx.translate(size / 2, size / 2);
                  ctx.scale(cropZoom, cropZoom);
                  ctx.translate(cropX, cropY);
                  ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
                  const data = canvas.toDataURL("image/png");
                  updateProfile(cropProfileId, { avatar: data });
                  setCropSrc(null);
                  setCropProfileId(null);
                  window.location.reload();
                }}
                className="rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground"
              >
                Guardar
              </button>
            </div>
          </div>
        </div>
      )}
      {profilesOpen && (
        <div className="profiles-screen fixed inset-0 z-50 overflow-y-auto bg-background">
          <div className="flex h-16 items-center justify-between px-4 sm:h-20 sm:px-10">
            <div className="flex items-center gap-2">
              <img src={logo} alt="" className="size-8 rounded-full sm:size-10" style={{ filter: `hue-rotate(${s.settings.logoHue || 0}deg) saturate(1.2)` }} />
              <span className="text-lg font-extrabold tracking-tight sm:text-2xl">
                Nofufa<span className="text-primary"> Video</span>
              </span>
            </div>
            <button onClick={() => { setProfilesOpen(false); setManageProfiles(false); setAddingProfile(false); }} aria-label="Cerrar" className="grid size-10 place-items-center rounded-full transition-colors hover:bg-foreground/10">
              <X className="size-6" />
            </button>
          </div>
          <div className="mx-auto flex min-h-[calc(100vh-8rem)] max-w-5xl flex-col items-center justify-center px-4 pb-16">
            {addingProfile ? (
              <div className="profiles-pop w-full max-w-md space-y-3">
                <h1 className="text-3xl font-medium sm:text-5xl">Añadir perfil</h1>
                <p className="text-muted-foreground">Crea un perfil para otra persona que vea Nofufa Video.</p>
                <input value={newProfileName} onChange={(e) => setNewProfileName(e.target.value)} placeholder="Nombre del perfil" autoFocus
                  className="w-full rounded bg-secondary px-3 py-3 outline-none transition-shadow focus:ring-2 focus:ring-primary" />
                <input value={newProfileAvatar} onChange={(e) => setNewProfileAvatar(e.target.value)} placeholder="URL de avatar (opcional)"
                  className="w-full rounded bg-secondary px-3 py-3 outline-none transition-shadow focus:ring-2 focus:ring-primary" />
                <div className="flex gap-3 pt-3">
                  <button
                    onClick={() => {
                      if (!newProfileName.trim()) return;
                      const p = createProfile(newProfileName, newProfileAvatar);
                      switchProfile(p.id);
                      window.location.reload();
                    }}
                    className="bg-foreground px-6 py-2 font-semibold uppercase tracking-wider text-background transition-colors hover:bg-primary hover:text-primary-foreground"
                  >
                    Crear y usar
                  </button>
                  <button onClick={() => setAddingProfile(false)} className="profiles-outline">Cancelar</button>
                </div>
              </div>
            ) : (
              <>
                <h1 className="profiles-pop text-center text-3xl font-medium sm:text-5xl">
                  {manageProfiles ? "Administrar perfiles:" : "¿Quién está viendo?"}
                </h1>
                <ul className="mt-8 flex flex-wrap justify-center gap-4 sm:mt-10 sm:gap-7">
                  {profiles.map((p, i) => (
                    <li key={p.id} className="profiles-pop w-24 sm:w-36" style={{ animationDelay: `${i * 60}ms` }}>
                      <button
                        onClick={() => {
                          if (manageProfiles) return;
                          if (p.id === activeProfileId) setProfilesOpen(false);
                          else { switchProfile(p.id); window.location.reload(); }
                        }}
                        className="profile-tile group w-full"
                        aria-label={`Perfil ${p.name}`}
                      >
                        <div className={`relative grid aspect-square w-full place-items-center overflow-hidden rounded-md bg-card ${p.id === activeProfileId ? "ring-2 ring-primary/70" : ""}`}>
                          {p.avatar ? (
                            <img src={p.avatar} alt={p.name} className="size-full object-cover" />
                          ) : (
                            <span className="text-4xl font-bold sm:text-6xl">{p.name.charAt(0).toUpperCase()}</span>
                          )}
                          {manageProfiles && <div className="absolute inset-0 grid place-items-center bg-scrim/50"><Pencil className="size-7" /></div>}
                        </div>
                        <span className="mt-2 block truncate text-center text-sm text-muted-foreground transition-colors group-hover:text-foreground sm:text-lg">{p.name}</span>
                      </button>
                      {manageProfiles && (
                        <div className="profiles-pop mt-2 flex flex-col gap-1 text-xs">
                          <button
                            disabled={!p.avatar}
                            onClick={() => {
                              if (!p.avatar) return;
                              setCropProfileId(p.id); setCropSrc(p.avatar); setCropZoom(1); setCropX(0); setCropY(0);
                              setProfilesOpen(false);
                            }}
                            className="rounded bg-secondary px-2 py-1 font-semibold transition-colors hover:bg-accent disabled:opacity-40"
                          >
                            Recortar
                          </button>
                          <button
                            onClick={() => {
                              const input = document.createElement("input");
                              input.type = "file";
                              input.accept = "image/*";
                              input.onchange = () => {
                                const file = input.files?.[0];
                                if (!file) return;
                                const reader = new FileReader();
                                reader.onload = () => {
                                  const data = String(reader.result || "");
                                  if (file.type === "image/gif") {
                                    updateProfile(p.id, { avatar: data });
                                    window.location.reload();
                                  } else {
                                    setCropProfileId(p.id); setCropSrc(data); setCropZoom(1); setCropX(0); setCropY(0);
                                    setProfilesOpen(false);
                                  }
                                };
                                reader.readAsDataURL(file);
                              };
                              input.click();
                            }}
                            className="rounded bg-secondary px-2 py-1 font-semibold transition-colors hover:bg-accent"
                          >
                            Avatar
                          </button>
                          {profiles.length > 1 && (
                            <button
                              onClick={() => {
                                if (confirm(`¿Eliminar el perfil "${p.name}"?`)) { deleteProfile(p.id); window.location.reload(); }
                              }}
                              className="rounded bg-destructive/20 px-2 py-1 font-semibold text-destructive transition-colors hover:bg-destructive/30"
                            >
                              Eliminar
                            </button>
                          )}
                        </div>
                      )}
                    </li>
                  ))}
                  {!manageProfiles && (
                    <li className="profiles-pop w-24 sm:w-36" style={{ animationDelay: `${profiles.length * 60}ms` }}>
                      <button onClick={() => { setNewProfileName(""); setNewProfileAvatar(""); setAddingProfile(true); }} className="profile-tile group w-full" aria-label="Añadir perfil">
                        <div className="grid aspect-square w-full place-items-center rounded-md">
                          <span className="grid size-14 place-items-center rounded-full bg-muted-foreground/80 text-background transition-colors group-hover:bg-foreground sm:size-20">
                            <Plus className="size-9 sm:size-12" strokeWidth={2.5} />
                          </span>
                        </div>
                        <span className="mt-2 block text-center text-sm text-muted-foreground transition-colors group-hover:text-foreground sm:text-lg">Añadir perfil</span>
                      </button>
                    </li>
                  )}
                </ul>
                <button onClick={() => setManageProfiles((m) => !m)} className="profiles-outline profiles-pop mt-10 sm:mt-14">
                  {manageProfiles ? "Listo" : "Administrar perfiles"}
                </button>
              </>
            )}
          </div>
        </div>
      )}
      {settingsOpen && (
        <div
          className="tv-modal fixed inset-0 z-50 grid place-items-center bg-scrim/70 p-3 sm:p-6"
          onClick={() => setSettingsOpen(false)}
          onKeyDown={(e) => {
            if (e.key === "Escape") setSettingsOpen(false);
          }}
        >
          <div
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl bg-popover p-5 sm:p-6 text-popover-foreground shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-5 flex items-center justify-between">
              <h2 className="text-xl font-bold">Ajustes</h2>
              <button onClick={() => setSettingsOpen(false)} aria-label="Cerrar">
                <X className="size-5" />
              </button>
            </div>
            {window.nofufa && (
              <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Biblioteca
              </p>
            )}
            {window.nofufa && roots.length === 0 && (
              <p className="mt-1 truncate text-sm">Sin carpeta elegida</p>
            )}
            <ul className="mt-1 space-y-1">
              {roots.map((r) => (
                <li key={r} className="flex items-center gap-2 rounded bg-secondary/60 px-3 py-1.5 text-sm">
                  <FolderOpen className="size-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate" title={r}>
                    {r}
                  </span>
                  <button
                    onClick={() => removeRoot(r)}
                    aria-label={`Quitar ${r}`}
                    title="Quitar carpeta"
                    className="text-muted-foreground hover:text-destructive"
                  >
                    <Trash2 className="size-4" />
                  </button>
                </li>
              ))}
            </ul>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                onClick={pickFolder}
                className="flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground"
              >
                {window.nofufa ? (
                  <FolderPlus className="size-4" />
                ) : (
                  <RefreshCw className={`size-4 ${loading ? "animate-spin" : ""}`} />
                )}{" "}
                {window.nofufa ? "Añadir carpeta" : loading ? "Sincronizando…" : "Recargar catálogo (sincronizar)"}
              </button>
              {root && (
                <button
                  onClick={() => rescan(roots)}
                  className="flex items-center gap-2 rounded-md bg-secondary px-4 py-2 text-sm font-semibold"
                >
                  <RefreshCw className={`size-4 ${loading ? "animate-spin" : ""}`} /> Volver a
                  escanear
                </button>
              )}
            </div>
            {catalogMsg && !window.nofufa && <p className="mt-2 text-sm text-primary">{catalogMsg}</p>}
            {!window.nofufa && syncAt && (
              <p className="mt-1 text-xs text-muted-foreground">
                Última sincronización: {new Date(syncAt).toLocaleString("es-ES")}. El catálogo se guarda en este
                navegador y solo se actualiza al pulsar "Recargar catálogo".
              </p>
            )}
            {!window.nofufa && (
              <p className="mt-1 text-xs text-muted-foreground">
                El catálogo de LuluStream se actualiza automáticamente desde GitHub Actions con la clave del repositorio;
                no necesitas introducir ninguna clave manualmente.
              </p>
            )}
            <p className={`mt-2 text-xs text-muted-foreground ${window.nofufa ? "" : "hidden"}`}>
              Organiza por carpetas: cada subcarpeta es una serie o película. Usa carpetas llamadas
              "Películas", "Series" o "Anime" para clasificarlas. Opcional: poster.jpg y fanart.jpg
              dentro de cada carpeta.
            </p>

            <p className="mt-6 text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Interfaz y reproducción
            </p>
            <div className="mt-2 space-y-2 text-sm">
              <Toggle
                label="Modo TV (flechas / mando, sin ratón)"
                on={s.settings.tvMode}
                set={(v) => actions.setSettings({ tvMode: v })}
              />
              <Toggle
                label="Reducir animaciones y rotación del destacado"
                on={s.settings.reduceMotion}
                set={(v) => actions.setSettings({ reduceMotion: v })}
              />
              <div className="flex items-center justify-between gap-3">
                <span>Tamaño de tarjetas</span>
                <div className="flex gap-1">
                  {([
                    ["compact", "Compacta"],
                    ["normal", "Normal"],
                    ["large", "Grande"],
                  ] as const).map(([d, label]) => (
                    <button
                      key={d}
                      onClick={() => actions.setSettings({ density: d })}
                      className={`rounded-full px-3 py-1 text-xs font-semibold transition ${s.settings.density === d ? "bg-primary text-primary-foreground" : "bg-secondary hover:bg-accent"}`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              <label className="flex items-center justify-between gap-3">
                <span>Tamaño del texto</span>
                <input
                  type="range"
                  min={0.85}
                  max={1.35}
                  step={0.05}
                  value={s.settings.fontScale}
                  onChange={(e) => actions.setSettings({ fontScale: Number(e.target.value) })}
                  className="w-40"
                  aria-label="Tamaño del texto"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span>Clave de TMDB (opcional, más tráilers por temporada)</span>
                <input
                  type="password"
                  value={s.settings.tmdbKey}
                  onChange={(e) => actions.setSettings({ tmdbKey: e.target.value })}
                  placeholder="API key de themoviedb.org"
                  className="w-full rounded bg-secondary px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary"
                />
                <span className="text-xs text-muted-foreground">
                  Se guarda solo en este navegador y nunca se incluye en la web publicada.
                </span>
              </label>
            </div>
            {window.nofufa?.getKeys && <Accounts />}

            <p className="mt-6 text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Tema y colores
            </p>
            <div className="mt-2 flex flex-wrap gap-2 text-sm">
              {(["dark", "light", "hc", "amoled"] as const).map((th) => (
                <button
                  key={th}
                  onClick={() => actions.setSettings({ theme: th })}
                  className={`rounded-full border px-4 py-2 font-semibold transition ${s.settings.theme === th ? "border-primary bg-primary text-primary-foreground" : "border-border/60 bg-card/70 text-foreground hover:bg-accent/60"}`}
                >
                  {th === "dark" ? "Oscuro" : th === "light" ? "Claro" : th === "hc" ? "Alto contraste" : "AMOLED"}
                </button>
              ))}
            </div>
            <label className="mt-3 flex items-center justify-between gap-3 text-sm">
              <span>Color principal</span>
              <input
                type="color"
                value={s.settings.primaryColor || "#dc1e2d"}
                onChange={(e) => actions.setSettings({ primaryColor: e.target.value })}
                className="h-9 w-16 cursor-pointer rounded bg-secondary"
              />
            </label>
            <label className="mt-3 flex items-center justify-between gap-3 text-sm">
              <span>Matiz del logo</span>
              <input
                type="range"
                min={0}
                max={360}
                value={s.settings.logoHue || 0}
                onChange={(e) => actions.setSettings({ logoHue: Number(e.target.value) })}
                className="w-40"
              />
            </label>


            <p className="mt-6 text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Mis datos
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Guarda una copia de tu historial, listas y ajustes para pasarlos a otro dispositivo.
            </p>
            <div className="mt-2 flex flex-wrap gap-2 text-sm">
              <button
                onClick={() => {
                  const blob = new Blob([actions.exportData()], { type: "application/json" });
                  const a = document.createElement("a");
                  a.href = URL.createObjectURL(blob);
                  a.download = `nofufa-copia-${new Date().toISOString().slice(0, 10)}.json`;
                  a.click();
                  URL.revokeObjectURL(a.href);
                }}
                className="flex items-center gap-2 rounded-md bg-secondary px-3 py-2 font-semibold hover:bg-accent"
              >
                <Download className="size-4" /> Exportar
              </button>
              <label className="flex cursor-pointer items-center gap-2 rounded-md bg-secondary px-3 py-2 font-semibold hover:bg-accent">
                <Upload className="size-4" /> Importar
                <input
                  type="file"
                  accept="application/json,.json"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (!f) return;
                    try {
                      actions.importData(await f.text());
                      alert("Datos importados correctamente.");
                    } catch {
                      alert("Ese archivo no es una copia válida de Nofufa Video.");
                    }
                  }}
                />
              </label>
              <button
                onClick={() => {
                  if (confirm("¿Restablecer todos los ajustes a sus valores por defecto?")) actions.resetSettings();
                }}
                className="flex items-center gap-2 rounded-md bg-secondary px-3 py-2 font-semibold hover:bg-accent"
              >
                <RotateCcw className="size-4" /> Restablecer ajustes
              </button>
            </div>
            <div className="mt-6 flex flex-wrap gap-x-6 gap-y-2 border-t pt-4">
              <button
                onClick={() => {
                  if (confirm("¿Borrar todo el historial de reproducción?")) actions.clearHistory();
                }}
                className="text-sm font-semibold text-destructive hover:underline"
              >
                Borrar historial de reproducción
              </button>
              <button
                onClick={() => {
                  if (confirm("¿Vaciar Mi lista y tus valoraciones?")) actions.clearWatchlist();
                }}
                className="text-sm font-semibold text-destructive hover:underline"
              >
                Vaciar Mi lista
              </button>
            </div>
          </div>
        </div>
      )}

      {loading && (titles.length === 0 || !settingsOpen) && (
        <LoadingScreen text={titles.length ? "Sincronizando catálogo…" : "Cargando catálogo…"} />
      )}

      {play && cur && curTitle && (
        <Player
          key={cur.id}
          title={curTitle}
          episode={cur}
          startAt={play.at}
          broadcast={!!play.queue}
          next={nextEp ?? (play.queue ? cur : undefined)}
          onClose={() => {
            setPlay(null);
            setPlayHidden(false);
          }}
          onNext={goNext}
          prev={prevEp}
          onPrev={goPrev}
          onRandom={randomNow}
          hidden={playHidden}
          onMinimize={() => setPlayHidden(true)}
          onRestore={() => setPlayHidden(false)}
        />
      )}
    </div>
  );
}


function Choice<T extends number>({
  label,
  value,
  options,
  set,
}: {
  label: string;
  value: T;
  options: [T, string][];
  set: (v: T) => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span>{label}</span>
      <div className="flex gap-1">
        {options.map(([v, l]) => (
          <button
            key={v}
            onClick={() => set(v)}
            className={`rounded px-2 py-1 text-xs font-semibold ${value === v ? "bg-primary text-primary-foreground" : "bg-secondary hover:bg-accent"}`}
          >
            {l}
          </button>
        ))}
      </div>
    </div>
  );
}

function Toggle({ label, on, set }: { label: string; on: boolean; set: (v: boolean) => void }) {
  return (
    <button onClick={() => set(!on)} className="flex w-full items-center justify-between">
      {label}
      <span
        className={`relative h-6 w-11 rounded-full transition ${on ? "bg-primary" : "bg-secondary"}`}
      >
        <span
          className={`absolute top-0.5 size-5 rounded-full bg-foreground transition-all ${on ? "left-[1.375rem]" : "left-0.5"}`}
        />
      </span>
    </button>
  );
}

function FilterBar({
  f,
  set,
  titles,
}: {
  f: LibFilter;
  set: (f: LibFilter) => void;
  titles: Title[];
  hasRes?: boolean;
}) {
  const genres = genresOf(titles);
  const active = f.genre || f.name !== EMPTY_FILTER.name || f.date || f.recent;
  const pill =
    "inline-flex items-center gap-2 rounded-full border border-border/60 bg-card/70 px-4 py-2 text-sm font-medium text-foreground shadow-sm backdrop-blur transition hover:bg-accent/60 focus:outline-none focus:ring-2 focus:ring-primary/40";
  return (
    <div className="mb-6 flex flex-wrap items-center gap-2">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button className={pill}>
            {f.genre ? f.genre : "Todos los géneros"}
            <ChevronDown className="size-4 opacity-70" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent className="min-w-[12rem] rounded-xl border-border/60 bg-popover/95 p-1 shadow-xl backdrop-blur">
          <DropdownMenuRadioGroup value={f.genre} onValueChange={(v) => set({ ...f, genre: v })}>
            <DropdownMenuRadioItem value="" className="rounded-lg">Todos los géneros</DropdownMenuRadioItem>
            {genres.map((g) => (
              <DropdownMenuRadioItem key={g} value={g} className="rounded-lg">
                {g}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button className={pill}>
            {f.name === "za" ? "Nombre: Z-A" : "Nombre: A-Z"}
            <ChevronDown className="size-4 opacity-70" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent className="min-w-[10rem] rounded-xl border-border/60 bg-popover/95 p-1 shadow-xl backdrop-blur">
          <DropdownMenuRadioGroup
            value={f.name}
            onValueChange={(v) => set({ ...f, name: v as LibFilter["name"] })}
          >
            <DropdownMenuRadioItem value="az" className="rounded-lg">Nombre: A-Z</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="za" className="rounded-lg">Nombre: Z-A</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button className={pill}>
            {f.date === "new" ? "Fecha: más nuevo" : f.date === "old" ? "Fecha: más viejo" : "Fecha: cualquiera"}
            <ChevronDown className="size-4 opacity-70" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent className="min-w-[12rem] rounded-xl border-border/60 bg-popover/95 p-1 shadow-xl backdrop-blur">
          <DropdownMenuRadioGroup
            value={f.date}
            onValueChange={(v) => set({ ...f, date: v as LibFilter["date"] })}
          >
            <DropdownMenuRadioItem value="" className="rounded-lg">Fecha: cualquiera</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="new" className="rounded-lg">Fecha: más nuevo</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="old" className="rounded-lg">Fecha: más viejo</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>

      <button
        onClick={() => set({ ...f, recent: !f.recent })}
        aria-pressed={f.recent}
        className={`inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-medium shadow-sm backdrop-blur transition focus:outline-none focus:ring-2 focus:ring-primary/40 ${
          f.recent
            ? "border-primary bg-primary text-primary-foreground"
            : "border-border/60 bg-card/70 text-foreground hover:bg-accent/60"
        }`}
      >
        Añadidos recientemente
      </button>
      {active && (
        <button
          onClick={() => set(EMPTY_FILTER)}
          className="rounded-full px-3 py-2 text-sm font-medium text-muted-foreground transition hover:bg-accent/60 hover:text-foreground"
        >
          Quitar filtros
        </button>
      )}
    </div>
  );
}

function LoadingScreen({ text }: { text: string }) {
  return (
    <div className="loading-screen fixed inset-0 z-[60] grid place-items-center bg-background" role="status" aria-live="polite">
      <div className="flex flex-col items-center gap-6">
        <div className="relative grid size-28 place-items-center">
          <span className="loading-ring absolute inset-0 rounded-full border-4 border-primary/20 border-t-primary" />
          <img src={logo} alt="" className="loading-logo size-16 rounded-full" />
        </div>
        <p className="text-lg font-extrabold tracking-tight">
          Nofufa<span className="text-primary"> Video</span>
        </p>
        <div className="loading-bar h-1 w-48 overflow-hidden rounded-full bg-secondary">
          <span className="block h-full w-1/3 rounded-full bg-primary" />
        </div>
        <p className="text-sm text-muted-foreground">{text}</p>
      </div>
    </div>
  );
}

function Accounts() {
  const b = window.nofufa!;
  const [k, setK] = useState<Keys | null>(null);
  const [code, setCode] = useState<{ user_code: string; verification_url: string } | null>(null);
  const [msg, setMsg] = useState("");
  useEffect(() => {
    b.getKeys!().then(setK);
  }, [b]);
  // mientras se espera el código de Trakt, comprobar si ya se conectó
  useEffect(() => {
    if (!code) return;
    const i = setInterval(() => {
      b.getKeys!().then((x) => {
        setK(x);
        if (x.traktUser) setCode(null);
      });
    }, 3000);
    return () => clearInterval(i);
  }, [code, b]);
  if (!k) return null;
  const save = (p: Partial<Keys>) => b.setKeys!(p).then(setK);
  const field = (name: keyof Keys, label: string, secret = false) => (
    <label className="block">
      <span className="text-xs text-muted-foreground">{label}</span>
      <input
        type={secret ? "password" : "text"}
        defaultValue={String(k[name] ?? "")}
        onBlur={(e) => {
          if (e.target.value !== k[name]) save({ [name]: e.target.value });
        }}
        className="mt-0.5 w-full rounded bg-secondary px-2 py-1.5 text-sm outline-none focus:ring-2 focus:ring-primary"
      />
    </label>
  );
  return (
    <>
      <p className="mt-6 text-xs font-bold uppercase tracking-wider text-muted-foreground">
        Subtítulos de internet
      </p>
      <div className="mt-2 space-y-2">
        {field("osKey", "Clave API de OpenSubtitles (opensubtitles.com → Consumers)", true)}
        {field("subdlKey", "Clave API de SubDL (subdl.com → Panel → API)", true)}
      </div>

      <p className="mt-6 text-xs font-bold uppercase tracking-wider text-muted-foreground">
        Trakt.tv y AniList
      </p>
      <p className="mt-1 text-xs text-muted-foreground">
        Al terminar una película o episodio (90 %) se marca como visto en tu perfil. Crea una app
        gratis en trakt.tv/oauth/applications (Redirect URI: urn:ietf:wg:oauth:2.0:oob) y en
        anilist.co/settings/developer (Redirect URL: https://anilist.co/api/v2/oauth/pin).
      </p>
      <div className="mt-2 space-y-2">
        {field("traktId", "Trakt · Client ID")}
        {field("traktSecret", "Trakt · Client Secret", true)}
        <div className="flex items-center gap-2 text-sm">
          {k.traktUser ? (
            <>
              <span className="font-semibold text-primary-glow">Trakt conectado</span>
              <button onClick={() => b.logout!("trakt").then(setK)} className="text-muted-foreground hover:underline">
                Desconectar
              </button>
            </>
          ) : (
            <button
              disabled={!k.traktId || !k.traktSecret}
              onClick={async () => {
                setMsg("");
                const r = await b.traktStart!();
                if ("error" in r) setMsg(r.error);
                else setCode(r);
              }}
              className="rounded bg-secondary px-3 py-1.5 font-semibold disabled:opacity-50"
            >
              Conectar Trakt
            </button>
          )}
        </div>
        {code && (
          <p className="rounded bg-secondary/60 p-2 text-sm">
            Abre <b>{code.verification_url}</b> e introduce el código{" "}
            <b className="text-lg tracking-widest">{code.user_code}</b>
          </p>
        )}
        {field("anilistId", "AniList · Client ID")}
        <div className="flex items-center gap-2 text-sm">
          {k.anilistUser ? (
            <>
              <span className="font-semibold text-primary-glow">AniList conectado</span>
              <button onClick={() => b.logout!("anilist").then(setK)} className="text-muted-foreground hover:underline">
                Desconectar
              </button>
            </>
          ) : (
            <button
              disabled={!k.anilistId}
              onClick={async () => {
                setMsg("");
                const ok = await b.anilistLogin!();
                setK(await b.getKeys!());
                if (!ok) setMsg("No se completó la conexión con AniList.");
              }}
              className="rounded bg-secondary px-3 py-1.5 font-semibold disabled:opacity-50"
            >
              Conectar AniList
            </button>
          )}
        </div>
        {msg && <p className="text-xs text-destructive">{msg}</p>}
      </div>
    </>
  );
}
