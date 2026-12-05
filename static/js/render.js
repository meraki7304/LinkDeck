/* Glass Startpage Renderers — Floating Left Glass Rail, Steady Hero & A-Z Airy Cards */

import { $, $$, esc, prettyHost, avatarHTML, highlightText } from "./api.js";
import { ICONS, groupMeta } from "./icons.js";
import {
  state,
  BACKDROPS,
  allEngines,
  activeExternalEngine,
  catById,
  catList,
  topBookmarks,
  catGroups,
  filteredBookmarks,
} from "./state.js";

/* ---------------- Airy Frosted-Glass Bookmark Card ---------------- */

function cardHTML(b, { trash = false, showCat = false, showClicks = false, query = "" } = {}) {
  const hostText = prettyHost(b.host);
  const descText = (b.description || "").trim();
  const tip = b.name + (descText ? `\n${descText}` : "") + `\n${b.url}`;
  const cat = showCat ? catById(b.category_id) : null;

  const nameHTML = query ? highlightText(b.name, query) : esc(b.name);
  const subText = descText || hostText || b.url;
  const subHTML = query ? highlightText(subText, query) : esc(subText);

  const dot = b.link_status
    ? `<i class="dot ${esc(b.link_status)}" title="${
        b.link_status === "ok"
          ? "检测正常"
          : "本机检测失败（可能是反爬或网络环境），不代表网站失效"
      }"></i>`
    : `<i class="dot" hidden></i>`;

  const actionsHTML = trash
    ? (state.readonly
        ? ""
        : `<div class="card-actions">
            <button class="act-btn" data-action="rest" data-id="${b.id}" title="恢复">${ICONS.undo}</button>
            <button class="act-btn del" data-action="purge" data-id="${b.id}" title="彻底删除">${ICONS.close}</button>
          </div>`)
    : `<div class="card-actions">
        <button class="act-btn pin${b.pinned ? " on" : ""}" data-action="pin" data-id="${b.id}" title="${b.pinned ? "移出常用" : "加入常用"}">${ICONS.star}</button>
        <button class="act-btn" data-action="copy" data-id="${b.id}" title="复制网址">${ICONS.copy}</button>
        ${state.readonly ? "" : `
          <button class="act-btn" data-action="edit" data-id="${b.id}" title="编辑">${ICONS.edit}</button>
          <button class="act-btn del" data-action="del" data-id="${b.id}" title="移入回收站">${ICONS.close}</button>
        `}
      </div>`;

  const pinBadge = !trash && b.pinned
    ? `<span class="pin-indicator" aria-hidden="true">${ICONS.star}</span>`
    : "";

  const favImg = b.icon
    ? `<img src="${esc(b.icon)}" alt="" loading="lazy" onerror="this.replaceWith(window.__avatar(${b.id}))">`
    : avatarHTML(b);

  const canDrag = !state.selMode && !state.readonly && !trash;

  const metaRow = (cat || (showClicks && b.clicks > 0))
    ? `<div class="card-meta-row">
        ${cat ? `<button class="card-cat-tag" data-nav="cat:${cat.id}" title="查看分类：${esc(cat.name)}">${esc(cat.name)}</button>` : ""}
        ${showClicks && b.clicks > 0 ? `<span class="card-clicks">${b.clicks} 次访问</span>` : ""}
      </div>`
    : "";

  return `<article class="card${trash ? " is-trash" : ""}${state.selSet.has(b.id) ? " selected" : ""}" data-id="${b.id}"${canDrag ? ' draggable="true"' : ""} title="${esc(tip)}">
    ${trash ? "" : `<a class="card-link" href="${esc(b.url)}" target="_blank" rel="noopener noreferrer" aria-label="${esc(b.name)}"></a>`}
    <span class="check" aria-hidden="true"></span>
    ${pinBadge}
    ${actionsHTML}
    <span class="fav">${favImg}${dot}</span>
    <div class="card-body">
      <div class="card-title-row">
        <span class="card-name">${nameHTML}</span>
      </div>
      <p class="card-desc">${subHTML}</p>
      ${metaRow}
    </div>
  </article>`;
}

function quickTileHTML(b) {
  const favImg = b.icon
    ? `<img src="${esc(b.icon)}" alt="" loading="lazy" onerror="this.replaceWith(window.__avatar(${b.id}))">`
    : avatarHTML(b);
  const tip = b.name + (b.description ? ` — ${b.description}` : "");
  return `<a class="qtile" data-qid="${b.id}" href="${esc(b.url)}" target="_blank" rel="noopener noreferrer" title="${esc(tip)}">
    <span class="qfav">${favImg}</span>
    <span class="qname">${esc(b.name)}</span>
  </a>`;
}

function gridHTML(list, opts = {}) {
  return `<div class="grid">${list.map(b => cardHTML(b, opts)).join("")}</div>`;
}

/* ---------------- Floating Left 2-Level Glass Directory Rail ---------------- */

export function renderRail() {
  const { groups, singles } = catGroups();
  const totalCount = state.data.bookmarks.length;
  const topCount = state.data.bookmarks.filter(b => b.pinned || b.clicks > 0).length;
  const activeSearch = !!(state.q && state.searchMode === "local");
  const allExpanded = groups.length > 0 && groups.every(g => state.expandedGroups.has(g.name));

  let html = `
    <div class="nav-row">
      <button class="nav-item${state.view === "all" && !activeSearch ? " active" : ""}" data-nav="all" data-tip="全部导航">
        <span class="nav-badge" style="--g-accent:var(--primary)">${ICONS.compass}</span>
        <span class="nav-label">全部导航</span>
        <span class="nav-cnt">${totalCount}</span>
      </button>
    </div>
    <div class="nav-row">
      <button class="nav-item${state.view === "top" && !activeSearch ? " active" : ""}" data-nav="top" data-tip="常用精选">
        <span class="nav-badge" style="--g-accent:#f59e0b">${ICONS.star}</span>
        <span class="nav-label">常用精选</span>
        <span class="nav-cnt">${topCount}</span>
      </button>
    </div>`;

  if (groups.length) {
    html += `<div class="rail-sep-head">
      <span>目录分类</span>
      <button class="rail-tree-btn" id="btnTreeToggle" title="${allExpanded ? "收起全部子分类" : "展开全部子分类"}">
        ${allExpanded ? "收起" : "展开"}
      </button>
    </div>`;

    for (const g of groups) {
      const meta = groupMeta(g.name);
      const isGrpActive = !activeSearch && state.view === "grp:" + g.name;
      const expanded = state.expandedGroups.has(g.name);

      html += `<div class="nav-group${expanded ? " expanded" : ""}" data-grp="${esc(g.name)}">
        <div class="nav-row">
          <button class="nav-item${isGrpActive ? " active" : ""}" data-nav="grp:${esc(g.name)}" data-tip="${esc(g.name)} (${g.count})">
            <span class="nav-badge" style="--g-accent:${meta.accent}">${meta.icon}</span>
            <span class="nav-label">${esc(g.name)}</span>
            <span class="nav-cnt">${g.count}</span>
          </button>
          <button class="nav-exp" data-exp="${esc(g.name)}" title="${expanded ? "收起子分类" : "展开子分类"}" aria-label="展开或收起${esc(g.name)}">
            ${ICONS.chev}
          </button>
        </div>
        <div class="nav-sublist">
          ${g.cats.map(c => {
            const subAct = !activeSearch && state.view === "cat:" + c.id;
            return `<button class="nav-sub${subAct ? " active" : ""}" data-nav="cat:${c.id}" data-cat="${c.id}" title="${esc(c.name)} (${c.count})">
              <span class="nav-label">${esc(c.name)}</span>
              <span class="nav-cnt">${c.count}</span>
            </button>`;
          }).join("")}
        </div>
      </div>`;
    }
  }

  const visibleSingles = singles.filter(c => c.count > 0);
  if (visibleSingles.length) {
    html += `<div class="rail-sep-head"><span>其它</span></div>`;
    for (const c of visibleSingles) {
      const act = !activeSearch && state.view === "cat:" + c.id;
      html += `<div class="nav-row">
        <button class="nav-item${act ? " active" : ""}" data-nav="cat:${c.id}" data-cat="${c.id}" data-tip="${esc(c.name)}">
          <span class="nav-badge" style="--g-accent:#64748b">${ICONS.grid}</span>
          <span class="nav-label">${esc(c.name)}</span>
          <span class="nav-cnt">${c.count}</span>
        </button>
      </div>`;
    }
  }

  $("#sideNav").innerHTML = html;

  // Update Tablet / Mobile Drawer Trigger Label
  const trig = $("#navTriggerLabel");
  if (trig) {
    if (activeSearch) trig.textContent = `搜索「${state.q}」`;
    else if (state.view === "all") trig.textContent = "全部导航";
    else if (state.view === "top") trig.textContent = "常用精选";
    else if (state.view === "trash") trig.textContent = "回收站";
    else if (state.view.startsWith("grp:")) trig.textContent = state.view.slice(4);
    else if (state.view.startsWith("cat:")) {
      const c = catById(+state.view.slice(4));
      trig.textContent = c ? (c.grp ? `${c.grp} · ${c.name}` : c.name) : "目录";
    }
  }
}

/* ---------------- Always-Visible Steady Hero (Clock + Glass Search Pill) ---------------- */

export function tickClock() {
  const d = new Date();
  const pad = n => String(n).padStart(2, "0");
  const hhmm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const dateStr = `${d.getMonth() + 1}月${d.getDate()}日 周${"日一二三四五六"[d.getDay()]}`;
  const h = d.getHours();
  const greet = h < 5 ? "夜深了" : h < 9 ? "早上好" : h < 12 ? "上午好" : h < 14 ? "中午好" : h < 18 ? "下午好" : h < 23 ? "晚上好" : "夜深了";

  const clockEl = $("#heroClock");
  const subEl = $("#heroSubline");
  if (clockEl) {
    clockEl.innerHTML = `${pad(d.getHours())}<span class="clock-colon">:</span>${pad(d.getMinutes())}`;
  }
  if (subEl) {
    const total = state.data.bookmarks.length;
    subEl.textContent = `${dateStr} · ${greet}${total ? ` · 收录 ${total} 个精选站点` : ""}`;
  }
}

export function renderHero() {
  const input = $("#search");
  const clearBtn = $("#btnSearchClear");
  const kbdHint = $("#searchKbd");
  const isLocal = state.searchMode === "local";
  const extEng = activeExternalEngine();

  input.placeholder = isLocal
    ? "搜索站内书签，或切换引擎搜全网…"
    : `使用 ${extEng.name} 搜索全网，按 Enter 打开…`;
  clearBtn.hidden = !state.q;
  kbdHint.hidden = !!state.q;

  const engines = allEngines();
  $("#engineBar").innerHTML = `
    <button class="eng-pill${isLocal ? " active" : ""}" data-eng="local" role="tab" aria-selected="${isLocal}">
      ${ICONS.search}<span>站内</span>
    </button>
    <span class="eng-sep" aria-hidden="true"></span>
    ${engines.map(en => {
      const act = state.searchMode === en.id;
      return `<button class="eng-pill${act ? " active" : ""}" data-eng="${esc(en.id)}" role="tab" aria-selected="${act}">${esc(en.name)}</button>`;
    }).join("")}
    <button class="eng-pill" data-eng="__custom__" title="自定义搜索引擎">＋ 自定义</button>`;

  tickClock();
}

/* ---------------- Main Content Canvas ---------------- */

export function renderContent() {
  const main = $("#content");

  // 1. Live Local Search
  if (state.q && state.searchMode === "local") {
    const res = filteredBookmarks();
    const engines = allEngines();
    let html = `<section class="sec">
      <div class="section-bar">
        <div class="section-title-group">
          <h2 class="section-title">${ICONS.search}搜索「${esc(state.q)}」</h2>
          <span class="section-cnt">${res.length}</span>
        </div>
        <span class="section-tip">↑ ↓ 选择 · Enter 打开 · Esc 清空</span>
      </div>`;
    html += res.length
      ? gridHTML(res, { showCat: true, query: state.q })
      : `<div class="empty"><h3>没有找到匹配的站内书签</h3><p>试试更精简的关键词，或点击下方直接全网搜索</p></div>`;
    html += `<div class="engines-fallback">
      <span>全网搜索「${esc(state.q)}」：</span>
      ${engines.map(en => `<a class="btn sm" target="_blank" rel="noopener noreferrer" href="${esc(en.template.replace("%s", encodeURIComponent(state.q)))}">${esc(en.name)} ${ICONS.ext}</a>`).join("")}
    </div></section>`;
    main.innerHTML = html;
    updateKbSel();
    return;
  }

  // 2. Empty Database Onboarding
  if (!state.data.bookmarks.length && state.view !== "trash") {
    main.innerHTML = state.readonly
      ? `<div class="big-empty"><div class="emoji">🧭</div><h2>这个导航站还没有收录网址</h2><p>请等待维护者添加书签</p></div>`
      : `<div class="big-empty"><div class="emoji">🧭</div>
          <h2>打造你的私人玻璃起始页</h2>
          <p>支持一键导入 Chrome / Edge / Firefox 书签 HTML，数据纯本地保存</p>
          <div>
            <button class="btn primary" data-tool="add">${ICONS.plus} 添加网址</button>
            <button class="btn" data-tool="import" style="margin-left:8px">${ICONS.down} 导入收藏夹</button>
          </div></div>`;
    return;
  }

  // 3. Home All Directory ("all")
  if (state.view === "all") {
    const { groups, singles } = catGroups();
    const top = topBookmarks(10);
    let html = "";

    if (top.length) {
      html += `<section class="quick-section" aria-label="常用直达">
        <div class="section-bar">
          <div class="section-title-group">
            <h2 class="section-title" style="--g-accent:#f59e0b">${ICONS.star}常用直达</h2>
          </div>
          <div class="section-right">
            <button class="group-enter" data-nav="top">管理常用 ${ICONS.arrowRight}</button>
          </div>
        </div>
        <div class="quick-row">
          ${top.map(quickTileHTML).join("")}
        </div>
      </section>`;
    }

    for (const g of groups) {
      const nonEmptyCats = g.cats.filter(c => c.count > 0);
      if (!nonEmptyCats.length) continue;
      const meta = groupMeta(g.name);
      html += `<div class="group-block">
        <div class="group-banner">
          <div class="group-banner-left">
            <span class="group-badge" style="--g-accent:${meta.accent}">${meta.icon}</span>
            <h2>${esc(g.name)}</h2>
            <span class="section-cnt">${g.count}</span>
          </div>
        </div>
        ${nonEmptyCats.map(c => {
          const list = catList(c.id);
          const isCol = state.collapsedSecs.has(c.id);
          return `<section class="sec${isCol ? " collapsed" : ""}" data-sec="${c.id}">
            <div class="section-bar">
              <div class="section-title-group">
                <button class="chev" title="折叠 / 展开">${ICONS.chev}</button>
                <h3 class="section-title">${esc(c.name)}</h3>
                <span class="section-cnt">${list.length}</span>
              </div>
            </div>
            ${gridHTML(list)}
          </section>`;
        }).join("")}
      </div>`;
    }

    for (const c of singles.filter(x => x.count > 0)) {
      const list = catList(c.id);
      const isCol = state.collapsedSecs.has(c.id);
      html += `<section class="sec${isCol ? " collapsed" : ""}" data-sec="${c.id}">
        <div class="section-bar">
          <div class="section-title-group">
            <button class="chev" title="折叠 / 展开">${ICONS.chev}</button>
            <h2 class="section-title">${ICONS.grid}${esc(c.name)}</h2>
            <span class="section-cnt">${list.length}</span>
          </div>
        </div>
        ${gridHTML(list)}
      </section>`;
    }

    main.innerHTML = html;
    return;
  }

  // 4. Favorites ("top")
  if (state.view === "top") {
    const top = topBookmarks(36);
    main.innerHTML = top.length
      ? `<section class="sec">
          <div class="section-bar">
            <div class="section-title-group">
              <h2 class="section-title" style="--g-accent:#f59e0b">${ICONS.star}常用精选</h2>
              <span class="section-cnt">${top.length}</span>
            </div>
          </div>
          ${gridHTML(top, { showCat: true, showClicks: true })}
        </section>`
      : `<div class="empty"><h3>还没有常用网址</h3><p>悬停任意卡片点击星标即可置顶，日常点击最多的网站也会自动出现在这里</p></div>`;
    return;
  }

  // 5. Trash ("trash")
  if (state.view === "trash") {
    main.innerHTML = `<section class="sec">
      <div class="section-bar">
        <div class="section-title-group">
          <h2 class="section-title">${ICONS.trash}回收站</h2>
          <span class="section-cnt">${state.data.trash.length}</span>
        </div>
        <div class="section-right">
          <span class="section-tip">保留 30 天后自动清除</span>
          ${state.data.trash.length ? '<button class="btn sm danger" id="btnEmptyTrash">清空回收站</button>' : ""}
        </div>
      </div>
      ${state.data.trash.length
        ? gridHTML(state.data.trash, { trash: true, showCat: true })
        : '<div class="empty"><h3>回收站是空的</h3><p>删除的网址会先暂存在这里，随时可恢复</p></div>'}
    </section>`;
    return;
  }

  // 6. Primary Group View ("grp:<name>")
  if (state.view.startsWith("grp:")) {
    const gname = state.view.slice(4);
    const g = catGroups().groups.find(x => x.name === gname);
    if (!g) {
      state.view = "all";
      return renderContent();
    }
    const meta = groupMeta(g.name);
    const nonEmpty = g.cats.filter(c => c.count > 0);
    if (!nonEmpty.length) {
      main.innerHTML = `<div class="empty"><h3>这个分组还是空的</h3><p>${state.readonly ? "暂无收录站点" : "打开右上角设置中的「添加网址」开始收藏"}</p></div>`;
      return;
    }
    main.innerHTML = `<div class="group-block">
      <div class="group-banner">
        <div class="group-banner-left">
          <span class="group-badge" style="--g-accent:${meta.accent}">${meta.icon}</span>
          <h2>${esc(g.name)}</h2>
          <span class="section-cnt">${g.count}</span>
        </div>
        <span class="section-tip">${state.readonly ? "按 A-Z 排序" : "按 A-Z 排序 · 拖卡片到左侧子分类可移动"}</span>
      </div>
      ${nonEmpty.map(c => {
        const list = catList(c.id);
        const isCol = state.collapsedSecs.has(c.id);
        return `<section class="sec${isCol ? " collapsed" : ""}" data-sec="${c.id}">
          <div class="section-bar">
            <div class="section-title-group">
              <button class="chev" title="折叠 / 展开">${ICONS.chev}</button>
              <h3 class="section-title">${esc(c.name)}</h3>
              <span class="section-cnt">${list.length}</span>
            </div>
          </div>
          ${gridHTML(list)}
        </section>`;
      }).join("")}
    </div>`;
    return;
  }

  // 7. Single Category View ("cat:<id>")
  const cid = +state.view.slice(4);
  const c = catById(cid);
  if (!c) {
    state.view = "all";
    return renderContent();
  }
  const list = catList(cid);
  const meta = c.grp ? groupMeta(c.grp) : { icon: ICONS.grid, accent: "var(--primary)" };
  main.innerHTML = `<section class="sec">
    <div class="section-bar">
      <div class="section-title-group">
        ${c.grp ? `<button class="group-enter" data-nav="grp:${esc(c.grp)}" style="padding:4px 8px;margin-left:-4px">${esc(c.grp)} /</button>` : ""}
        <h2 class="section-title" style="--g-accent:${meta.accent}">${esc(c.name)}</h2>
        <span class="section-cnt">${list.length}</span>
      </div>
      <span class="section-tip">${state.readonly ? "按 A-Z 排序" : "按 A-Z 排序 · 拖卡片到左侧分类可移动"}</span>
    </div>
    ${list.length
      ? gridHTML(list)
      : `<div class="empty"><h3>这个分类还是空的</h3><p>${state.readonly ? "暂无收录站点" : "打开右上角设置中的「添加网址」录入网址"}</p></div>`}
  </section>`;
}

/* ---------------- Floating Popovers: Appearance & Settings ---------------- */

export function renderPopover() {
  const root = $("#popoverRoot");
  const btnApp = $("#btnAppearance");
  const btnSet = $("#btnSettings");
  btnApp.classList.toggle("active", state.openPopover === "appearance");
  btnSet.classList.toggle("active", state.openPopover === "settings");

  if (!state.openPopover) {
    root.hidden = true;
    root.innerHTML = "";
    return;
  }

  if (state.openPopover === "appearance") {
    root.innerHTML = `
      <div class="pop-section">
        <div class="pop-title">深浅主题</div>
        <div class="style-seg tri">
          <button class="style-opt${state.themeMode === "auto" ? " active" : ""}" data-tmode="auto">自动</button>
          <button class="style-opt${state.themeMode === "light" ? " active" : ""}" data-tmode="light">浅色</button>
          <button class="style-opt${state.themeMode === "dark" ? " active" : ""}" data-tmode="dark">深色</button>
        </div>
      </div>
      <div class="pop-section">
        <div class="pop-title">氛围背景</div>
        <div class="swatch-grid">
          ${BACKDROPS.map(b => `
            <button class="swatch${state.backdrop === b.id ? " active" : ""}" data-backdrop="${b.id}">
              <span class="swatch-preview" style="background:${b.preview}"></span>
              <span class="swatch-name">${esc(b.name)}</span>
            </button>`).join("")}
        </div>
      </div>
      <div class="pop-section">
        <div class="pop-title">自定义壁纸</div>
        <div class="wp-input-row">
          <input id="wpUrlInput" type="url" placeholder="粘贴图片 URL…" value="${esc(state.customWallpaper.startsWith("data:") ? "" : state.customWallpaper)}">
          <button class="btn sm primary" id="btnWpApply">应用</button>
        </div>
        <div class="wp-input-row" style="margin-top:6px">
          <button class="btn sm" id="btnWpFile" style="flex:1;justify-content:center">选择本地图片</button>
          <input type="file" id="wpFileInput" accept="image/*" hidden>
          ${state.backdrop === "custom" ? '<button class="btn sm ghost" id="btnWpClear">恢复默认</button>' : ""}
        </div>
        ${state.backdrop === "custom" ? `
          <div class="range-row">
            <span>磨砂模糊</span>
            <input type="range" id="wpBlurRange" min="0" max="24" value="${state.wpBlur}">
            <span>${state.wpBlur}px</span>
          </div>
          <div class="range-row">
            <span>遮罩浓度</span>
            <input type="range" id="wpDimRange" min="0" max="75" value="${state.wpDim}">
            <span>${state.wpDim}%</span>
          </div>` : ""}
      </div>
      <div class="pop-section">
        <div class="pop-title">卡片样式</div>
        <div class="style-seg">
          <button class="style-opt${state.cardStyle === "card" ? " active" : ""}" data-cstyle="card">轻盈卡片</button>
          <button class="style-opt${state.cardStyle === "tile" ? " active" : ""}" data-cstyle="tile">极简瓷砖</button>
        </div>
      </div>`;
    root.hidden = false;
    return;
  }

  if (state.readonly) {
    root.innerHTML = `<div class="menu-list">
      <div class="pop-title" style="margin-bottom:6px">Navesa · 只读模式</div>
      ${state.canUnlock ? `
        <button class="menu-item" data-tool="unlock">${ICONS.unlock}<span>进入编辑模式</span></button>
        <div class="menu-sep"></div>
      ` : ""}
      <button class="menu-item" data-tool="export">${ICONS.up}<span>导出书签 HTML</span></button>
      <button class="menu-item" data-tool="help">${ICONS.compass}<span>键盘快捷键</span><span class="m-badge">?</span></button>
    </div>`;
  } else {
    root.innerHTML = `<div class="menu-list">
      ${state.unlocked ? `
        <button class="menu-item lock-item" data-tool="lock">${ICONS.lock}<span>退出编辑模式</span><span class="m-badge">回只读</span></button>
        <div class="menu-sep"></div>
      ` : ""}
      <button class="menu-item" data-tool="add">${ICONS.plus}<span>添加网址</span></button>
      <button class="menu-item${state.selMode ? " active" : ""}" data-tool="select">${ICONS.checks}<span>${state.selMode ? "退出批量管理" : "批量管理"}</span></button>
      <button class="menu-item" data-tool="cats">${ICONS.folder}<span>分类与分组管理</span></button>
      <div class="menu-sep"></div>
      <button class="menu-item" data-tool="import">${ICONS.down}<span>导入浏览器书签</span></button>
      <button class="menu-item" data-tool="export">${ICONS.up}<span>导出书签 HTML</span></button>
      <div class="menu-sep"></div>
      <button class="menu-item${state.view === "trash" ? " active" : ""}" data-nav="trash">${ICONS.trash}<span>回收站</span><span class="m-badge">${state.data.trash.length}</span></button>
      <button class="menu-item" data-tool="help">${ICONS.compass}<span>键盘快捷键</span><span class="m-badge">?</span></button>
    </div>`;
  }
  root.hidden = false;
}

/* ---------------- Footer, Selection Bar & Keyboard Highlight ---------------- */

export function renderFooter() {
  const f = $("#siteFooter");
  if (!f) return;
  const total = state.data.bookmarks.length;
  const catCnt = state.data.categories.filter(c => c.count > 0).length;
  const modeTag = state.readonly ? " · 只读模式" : (state.unlocked ? " · 编辑模式" : "");
  f.innerHTML = `
    <span>Navesa 个人导航 · ${total} 个精选站点 · ${catCnt} 个分类${modeTag}</span>
    <span class="footer-kbd-hints">
      <span><kbd>/</kbd>搜索</span>
      <span><kbd>?</kbd>快捷键</span>
    </span>`;
}

export function updateSelBar() {
  const bar = $("#selBar");
  bar.hidden = !state.selMode;
  $("#selCount").textContent = `已选 ${state.selSet.size} 项`;
}

export function updateKbSel() {
  const cards = $$("#content .card");
  cards.forEach(c => c.classList.remove("kbsel"));
  const el = cards[state.searchIdx];
  if (el) {
    el.classList.add("kbsel");
    el.scrollIntoView({ block: "nearest" });
  }
}

export function renderAll() {
  document.documentElement.classList.toggle("card-style-tile", state.cardStyle === "tile");
  renderRail();
  renderHero();
  renderContent();
  renderFooter();
  updateSelBar();
  renderPopover();
}
