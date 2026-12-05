/* DOM, Escape, Fetch API & Visual Helper Utilities */

export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];

const ESC_MAP = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ESC_MAP[c]);

export const prettyHost = h => String(h || "").replace(/^www\./, "");

export async function api(path, opts = {}) {
  const res = await fetch(path, {
    headers: { "Content-Type": "application/json" },
    ...opts,
  });
  if (!res.ok) {
    let msg = `请求失败 (${res.status})`;
    try {
      const j = await res.json();
      if (j.error) msg = j.error;
    } catch (_) { /* ignore */ }
    const err = new Error(msg);
    err.status = res.status;
    if (res.status === 403 && !path.startsWith("/api/auth/")) {
      window.dispatchEvent(new CustomEvent("navesa:readonly"));
    }
    throw err;
  }
  return (res.headers.get("Content-Type") || "").includes("json")
    ? res.json()
    : res.text();
}

export function toast(msg, type) {
  const root = $("#toastRoot");
  if (!root) return;
  // Replace active non-error toast cleanly to prevent vertical stacking on rapid clicks
  if (type !== "err") {
    root.querySelectorAll(".toast:not(.err)").forEach(el => {
      clearTimeout(el._timer);
      el.remove();
    });
  }
  const t = document.createElement("div");
  t.className = "toast" + (type === "err" ? " err" : "");
  t.textContent = msg;
  root.appendChild(t);
  requestAnimationFrame(() => t.classList.add("show"));
  t._timer = setTimeout(() => {
    t.classList.remove("show");
    setTimeout(() => t.remove(), 240);
  }, type === "err" ? 3400 : 2200);
}

export async function copyText(text, successMsg = "已复制网址") {
  try {
    await navigator.clipboard.writeText(text);
    toast(successMsg);
  } catch (_) {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
    toast(successMsg);
  }
}

/* Harmonious soft-gradient SVG letter avatars for bookmarks without local favicons */
const AVATAR_PAIRS = [
  ["#5c7cfa", "#4263eb"],
  ["#845ef7", "#6741d9"],
  ["#339af0", "#1c7ed6"],
  ["#20c997", "#0ca678"],
  ["#f59f00", "#e67700"],
  ["#f06595", "#d6336c"],
  ["#22b8cf", "#1098ad"],
  ["#ff6b6b", "#e03131"],
];

export function avatarHTML(b) {
  const s = (b?.name || b?.host || "?").trim();
  const ch = [...s][0]?.toUpperCase() || "?";
  let h = 0;
  for (const c of (b?.host || b?.name || "?")) {
    h = (h * 31 + c.charCodeAt(0)) >>> 0;
  }
  const [c1, c2] = AVATAR_PAIRS[h % AVATAR_PAIRS.length];
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64">` +
    `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">` +
    `<stop offset="0%" stop-color="${c1}"/><stop offset="100%" stop-color="${c2}"/>` +
    `</linearGradient></defs>` +
    `<rect width="64" height="64" rx="14" fill="url(#g)"/>` +
    `<text x="32" y="33" dy="0.35em" text-anchor="middle" font-size="28" font-family="system-ui,sans-serif" font-weight="600" fill="#fff">${esc(ch)}</text>` +
    `</svg>`;
  return `<img class="avatar" alt="" src="data:image/svg+xml;utf8,${encodeURIComponent(svg)}">`;
}

/* Highlight multi-term search queries safely inside escaped text */
export function highlightText(text, query) {
  const raw = String(text ?? "");
  const terms = String(query || "").trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length || !raw) return esc(raw);
  const pattern = terms.map(t => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  const re = new RegExp(`(${pattern})`, "gi");
  return raw.split(re).map((part, i) =>
    i % 2 === 1 ? `<mark class="hl">${esc(part)}</mark>` : esc(part)
  ).join("");
}
