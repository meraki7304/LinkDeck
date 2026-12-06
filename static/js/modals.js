/* Modals, Dialogs & Context Menu */

import { $, $$, esc, api, toast } from "./api.js";
import { state, catLabel, catById, sortableCat, findDuplicateBookmark } from "./state.js";

/* ---------------- Context Menu ---------------- */

export function closeMenu() {
  const m = $(".ctx-menu");
  if (m) m.remove();
}

export function showMenu(x, y, items) {
  closeMenu();
  const m = document.createElement("div");
  m.className = "ctx-menu";
  m.innerHTML = items.map((it, i) =>
    it === "-"
      ? '<div class="sep"></div>'
      : `<button class="mi${it.danger ? " danger" : ""}${it.header ? " header" : ""}" data-i="${i}">${esc(it.label)}</button>`
  ).join("");
  document.body.appendChild(m);
  const w = m.offsetWidth;
  const h = m.offsetHeight;
  m.style.left = Math.max(8, Math.min(x, window.innerWidth - w - 8)) + "px";
  m.style.top = Math.max(8, Math.min(y, window.innerHeight - h - 8)) + "px";
  m.addEventListener("click", e => {
    const btn = e.target.closest(".mi");
    if (!btn) return;
    const it = items[+btn.dataset.i];
    if (!it || it.header) return;
    closeMenu();
    it.fn && it.fn();
  });
}

/* ---------------- Base Modal & Dialogs ---------------- */

export function openModal(html, extraClass = "") {
  closeMenu();
  const ov = document.createElement("div");
  ov.className = "modal-overlay";
  ov.innerHTML = `<div class="modal${extraClass ? " " + extraClass : ""}" role="dialog" aria-modal="true">${html}</div>`;
  document.body.appendChild(ov);
  ov.addEventListener("mousedown", e => {
    if (e.target === ov) {
      ov.remove();
      if (ov._resolve) ov._resolve(null);
    }
  });
  return ov;
}

export function confirmDlg(msg, { danger = true, okText = "确定" } = {}) {
  return new Promise(resolve => {
    const ov = openModal(`
      <h3>请确认</h3>
      <p class="msg">${esc(msg)}</p>
      <div class="modal-foot">
        <button class="btn" id="dlgCancel">取消</button>
        <button class="btn ${danger ? "danger" : "primary"}" id="dlgOk">${esc(okText)}</button>
      </div>`);
    const done = v => { ov.remove(); resolve(v); };
    ov._resolve = () => resolve(false);
    $("#dlgCancel", ov).onclick = () => done(false);
    $("#dlgOk", ov).onclick = () => done(true);
    $("#dlgOk", ov).focus();
  });
}

export function promptDlg(title, fields) {
  return new Promise(resolve => {
    const ov = openModal(`
      <h3>${esc(title)}</h3>
      ${fields.map(f => `<div class="form-row">
        <label for="pf_${f.id}">${esc(f.label)}</label>
        <input id="pf_${f.id}" value="${esc(f.value || "")}" placeholder="${esc(f.placeholder || "")}">
      </div>`).join("")}
      <div class="modal-foot">
        <button class="btn" id="dlgCancel">取消</button>
        <button class="btn primary" id="dlgOk">确定</button>
      </div>`);
    const done = v => { ov.remove(); resolve(v); };
    ov._resolve = () => resolve(null);
    $("#dlgCancel", ov).onclick = () => done(null);
    const submit = () => {
      const values = {};
      for (const f of fields) values[f.id] = $(`#pf_${f.id}`, ov).value.trim();
      done(values);
    };
    $("#dlgOk", ov).onclick = submit;
    $$("input", ov).forEach(inp => inp.addEventListener("keydown", e => {
      if (e.key === "Enter") submit();
    }));
    $(`#pf_${fields[0].id}`, ov)?.focus();
  });
}

/* ---------------- Add / Edit Bookmark Modal ---------------- */

export function bookmarkModal(bm, { onSaved, onDelete } = {}) {
  const isEdit = !!bm;
  const defaultCid = bm?.category_id || sortableCat() || state.data.categories.find(c => c.is_default)?.id || state.data.categories[0]?.id || 1;
  const ov = openModal(`
    <h3>${isEdit ? "编辑网址" : "添加网址"}</h3>
    <div class="form-row">
      <label for="fUrl">网址</label>
      <input id="fUrl" placeholder="example.com 或 https://example.com" value="${esc(bm?.url || "")}">
      <div id="fDupWarn" class="dup-warn" hidden></div>
    </div>
    <div class="form-row">
      <label for="fName">名称</label>
      <input id="fName" placeholder="留空则自动获取网页标题" value="${esc(bm?.name || "")}">
    </div>
    <div class="form-row">
      <label for="fCat">分类</label>
      <select id="fCat">${state.data.categories.map(c =>
        `<option value="${c.id}"${c.id === defaultCid ? " selected" : ""}>${esc(catLabel(c))}</option>`
      ).join("")}</select>
    </div>
    <div class="form-row">
      <label for="fDesc">简介 / 备注</label>
      <textarea id="fDesc" rows="2" placeholder="一句话介绍这个网站（会展示在卡片上）">${esc(bm?.description || "")}</textarea>
    </div>
    <label class="chk-row">
      <input type="checkbox" id="fPin"${bm?.pinned ? " checked" : ""}>
      <span>⭐ 加入常用（在首页顶部与分类内优先置顶）</span>
    </label>
    <div class="modal-foot">
      ${isEdit ? '<button class="btn danger left" id="fDel">移入回收站</button>' : ""}
      <button class="btn" id="fCancel">取消</button>
      <button class="btn primary" id="fSave">保存</button>
    </div>`);

  $("#fCancel", ov).onclick = () => ov.remove();

  const urlInput = $("#fUrl", ov);
  const dupWarn = $("#fDupWarn", ov);
  const checkDup = () => {
    const dup = findDuplicateBookmark(urlInput.value.trim(), bm?.id ?? null);
    if (dup) {
      const cat = catById(dup.category_id);
      dupWarn.textContent = `⚠ 已存在相同网址：「${dup.name}」（位于 ${cat ? catLabel(cat) : "未分类"}）`;
      dupWarn.hidden = false;
    } else {
      dupWarn.hidden = true;
    }
  };
  urlInput.addEventListener("input", checkDup);

  if (!isEdit) {
    urlInput.addEventListener("change", async () => {
      const u = urlInput.value.trim();
      const n = $("#fName", ov);
      if (!u || n.value) return;
      try {
        const r = await api("/api/fetch-title", { method: "POST", body: JSON.stringify({ url: u }) });
        if (r.title && !n.value) {
          n.value = r.title;
          n.placeholder = r.title;
        }
      } catch (_) { /* ignore network failure */ }
    });
  }

  let saving = false;
  const save = async () => {
    if (saving) return;
    const payload = {
      url: $("#fUrl", ov).value.trim(),
      name: $("#fName", ov).value.trim(),
      category_id: +$("#fCat", ov).value,
      description: $("#fDesc", ov).value.trim(),
      pinned: $("#fPin", ov).checked,
    };
    if (!payload.url) return toast("请输入网址", "err");
    saving = true;
    const btn = $("#fSave", ov);
    if (btn) btn.disabled = true;
    try {
      if (isEdit) await api("/api/bookmarks/" + bm.id, { method: "PUT", body: JSON.stringify(payload) });
      else await api("/api/bookmarks", { method: "POST", body: JSON.stringify(payload) });
      ov.remove();
      toast(isEdit ? "已保存修改" : "已添加网址");
      onSaved && onSaved();
    } catch (err) {
      saving = false;
      if (btn) btn.disabled = false;
      toast(err.message, "err");
    }
  };

  $("#fSave", ov).onclick = save;
  $("#fUrl", ov).addEventListener("keydown", e => e.key === "Enter" && save());
  $("#fName", ov).addEventListener("keydown", e => e.key === "Enter" && save());
  if (isEdit) {
    $("#fDel", ov).onclick = async () => {
      ov.remove();
      onDelete && onDelete(bm.id);
    };
  }
  $("#fUrl", ov).focus();
}

/* ---------------- Import HTML Bookmarks Modal ---------------- */

export function importModal({ onImported } = {}) {
  const ov = openModal(`
    <h3>导入浏览器书签</h3>
    <div class="drop" id="dropZone">📂 点击选择书签 HTML 文件，或直接拖到这里</div>
    <input type="file" id="fileInput" accept=".html,.htm" hidden>
    <details class="howto">
      <summary>如何从浏览器导出书签 HTML？</summary>
      <ul>
        <li><b>Edge</b>：Ctrl+Shift+O 打开收藏夹 → 工具栏「…」→ 导出收藏夹</li>
        <li><b>Chrome</b>：Ctrl+Shift+O 打开书签管理器 → 右上角「⋮」→ 导出书签</li>
        <li><b>Firefox</b>：Ctrl+Shift+O → 「导入和备份」→ 导出书签到文件…</li>
      </ul>
      <p style="margin:8px 0 0">文件夹会自动变成分类，重复网址自动跳过；导入前自动备份数据库。</p>
    </details>
    <div class="modal-foot"><button class="btn" id="iCancel">关闭</button></div>`);

  const dz = $("#dropZone", ov);
  const fi = $("#fileInput", ov);

  async function doImport(file) {
    if (file.size > 30 * 1024 * 1024) return toast("文件太大（>30MB）", "err");
    dz.textContent = "⏳ 正在导入…";
    try {
      const r = await api("/api/import", {
        method: "POST",
        body: await file.text(),
        headers: { "Content-Type": "text/html" },
      });
      $$(".modal-overlay").forEach(o => o.remove());
      toast(`导入 ${r.imported} 个网址，重复 ${r.skipped} 个，回收站中 ${r.trashed || 0} 个，无效或不支持 ${r.invalid || 0} 个，新建 ${r.categories_created.length} 个分类（已备份：${r.backup}）`);
      onImported && onImported();
    } catch (err) {
      toast("导入失败：" + err.message, "err");
      dz.textContent = "📂 点击选择书签 HTML 文件，或直接拖到这里";
    }
  }

  dz.onclick = () => fi.click();
  fi.onchange = () => fi.files[0] && doImport(fi.files[0]);
  dz.ondragover = e => { e.preventDefault(); dz.classList.add("over"); };
  dz.ondragleave = () => dz.classList.remove("over");
  dz.ondrop = e => {
    e.preventDefault();
    dz.classList.remove("over");
    const f = e.dataTransfer.files[0];
    if (f) doImport(f);
  };
  $("#iCancel", ov).onclick = () => ov.remove();
}

/* ---------------- Category Manager Modal ---------------- */

export function catsModal({ onChanged } = {}) {
  const ov = openModal(`
    <h3>分类与分组管理</h3>
    <p class="cat-tip">「所属分组」决定左侧一级目录，同名分组会自动聚在一起；分组留空则作为独立分类显示。支持上下调整顺序。</p>
    <datalist id="grpSuggestions"></datalist>
    <div class="cat-add">
      <input id="newCat" placeholder="新分类名称">
      <input id="newGrp" class="grp-in" list="grpSuggestions" placeholder="所属分组（可选）">
      <button class="btn primary" id="addCat">添加</button>
    </div>
    <div id="catList"></div>
    <div class="modal-foot"><button class="btn" id="cClose">关闭</button></div>`, "wide");

  const renderList = () => {
    const uniqueGrps = [...new Set(state.data.categories.map(c => c.grp).filter(Boolean))];
    $("#grpSuggestions", ov).innerHTML = uniqueGrps.map(g => `<option value="${esc(g)}"></option>`).join("");

    const cats = state.data.categories;
    $("#catList", ov).innerHTML = cats.map((c, idx) => `
      <div class="cat-row" data-id="${c.id}">
        <div class="cat-move-btns">
          <button class="cat-mv up" title="上移"${idx === 0 ? " disabled" : ""}>▲</button>
          <button class="cat-mv dn" title="下移"${idx === cats.length - 1 ? " disabled" : ""}>▼</button>
        </div>
        <input class="grp-in" list="grpSuggestions" value="${esc(c.grp || "")}" placeholder="分组"${c.is_default ? " disabled" : ""}>
        <input class="name-in" value="${esc(c.name)}"${c.is_default ? " disabled" : ""}>
        <span class="cnt">${c.count} 个</span>
        <button class="btn sm ren"${c.is_default ? ' disabled title="默认分类不能改名或移入分组"' : ""}>保存</button>
        <button class="btn sm danger del-cat"${c.is_default ? ' disabled title="默认分类不能删除"' : ""}>删除</button>
      </div>`).join("");

    $$(".cat-row", ov).forEach((row, idx) => {
      const id = +row.dataset.id;
      const orig = cats.find(x => x.id === id);

      const move = async delta => {
        const target = idx + delta;
        if (target < 0 || target >= cats.length) return;
        const ids = cats.map(c => c.id);
        [ids[idx], ids[target]] = [ids[target], ids[idx]];
        try {
          await api("/api/categories/reorder", { method: "POST", body: JSON.stringify({ ids }) });
          await onChanged();
          renderList();
        } catch (err) { toast(err.message, "err"); }
      };

      $(".up", row).onclick = () => move(-1);
      $(".dn", row).onclick = () => move(1);

      const saveRow = async () => {
        const name = $(".name-in", row).value.trim();
        const grp = $(".grp-in", row).value.trim();
        if (name === orig.name && grp === (orig.grp || "")) return;
        try {
          await api("/api/categories/" + id, { method: "PUT", body: JSON.stringify({ name, grp }) });
          await onChanged();
          renderList();
          toast("已保存分类");
        } catch (err) { toast(err.message, "err"); }
      };
      $(".ren", row).onclick = saveRow;
      $(".name-in", row).addEventListener("keydown", e => e.key === "Enter" && saveRow());
      $(".grp-in", row).addEventListener("keydown", e => e.key === "Enter" && saveRow());

      const delBtn = $(".del-cat", row);
      if (delBtn && !delBtn.disabled) {
        delBtn.onclick = async () => {
          const c = state.data.categories.find(x => x.id === id);
          if (!await confirmDlg(`删除分类「${catLabel(c)}」？其中 ${c.count} 个网址将移动到「未分类」。`, { okText: "删除" })) return;
          try {
            await api("/api/categories/" + id, { method: "DELETE" });
            await onChanged();
            renderList();
            toast("已删除分类");
          } catch (err) { toast(err.message, "err"); }
        };
      }
    });
  };

  renderList();

  let adding = false;
  const add = async () => {
    if (adding) return;
    const name = $("#newCat", ov).value.trim();
    const grp = $("#newGrp", ov).value.trim();
    if (!name) return toast("请输入分类名称", "err");
    adding = true;
    try {
      await api("/api/categories", { method: "POST", body: JSON.stringify({ name, grp }) });
      $("#newCat", ov).value = "";
      await onChanged();
      renderList();
      toast("已新建分类");
    } catch (err) { toast(err.message, "err"); }
    finally { adding = false; }
  };

  $("#addCat", ov).onclick = add;
  $("#newCat", ov).addEventListener("keydown", e => e.key === "Enter" && add());
  $("#newGrp", ov).addEventListener("keydown", e => e.key === "Enter" && add());
  $("#cClose", ov).onclick = () => ov.remove();
}

/* ---------------- Custom Engine & Help Modals ---------------- */

export async function customEngineModal(current) {
  const v = await promptDlg("自定义搜索引擎", [
    { id: "name", label: "引擎名称", value: current?.name || "", placeholder: "例如：秘塔 / Perplexity / 维基" },
    { id: "template", label: "搜索 URL 模板（%s 代表关键词）", value: current?.template || "", placeholder: "https://example.com/search?q=%s" },
  ]);
  if (!v) return null;
  if (!v.name) { toast("名称不能为空", "err"); return null; }
  if (!v.template.includes("%s")) { toast("模板必须包含 %s 占位符", "err"); return null; }
  return v;
}

export function helpModal() {
  const ov = openModal(`
    <h3>键盘快捷键</h3>
    <div class="kbd-grid">
      <div class="kbd-row"><span>聚焦搜索框</span><span><kbd>/</kbd> 或 <kbd>Ctrl</kbd> + <kbd>K</kbd></span></div>
      <div class="kbd-row"><span>在搜索结果中上下选择</span><span><kbd>↑</kbd> / <kbd>↓</kbd></span></div>
      <div class="kbd-row"><span>打开选中书签 / 执行搜索</span><span><kbd>Enter</kbd></span></div>
      <div class="kbd-row"><span>强制用外部搜索引擎搜索</span><span><kbd>Shift</kbd> + <kbd>Enter</kbd></span></div>
      <div class="kbd-row"><span>关闭弹窗 / 清空搜索 / 退出批量</span><span><kbd>Esc</kbd></span></div>
      <div class="kbd-row"><span>查看快捷键说明</span><span><kbd>?</kbd></span></div>
    </div>
    <div class="modal-foot"><button class="btn primary" id="hClose">知道了</button></div>`);
  $("#hClose", ov).onclick = () => ov.remove();
  $("#hClose", ov).focus();
}

export function unlockModal() {
  return new Promise(resolve => {
    const ov = openModal(`
      <h3>进入编辑模式</h3>
      <p class="cat-tip">输入部署时设置的编辑口令以临时解锁增删改功能；改完后可在设置菜单一键锁回只读。</p>
      <div class="form-row">
        <label for="unlockKey">编辑口令</label>
        <input id="unlockKey" type="password" autocomplete="current-password" placeholder="请输入编辑口令">
        <div id="unlockErr" class="unlock-err" hidden></div>
      </div>
      <div class="modal-foot">
        <button class="btn" id="uCancel">取消</button>
        <button class="btn primary" id="uOk">解锁编辑</button>
      </div>`);
    const done = v => { ov.remove(); resolve(v); };
    ov._resolve = () => resolve(false);
    const inp = $("#unlockKey", ov);
    const errEl = $("#unlockErr", ov);
    const okBtn = $("#uOk", ov);
    let busy = false;

    const submit = async () => {
      if (busy) return;
      const key = inp.value;
      if (!key) {
        errEl.textContent = "请输入编辑口令";
        errEl.hidden = false;
        inp.focus();
        return;
      }
      busy = true;
      okBtn.disabled = true;
      errEl.hidden = true;
      try {
        await api("/api/auth/unlock", { method: "POST", body: JSON.stringify({ key }) });
        done(true);
      } catch (err) {
        busy = false;
        okBtn.disabled = false;
        errEl.textContent = err.message || "解锁失败";
        errEl.hidden = false;
        inp.focus();
        inp.select();
      }
    };

    $("#uCancel", ov).onclick = () => done(false);
    okBtn.onclick = submit;
    inp.addEventListener("keydown", e => {
      if (e.key === "Enter") {
        e.preventDefault();
        submit();
      }
    });
    inp.focus();
  });
}
