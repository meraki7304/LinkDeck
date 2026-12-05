/* Navesa Glass Startpage — Entry Point & 3-Device Interactions */

import { $, $$, api, toast, copyText, avatarHTML } from "./api.js";
import { ICONS } from "./icons.js";
import {
  state,
  BACKDROPS,
  setView,
  setSearchMode,
  setCustomEngine,
  engineSearchUrl,
  byId,
  catName,
  catLabel,
  catGroups,
  filteredBookmarks,
  saveCollapsedSecs,
  saveExpandedGroups,
} from "./state.js";
import {
  renderAll,
  renderRail,
  renderHero,
  renderContent,
  renderPopover,
  tickClock,
  updateSelBar,
  updateKbSel,
} from "./render.js";
import {
  showMenu,
  closeMenu,
  confirmDlg,
  bookmarkModal,
  importModal,
  catsModal,
  customEngineModal,
  helpModal,
  unlockModal,
} from "./modals.js";

window.__avatar = id => {
  const span = document.createElement("span");
  span.innerHTML = avatarHTML(byId(id) || { name: "?", host: "" });
  return span.firstChild;
};

/* ---------------- Data Loading ---------------- */

let loadToken = 0;

async function load() {
  const token = ++loadToken;
  try {
    const data = await api("/api/data");
    if (token !== loadToken) return;
    state.data = data;
    state.readonly = !!data.readonly;
    state.canUnlock = !!data.can_unlock;
    state.unlocked = !!data.unlocked;
    document.body.classList.toggle("readonly", state.readonly);
    document.body.classList.toggle("edit-unlocked", state.unlocked);

    if (state.readonly) {
      if (state.view === "trash") setView("all");
      if (state.selMode) {
        state.selMode = false;
        state.selSet.clear();
        document.body.classList.remove("selecting");
      }
    }
    if (state.selSet.size) {
      const alive = new Set(data.bookmarks.map(b => b.id));
      state.selSet = new Set([...state.selSet].filter(id => alive.has(id)));
    }
    renderAll();
  } catch (err) {
    toast("加载数据失败：" + err.message, "err");
  }
}

/* ---------------- Rail, Drawer, Theme & Appearance ---------------- */

function openDrawer(open) {
  document.body.classList.toggle("drawer-open", open);
}

function setRailCollapsed(collapsed) {
  state.railCollapsed = collapsed;
  document.documentElement.classList.toggle("rail-collapsed", collapsed);
  localStorage.setItem("navesa.railCollapsed", collapsed ? "1" : "0");
}

const mqlDark = window.matchMedia("(prefers-color-scheme: dark)");
const THEME_TITLES = {
  auto: "主题：自动跟随系统（点击切换浅色）",
  light: "主题：浅色模式（点击切换深色）",
  dark: "主题：深色模式（点击切换自动）",
};

function syncThemeButton() {
  const btn = $("#btnTheme");
  if (btn) btn.title = THEME_TITLES[state.themeMode] || THEME_TITLES.auto;
}

function applyThemeMode(mode, { save = true, notify = false } = {}) {
  const next = (mode === "light" || mode === "dark") ? mode : "auto";
  state.themeMode = next;
  const dark = next === "auto" ? mqlDark.matches : next === "dark";
  document.documentElement.dataset.themeMode = next;
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  if (save) localStorage.setItem("navesa.theme", next);

  if (state.backdrop !== "custom") {
    const matched = dark ? state.backdropDark : state.backdropLight;
    state.backdrop = matched;
    document.documentElement.dataset.backdrop = matched;
    if (save) localStorage.setItem("navesa.backdrop", matched);
  }
  syncThemeButton();
  if (notify) {
    toast(next === "auto" ? "主题：自动跟随系统" : next === "dark" ? "主题：深色模式" : "主题：浅色模式");
  }
  if (state.openPopover === "appearance") renderPopover();
}

function applyBackdrop(id) {
  state.backdrop = id;
  document.documentElement.dataset.backdrop = id;
  localStorage.setItem("navesa.backdrop", id);
  const preset = BACKDROPS.find(b => b.id === id);
  if (preset) {
    if (preset.theme === "dark") {
      state.backdropDark = id;
      localStorage.setItem("navesa.backdropDark", id);
    } else {
      state.backdropLight = id;
      localStorage.setItem("navesa.backdropLight", id);
    }
    // Switching explicitly to a light/dark preset previews that polarity
    const wantMode = preset.theme;
    state.themeMode = wantMode;
    document.documentElement.dataset.themeMode = wantMode;
    document.documentElement.dataset.theme = wantMode;
    localStorage.setItem("navesa.theme", wantMode);
    syncThemeButton();
  }
  renderPopover();
}

function applyCustomWallpaper(url) {
  const clean = String(url || "").trim();
  if (!clean) return toast("请输入图片链接或选择本地图片", "err");
  if (!/^(https?:\/\/|data:image\/)/i.test(clean)) {
    return toast("请输入以 http(s):// 开头的图片链接", "err");
  }
  try {
    localStorage.setItem("navesa.wallpaper", clean);
  } catch (_) {
    return toast("图片过大，无法缓存在浏览器本地，请换一张更小的图片或使用在线图片链接", "err");
  }
  state.customWallpaper = clean;
  document.documentElement.style.setProperty("--custom-wp", `url("${clean.replace(/"/g, '\\"')}")`);
  applyBackdrop("custom");
  toast("已切换自定义壁纸");
}

function applyWpBlur(px) {
  state.wpBlur = Number(px);
  document.documentElement.style.setProperty("--wp-blur", state.wpBlur + "px");
  localStorage.setItem("navesa.wpBlur", String(state.wpBlur));
}

function applyWpDim(pct) {
  state.wpDim = Number(pct);
  document.documentElement.style.setProperty("--wp-dim", (state.wpDim / 100).toFixed(2));
  localStorage.setItem("navesa.wpDim", String(state.wpDim));
}

function applyCardStyle(style) {
  state.cardStyle = style === "tile" ? "tile" : "card";
  localStorage.setItem("navesa.cardStyle", state.cardStyle);
  document.documentElement.classList.toggle("card-style-tile", state.cardStyle === "tile");
  renderPopover();
}

function togglePopover(kind) {
  closeMenu();
  state.openPopover = state.openPopover === kind ? null : kind;
  renderPopover();
}

/* ---------------- Core Bookmark & Navigation Actions ---------------- */

function setSelMode(on) {
  state.selMode = on;
  state.selSet.clear();
  state.openPopover = null;
  document.body.classList.toggle("selecting", on);
  renderAll();
}

function exportBookmarks() {
  const a = document.createElement("a");
  a.href = "/api/export";
  a.download = "navesa_bookmarks.html";
  document.body.appendChild(a);
  a.click();
  a.remove();
  toast("已开始下载书签 HTML");
}

function recordClick(id) {
  const b = byId(id);
  if (b) b.clicks = (b.clicks || 0) + 1;
  fetch(`/api/bookmarks/${id}/click`, { method: "POST", keepalive: true }).catch(() => {});
}

async function togglePin(list) {
  if (!list.length) return;
  const pin = !list.every(b => b.pinned);
  try {
    await Promise.all(list.map(b =>
      api(`/api/bookmarks/${b.id}/pin`, { method: "POST", body: JSON.stringify({ pinned: pin }) })
    ));
    toast(pin ? `已加入常用 (${list.length})` : `已移出常用 (${list.length})`);
  } catch (err) {
    toast(err.message, "err");
  }
  load();
}

async function moveBookmarks(list, cid) {
  if (!list.length) return;
  try {
    await Promise.all(list.map(b =>
      api("/api/bookmarks/" + b.id, { method: "PUT", body: JSON.stringify({ category_id: cid }) })
    ));
    toast(`已移动 ${list.length} 个网址到「${catName(cid)}」`);
  } catch (err) {
    toast(err.message, "err");
  }
  load();
}

async function refreshIcon(b) {
  try {
    await api(`/api/bookmarks/${b.id}/refresh-icon`, { method: "POST" });
    toast("正在重新抓取图标，几秒后自动刷新");
    setTimeout(load, 4000);
  } catch (err) {
    toast(err.message, "err");
  }
}

async function checkBookmarks(list) {
  if (!list.length) return toast("先勾选网址再检测", "err");
  toast(`开始检测 ${list.length} 个链接…`);
  const CONCURRENCY = 5;
  let i = 0, ok = 0, bad = 0;
  async function worker() {
    while (i < list.length) {
      const b = list[i++];
      try {
        const r = await api(`/api/bookmarks/${b.id}/check`, { method: "POST" });
        b.link_status = r.status;
        r.status === "ok" ? ok++ : bad++;
        const dot = document.querySelector(`.card[data-id="${b.id}"] .dot`);
        if (dot) {
          dot.hidden = false;
          dot.className = "dot fresh " + r.status;
          dot.title = r.status === "ok"
            ? `检测正常 (${r.ms}ms)`
            : "本机检测失败（可能是反爬或网络环境），不代表网站失效";
        }
      } catch (_) { bad++; }
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  toast(`检测完成：${ok} 个正常，${bad} 个失败`);
}

async function handleOp(action, id, triggerEl = null) {
  const b = byId(id);
  if (!b) return;
  try {
    if (action === "copy") {
      await copyText(b.url);
      if (triggerEl) {
        triggerEl.classList.add("copied");
        triggerEl.innerHTML = ICONS.check;
        setTimeout(() => {
          triggerEl.classList.remove("copied");
          triggerEl.innerHTML = ICONS.copy;
        }, 1200);
      }
      return;
    }
    if (action === "pin") return togglePin([b]);
    if (action === "edit") {
      return bookmarkModal(b, { onSaved: load, onDelete: bid => handleOp("del", bid) });
    }
    if (action === "del") {
      if (!await confirmDlg(`将「${b.name}」移入回收站？`)) return;
      await api("/api/bookmarks/" + id, { method: "DELETE" });
      toast("已移入回收站");
    } else if (action === "rest") {
      await api(`/api/bookmarks/${id}/restore`, { method: "POST" });
      toast("已恢复书签");
    } else if (action === "purge") {
      if (!await confirmDlg(`彻底删除「${b.name}」？此操作不可恢复。`, { okText: "彻底删除" })) return;
      await api(`/api/bookmarks/${id}/purge`, { method: "DELETE" });
      toast("已彻底删除");
    }
    load();
  } catch (err) {
    toast(err.message, "err");
  }
}

async function handleTool(tool) {
  state.openPopover = null;
  openDrawer(false);
  renderPopover();
  if (tool === "unlock") {
    const ok = await unlockModal();
    if (ok) {
      await load();
      toast("已进入编辑模式，改完可在设置中退出");
    }
  } else if (tool === "lock") {
    try {
      await api("/api/auth/lock", { method: "POST" });
      state.selMode = false;
      state.selSet.clear();
      document.body.classList.remove("selecting");
      await load();
      toast("已切回只读模式");
    } catch (err) { toast(err.message, "err"); }
  } else if (tool === "add") {
    bookmarkModal(null, { onSaved: load });
  } else if (tool === "select") {
    setSelMode(!state.selMode);
  } else if (tool === "cats") {
    catsModal({ onChanged: load });
  } else if (tool === "import") {
    importModal({
      onImported: () => {
        setView("all");
        load();
      },
    });
  } else if (tool === "export") {
    exportBookmarks();
  } else if (tool === "help") {
    helpModal();
  }
}

function navigateTo(key) {
  state.openPopover = null;
  openDrawer(false);
  setView(key, { clearSearch: true });
  $("#search").value = "";
  renderAll();
  const c = $("#content");
  c.classList.remove("view-enter");
  void c.offsetWidth;
  c.classList.add("view-enter");
  window.scrollTo({ top: 0, behavior: "instant" });
}

function openCardMenu(b, x, y) {
  if (state.readonly) {
    showMenu(x, y, [
      { label: "在新标签页打开", fn: () => { recordClick(b.id); window.open(b.url, "_blank", "noopener"); } },
      { label: "复制网址", fn: () => copyText(b.url) },
      { label: b.pinned ? "移出常用" : "加入常用", fn: () => togglePin([b]) },
    ]);
    return;
  }
  if (state.view === "trash") {
    showMenu(x, y, [
      { label: "恢复书签", fn: () => handleOp("rest", b.id) },
      { label: "彻底删除", danger: true, fn: () => handleOp("purge", b.id) },
    ]);
    return;
  }
  showMenu(x, y, [
    { label: "在新标签页打开", fn: () => { recordClick(b.id); window.open(b.url, "_blank", "noopener"); } },
    { label: "复制网址", fn: () => copyText(b.url) },
    { label: b.pinned ? "移出常用" : "⭐ 加入常用", fn: () => togglePin([b]) },
    "-",
    { label: "检测链接可用性", fn: () => checkBookmarks([b]) },
    { label: "重新抓取图标", fn: () => refreshIcon(b) },
    "-",
    { label: "移动到分类：", header: true },
    ...state.data.categories
      .filter(c => c.id !== b.category_id)
      .map(c => ({ label: "　" + catLabel(c), fn: () => moveBookmarks([b], c.id) })),
    "-",
    { label: "编辑书签", fn: () => handleOp("edit", b.id) },
    { label: "移入回收站", danger: true, fn: () => handleOp("del", b.id) },
  ]);
}

/* ---------------- Rail, Drawer, Header & Popover Events ---------------- */

$("#brandHome").addEventListener("click", () => navigateTo("all"));
$("#btnRailCollapse").addEventListener("click", () => setRailCollapsed(!state.railCollapsed));
$("#btnDrawerOpen").addEventListener("click", () => {
  if (window.innerWidth <= 1023) openDrawer(true);
  else setRailCollapsed(false);
});
$("#btnDrawerClose").addEventListener("click", () => openDrawer(false));
$("#drawerBackdrop").addEventListener("click", () => openDrawer(false));

$("#btnTheme").addEventListener("click", () => {
  const order = ["auto", "light", "dark"];
  const next = order[(order.indexOf(state.themeMode) + 1) % order.length];
  applyThemeMode(next, { save: true, notify: true });
});
mqlDark.addEventListener("change", () => {
  if (state.themeMode === "auto") applyThemeMode("auto", { save: false });
});
syncThemeButton();

$("#btnAppearance").addEventListener("click", () => togglePopover("appearance"));
$("#btnSettings").addEventListener("click", () => togglePopover("settings"));

// Left Glass Directory Tree Clicks & Drag-Drop Targets
const sideNav = $("#sideNav");
sideNav.addEventListener("click", e => {
  if (e.target.closest("#btnTreeToggle")) {
    const { groups } = catGroups();
    const allOpen = groups.every(g => state.expandedGroups.has(g.name));
    if (allOpen) state.expandedGroups.clear();
    else groups.forEach(g => state.expandedGroups.add(g.name));
    saveExpandedGroups();
    renderRail();
    return;
  }

  const expBtn = e.target.closest("[data-exp]");
  if (expBtn) {
    e.stopPropagation();
    const gname = expBtn.dataset.exp;
    if (state.expandedGroups.has(gname)) state.expandedGroups.delete(gname);
    else state.expandedGroups.add(gname);
    saveExpandedGroups();
    renderRail();
    return;
  }

  const navBtn = e.target.closest("[data-nav]");
  if (navBtn) navigateTo(navBtn.dataset.nav);
});

sideNav.addEventListener("dragover", e => {
  const t = e.target.closest("[data-cat]");
  if (!t || !state.dragCardId || state.readonly) return;
  e.preventDefault();
  t.classList.add("drag-over");
});
sideNav.addEventListener("dragleave", e => {
  const t = e.target.closest("[data-cat]");
  if (t) t.classList.remove("drag-over");
});
sideNav.addEventListener("drop", async e => {
  const t = e.target.closest("[data-cat]");
  if (!t || !state.dragCardId || state.readonly) return;
  e.preventDefault();
  t.classList.remove("drag-over");
  const b = byId(state.dragCardId);
  state.dragCardId = null;
  const cid = +t.dataset.cat;
  if (!b || b.category_id === cid) return;
  await moveBookmarks([b], cid);
});

// Appearance & Settings Popovers
const popoverRoot = $("#popoverRoot");
popoverRoot.addEventListener("click", e => {
  const tm = e.target.closest("[data-tmode]");
  if (tm) return applyThemeMode(tm.dataset.tmode, { save: true, notify: false });

  const sw = e.target.closest(".swatch[data-backdrop]");
  if (sw) return applyBackdrop(sw.dataset.backdrop);

  const cs = e.target.closest("[data-cstyle]");
  if (cs) return applyCardStyle(cs.dataset.cstyle);

  if (e.target.closest("#btnWpApply")) {
    return applyCustomWallpaper($("#wpUrlInput", popoverRoot)?.value);
  }
  if (e.target.closest("#btnWpFile")) {
    return $("#wpFileInput", popoverRoot)?.click();
  }
  if (e.target.closest("#btnWpClear")) {
    const isDark = document.documentElement.dataset.theme === "dark";
    const fallback = isDark ? state.backdropDark : state.backdropLight;
    state.backdrop = fallback;
    document.documentElement.dataset.backdrop = fallback;
    localStorage.setItem("navesa.backdrop", fallback);
    renderPopover();
    toast("已恢复内置氛围背景");
    return;
  }

  const tool = e.target.closest("[data-tool]");
  if (tool) return handleTool(tool.dataset.tool);

  const nav = e.target.closest("[data-nav]");
  if (nav) return navigateTo(nav.dataset.nav);
});

popoverRoot.addEventListener("input", e => {
  if (e.target.id === "wpBlurRange") {
    applyWpBlur(e.target.value);
    const valEl = e.target.nextElementSibling;
    if (valEl) valEl.textContent = `${e.target.value}px`;
  } else if (e.target.id === "wpDimRange") {
    applyWpDim(e.target.value);
    const valEl = e.target.nextElementSibling;
    if (valEl) valEl.textContent = `${e.target.value}%`;
  }
});

popoverRoot.addEventListener("keydown", e => {
  if (e.target.id === "wpUrlInput" && e.key === "Enter") {
    e.preventDefault();
    applyCustomWallpaper(e.target.value);
  }
});

popoverRoot.addEventListener("change", e => {
  if (e.target.id === "wpFileInput" && e.target.files?.[0]) {
    const file = e.target.files[0];
    if (file.size > 3.5 * 1024 * 1024) {
      return toast("本地壁纸请小于 3.5MB，或直接粘贴在线图片 URL", "err");
    }
    const reader = new FileReader();
    reader.onload = () => applyCustomWallpaper(reader.result);
    reader.readAsDataURL(file);
  }
});

/* ---------------- Search Hub ---------------- */

const searchInput = $("#search");

function executeSearch({ forceExternal = false } = {}) {
  const q = state.q.trim();
  if (!q) {
    searchInput.focus();
    return;
  }
  if (!forceExternal && state.searchMode === "local") {
    const res = filteredBookmarks(q);
    const target = res[state.searchIdx] || res[0];
    if (target) {
      recordClick(target.id);
      window.open(target.url, "_blank", "noopener");
      return;
    }
  }
  window.open(engineSearchUrl(q), "_blank", "noopener");
}

searchInput.addEventListener("input", () => {
  state.q = searchInput.value.trim();
  state.searchIdx = 0;
  renderRail();
  renderHero();
  renderContent();
});

searchInput.addEventListener("keydown", e => {
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    if (!state.q || state.searchMode !== "local") return;
    const res = filteredBookmarks();
    if (!res.length) return;
    e.preventDefault();
    state.searchIdx = e.key === "ArrowDown"
      ? (state.searchIdx + 1) % res.length
      : (state.searchIdx - 1 + res.length) % res.length;
    updateKbSel();
    return;
  }
  if (e.key === "Escape") {
    if (state.q) {
      state.q = "";
      searchInput.value = "";
      renderAll();
    }
    searchInput.blur();
    return;
  }
  if (e.key === "Enter") {
    e.preventDefault();
    executeSearch({ forceExternal: e.shiftKey });
  }
});

$("#btnSearchClear").addEventListener("click", () => {
  state.q = "";
  searchInput.value = "";
  renderAll();
  searchInput.focus();
});

$("#btnSearchGo").addEventListener("click", () => executeSearch());

$("#engineBar").addEventListener("click", async e => {
  const btn = e.target.closest("[data-eng]");
  if (!btn) return;
  const engId = btn.dataset.eng;
  if (engId === "__custom__") {
    const res = await customEngineModal(state.customEngine);
    if (res) {
      setCustomEngine(res.name, res.template);
      renderHero();
      renderContent();
      toast(`已启用自定义引擎：${res.name}`);
      searchInput.focus();
    }
    return;
  }
  setSearchMode(engId);
  renderRail();
  renderHero();
  renderContent();
  searchInput.focus();
});

/* ---------------- Content Delegation, Context Menu, Touch & Drag-to-Move ---------------- */

let lpTimer = null;
let lpFired = false;
const contentEl = $("#content");

contentEl.addEventListener("click", async e => {
  if (lpFired) { e.preventDefault(); lpFired = false; return; }

  const toolBtn = e.target.closest("[data-tool]");
  if (toolBtn) return handleTool(toolBtn.dataset.tool);

  const navBtn = e.target.closest("[data-nav]");
  if (navBtn) return navigateTo(navBtn.dataset.nav);

  const qtile = e.target.closest(".qtile[data-qid]");
  if (qtile) {
    recordClick(+qtile.dataset.qid);
    return;
  }

  if (e.target.closest("#btnEmptyTrash")) {
    if (!await confirmDlg(`清空回收站？${state.data.trash.length} 个网址将被彻底删除，不可恢复。`, { okText: "清空" })) return;
    try {
      await api("/api/trash/empty", { method: "POST" });
      toast("回收站已清空");
      load();
    } catch (err) { toast(err.message, "err"); }
    return;
  }

  const actBtn = e.target.closest(".act-btn");
  if (actBtn) {
    e.preventDefault();
    e.stopPropagation();
    handleOp(actBtn.dataset.action, +actBtn.dataset.id, actBtn);
    return;
  }

  const chev = e.target.closest(".chev");
  if (chev) {
    const sec = chev.closest(".sec");
    const cid = +sec.dataset.sec;
    sec.classList.toggle("collapsed");
    if (sec.classList.contains("collapsed")) state.collapsedSecs.add(cid);
    else state.collapsedSecs.delete(cid);
    saveCollapsedSecs();
    return;
  }

  const card = e.target.closest(".card");
  if (!card) return;
  const id = +card.dataset.id;
  if (state.view === "trash") { e.preventDefault(); return; }
  if (state.selMode) {
    e.preventDefault();
    if (state.selSet.has(id)) state.selSet.delete(id);
    else state.selSet.add(id);
    card.classList.toggle("selected");
    updateSelBar();
    return;
  }
  if (e.target.closest("a.card-link")) {
    recordClick(id);
  }
});

contentEl.addEventListener("contextmenu", e => {
  const card = e.target.closest(".card");
  if (!card) return;
  e.preventDefault();
  const b = byId(+card.dataset.id);
  if (b) openCardMenu(b, e.clientX, e.clientY);
});

contentEl.addEventListener("touchstart", e => {
  const card = e.target.closest(".card");
  if (!card || state.selMode) return;
  const t = e.touches[0];
  lpFired = false;
  lpTimer = setTimeout(() => {
    lpFired = true;
    const b = byId(+card.dataset.id);
    if (b) {
      if (navigator.vibrate) navigator.vibrate(25);
      openCardMenu(b, t.clientX, t.clientY);
    }
  }, 550);
}, { passive: true });
contentEl.addEventListener("touchmove", () => clearTimeout(lpTimer), { passive: true });
contentEl.addEventListener("touchend", e => {
  clearTimeout(lpTimer);
  if (lpFired) { e.preventDefault(); lpFired = false; }
}, { passive: false });

contentEl.addEventListener("dragstart", e => {
  const card = e.target.closest(".card[draggable='true']");
  if (!card) return;
  state.dragCardId = +card.dataset.id;
  card.classList.add("dragging");
  e.dataTransfer.effectAllowed = "move";
  try { e.dataTransfer.setData("text/plain", card.dataset.id); } catch (_) {}
});

contentEl.addEventListener("dragend", e => {
  const card = e.target.closest(".card");
  card && card.classList.remove("dragging");
  state.dragCardId = null;
});

/* ---------------- Batch Selection Dock ---------------- */

$("#selDone").onclick = () => setSelMode(false);
$("#selAll").onclick = () => {
  const cards = $$("#content .card");
  const allSelected = cards.length > 0 && cards.every(c => state.selSet.has(+c.dataset.id));
  cards.forEach(c => allSelected ? state.selSet.delete(+c.dataset.id) : state.selSet.add(+c.dataset.id));
  renderContent();
  updateSelBar();
};
$("#selPin").onclick = () => {
  if (!state.selSet.size) return toast("先勾选网址再操作", "err");
  const sel = [...state.selSet].map(byId).filter(Boolean);
  state.selSet.clear();
  togglePin(sel);
};
$("#selMove").onclick = e => {
  if (!state.selSet.size) return toast("先勾选网址再操作", "err");
  const r = e.currentTarget.getBoundingClientRect();
  showMenu(r.left, 8, state.data.categories.map(c => ({
    label: `${catLabel(c)} (${c.count})`,
    fn: () => {
      const sel = [...state.selSet].map(byId).filter(Boolean);
      state.selSet.clear();
      moveBookmarks(sel, c.id);
    },
  })));
  const menu = $(".ctx-menu");
  if (menu) {
    const barTop = $("#selBar").getBoundingClientRect().top;
    menu.style.maxHeight = Math.max(140, Math.min(window.innerHeight * 0.7, barTop - 18)) + "px";
    menu.style.top = Math.max(8, barTop - menu.offsetHeight - 10) + "px";
  }
};
$("#selCheck").onclick = () => {
  if (!state.selSet.size) return toast("先勾选网址再操作", "err");
  const sel = [...state.selSet].map(byId).filter(Boolean);
  state.selSet.clear();
  updateSelBar();
  checkBookmarks(sel);
};
$("#selDel").onclick = async () => {
  if (!state.selSet.size) return toast("先勾选网址再操作", "err");
  if (!await confirmDlg(`将选中的 ${state.selSet.size} 个网址移入回收站？`, { okText: "删除" })) return;
  const ids = [...state.selSet];
  state.selSet.clear();
  try {
    await Promise.all(ids.map(id => api("/api/bookmarks/" + id, { method: "DELETE" })));
    toast(`已移入回收站 ${ids.length} 个网址`);
  } catch (err) { toast(err.message, "err"); }
  load();
};

/* ---------------- Back to Top, Outside Click & Global Shortcuts ---------------- */

const backTopBtn = $("#btnBackTop");
window.addEventListener("scroll", () => {
  backTopBtn.hidden = window.scrollY < 360;
}, { passive: true });
backTopBtn.addEventListener("click", () => {
  window.scrollTo({ top: 0, behavior: "smooth" });
});

document.addEventListener("mousedown", e => {
  const m = $(".ctx-menu");
  if (m && !m.contains(e.target)) closeMenu();
  if (state.openPopover && !e.target.closest("#popoverRoot") && !e.target.closest("#btnAppearance") && !e.target.closest("#btnSettings")) {
    state.openPopover = null;
    renderPopover();
  }
});

document.addEventListener("keydown", e => {
  const typing = !!e.target.closest("input,textarea,select");
  const hasModal = !!$(".modal-overlay");

  if (!hasModal && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
    e.preventDefault();
    searchInput.focus();
    searchInput.select();
    return;
  }
  if (!hasModal && e.key === "/" && !typing) {
    e.preventDefault();
    searchInput.focus();
    return;
  }
  if (!hasModal && e.key === "?" && !typing) {
    e.preventDefault();
    helpModal();
    return;
  }
  if (e.key === "Escape") {
    if ($(".ctx-menu")) return closeMenu();
    if (state.openPopover) { state.openPopover = null; renderPopover(); return; }
    if (document.body.classList.contains("drawer-open")) return openDrawer(false);
    const ovs = $$(".modal-overlay");
    if (ovs.length) {
      const top = ovs[ovs.length - 1];
      top.remove();
      if (top._resolve) top._resolve(null);
      return;
    }
    if (state.selMode) return setSelMode(false);
    if (state.q) {
      state.q = "";
      searchInput.value = "";
      renderAll();
    }
    return;
  }
});

// Instant floating glass tooltip when PC left rail is collapsed into slim icon bar
const railTip = document.createElement("div");
railTip.className = "rail-tip";
document.body.appendChild(railTip);

sideNav.addEventListener("mouseover", e => {
  if (!state.railCollapsed || window.innerWidth <= 1023) return;
  const item = e.target.closest(".nav-item");
  if (!item) return;
  const text = item.dataset.tip || item.getAttribute("title");
  if (!text) return;
  const r = item.getBoundingClientRect();
  railTip.textContent = text;
  railTip.style.left = (r.right + 12) + "px";
  railTip.style.top = (r.top + r.height / 2) + "px";
  railTip.classList.add("show");
});
sideNav.addEventListener("mouseout", e => {
  if (e.target.closest(".nav-item")) railTip.classList.remove("show");
});
sideNav.addEventListener("click", () => railTip.classList.remove("show"));

window.addEventListener("navesa:readonly", () => {
  if (!state.readonly) load();
});

/* ---------------- Boot ---------------- */

setInterval(tickClock, 15000);
load();
