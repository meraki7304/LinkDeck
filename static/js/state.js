/* Centralized App State, Appearance Presets & A-Z Selectors */

export const BUILTIN_ENGINES = [
  { id: "bing", name: "Bing", template: "https://www.bing.com/search?q=%s" },
  { id: "baidu", name: "百度", template: "https://www.baidu.com/s?wd=%s" },
  { id: "google", name: "Google", template: "https://www.google.com/search?q=%s" },
  { id: "github", name: "GitHub", template: "https://github.com/search?q=%s" },
];

export const BACKDROPS = [
  {
    id: "aurora-light",
    name: "晨雾流光",
    theme: "light",
    preview: "linear-gradient(135deg, #dbeafe 0%, #ede9fe 52%, #fef3c7 100%)",
  },
  {
    id: "coastal-light",
    name: "晴空海韵",
    theme: "light",
    preview: "linear-gradient(135deg, #bae6fd 0%, #ccfbf1 54%, #e0e7ff 100%)",
  },
  {
    id: "warm-light",
    name: "暖纸微光",
    theme: "light",
    preview: "linear-gradient(135deg, #fed7aa 0%, #fce7f3 54%, #e0f2fe 100%)",
  },
  {
    id: "aurora-dark",
    name: "深空极光",
    theme: "dark",
    preview: "linear-gradient(135deg, #0f172a 0%, #1e3a8a 52%, #312e81 100%)",
  },
  {
    id: "dusk-dark",
    name: "暮色星云",
    theme: "dark",
    preview: "linear-gradient(135deg, #181024 0%, #581c87 54%, #831843 100%)",
  },
  {
    id: "forest-dark",
    name: "幽林秘境",
    theme: "dark",
    preview: "linear-gradient(135deg, #071917 0%, #065f46 52%, #0c4a6e 100%)",
  },
];

function loadJSON(key, fallback) {
  try {
    const v = JSON.parse(localStorage.getItem(key));
    return v ?? fallback;
  } catch (_) {
    return fallback;
  }
}

function loadCustomEngine() {
  const e = loadJSON("navesa.customEngine", null);
  if (e && e.name && String(e.template || "").includes("%s")) return e;
  return null;
}

const savedThemeMode = localStorage.getItem("navesa.theme");
const initialThemeMode = (savedThemeMode === "light" || savedThemeMode === "dark") ? savedThemeMode : "auto";
const initialDark = document.documentElement.dataset.theme === "dark";

export const state = {
  data: { categories: [], bookmarks: [], trash: [] },
  readonly: false,
  canUnlock: false,
  unlocked: false,
  view: localStorage.getItem("navesa.view") || "all",   // "all" | "top" | "grp:<name>" | "cat:<id>" | "trash"
  q: "",
  searchMode: localStorage.getItem("navesa.searchMode") || "local",
  customEngine: loadCustomEngine(),
  searchIdx: 0,
  selMode: false,
  selSet: new Set(),
  dragCardId: null,
  collapsedSecs: new Set(loadJSON("navesa.collapsed", [])),
  expandedGroups: new Set(loadJSON("navesa.expandedGroups", [])),
  railCollapsed: localStorage.getItem("navesa.railCollapsed") === "1",
  themeMode: initialThemeMode,                           // "auto" | "light" | "dark"
  backdrop: document.documentElement.dataset.backdrop || (initialDark ? "aurora-dark" : "aurora-light"),
  backdropLight: localStorage.getItem("navesa.backdropLight") || "aurora-light",
  backdropDark: localStorage.getItem("navesa.backdropDark") || "aurora-dark",
  customWallpaper: localStorage.getItem("navesa.wallpaper") || "",
  wpBlur: Number(localStorage.getItem("navesa.wpBlur") ?? 10),
  wpDim: Number(localStorage.getItem("navesa.wpDim") ?? 36),
  cardStyle: localStorage.getItem("navesa.cardStyle") === "tile" ? "tile" : "card",
  openPopover: null,                                     // null | "appearance" | "settings"
};

export function saveCollapsedSecs() {
  localStorage.setItem("navesa.collapsed", JSON.stringify([...state.collapsedSecs]));
}

export function saveExpandedGroups() {
  localStorage.setItem("navesa.expandedGroups", JSON.stringify([...state.expandedGroups]));
}

export function setView(nextView, { clearSearch = true } = {}) {
  state.view = nextView;
  localStorage.setItem("navesa.view", nextView);
  if (clearSearch) state.q = "";
  state.selSet.clear();
  if (nextView.startsWith("grp:")) {
    state.expandedGroups.add(nextView.slice(4));
    saveExpandedGroups();
  } else if (nextView.startsWith("cat:")) {
    const c = catById(+nextView.slice(4));
    if (c?.grp) {
      state.expandedGroups.add(c.grp);
      saveExpandedGroups();
    }
  }
}

export function allEngines() {
  return state.customEngine ? [...BUILTIN_ENGINES, state.customEngine] : BUILTIN_ENGINES;
}

export function activeExternalEngine() {
  const list = allEngines();
  return list.find(e => e.id === state.searchMode) || list[0];
}

export function engineSearchUrl(query, eng = activeExternalEngine()) {
  return eng.template.replace("%s", encodeURIComponent(query));
}

export function setSearchMode(mode) {
  state.searchMode = mode;
  localStorage.setItem("navesa.searchMode", mode);
}

export function setCustomEngine(name, template) {
  state.customEngine = { id: "custom", name, template };
  localStorage.setItem("navesa.customEngine", JSON.stringify(state.customEngine));
  setSearchMode("custom");
}

/* ---------------- Data Selectors (Always A-Z Sorted) ---------------- */

export function byId(id) {
  const num = +id;
  return state.data.bookmarks.find(b => b.id === num) ||
    state.data.trash.find(b => b.id === num);
}

export function catById(id) {
  return state.data.categories.find(c => c.id === +id);
}

export function catName(id) {
  return catById(id)?.name || "未分类";
}

export function catLabel(c) {
  return c.grp ? `${c.grp} / ${c.name}` : c.name;
}

const compareAZ = (a, b) =>
  (a.name || "").localeCompare(b.name || "", "zh-CN", { numeric: true, sensitivity: "base" });

export function catList(cid) {
  return state.data.bookmarks
    .filter(b => b.category_id === cid)
    .sort((a, b) => (b.pinned - a.pinned) || compareAZ(a, b));
}

export function topBookmarks(limit = 24) {
  return state.data.bookmarks
    .filter(b => b.pinned || b.clicks > 0)
    .sort((a, b) => (b.pinned - a.pinned) || (b.clicks - a.clicks) || compareAZ(a, b))
    .slice(0, limit);
}

export function catGroups() {
  const groups = [];
  const singles = [];
  const gmap = new Map();
  for (const c of state.data.categories) {
    if (c.grp) {
      let g = gmap.get(c.grp);
      if (!g) {
        g = { name: c.grp, count: 0, cats: [] };
        gmap.set(c.grp, g);
        groups.push(g);
      }
      g.cats.push(c);
      g.count += c.count;
    } else {
      singles.push(c);
    }
  }
  return { groups, singles };
}

/* Returns current category id for defaulting the Add Bookmark modal select */
export function sortableCat() {
  if (state.view.startsWith("cat:")) return +state.view.slice(4);
  if (state.view.startsWith("grp:")) {
    const g = catGroups().groups.find(x => x.name === state.view.slice(4));
    return g?.cats[0]?.id || null;
  }
  return null;
}

export function normalizeDedupKey(url) {
  try {
    const u = new URL(/^https?:\/\//i.test(url) ? url : "https://" + url);
    return (u.host.toLowerCase() + u.pathname.replace(/\/+$/, "") + (u.search || ""));
  } catch (_) {
    return String(url || "").trim().toLowerCase();
  }
}

export function findDuplicateBookmark(url, excludeId = null) {
  const key = normalizeDedupKey(url);
  if (!key) return null;
  return state.data.bookmarks.find(b => b.id !== excludeId && normalizeDedupKey(b.url) === key) || null;
}

export function filteredBookmarks(query = state.q) {
  const terms = String(query || "").trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  const catMap = new Map(state.data.categories.map(c => [c.id, c]));
  const scored = [];
  for (const b of state.data.bookmarks) {
    const c = catMap.get(b.category_id);
    const nameL = (b.name || "").toLowerCase();
    const descL = (b.description || "").toLowerCase();
    const hostL = (b.host || "").toLowerCase();
    const urlL = (b.url || "").toLowerCase();
    const catL = `${c?.grp || ""} ${c?.name || ""}`.toLowerCase();
    const hay = `${nameL} ${descL} ${hostL} ${urlL} ${catL}`;
    if (!terms.every(t => hay.includes(t))) continue;

    let score = b.pinned ? 10 : 0;
    for (const t of terms) {
      if (nameL === t) score += 60;
      else if (nameL.startsWith(t)) score += 35;
      else if (nameL.includes(t)) score += 22;
      if (hostL.includes(t)) score += 14;
      if (catL.includes(t)) score += 10;
      if (descL.includes(t)) score += 8;
    }
    scored.push({ b, score });
  }
  scored.sort((a, b) => (b.score - a.score) || compareAZ(a.b, b.b));
  return scored.map(x => x.b);
}
