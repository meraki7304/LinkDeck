/* Unified Crisp SVG Icon Set & Group Semantic Accents */

export const ICO = d =>
  `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;

export const ICONS = {
  home: ICO('<path d="M3 10.5 12 3l9 7.5"/><path d="M5.5 9.5V19a1.5 1.5 0 0 0 1.5 1.5h10A1.5 1.5 0 0 0 18.5 19V9.5"/>'),
  compass: ICO('<circle cx="12" cy="12" r="9.5"/><path d="m15.8 8.2-2.2 5.4-5.4 2.2 2.2-5.4z"/>'),
  star: ICO('<path d="M12 2.8l2.85 5.78 6.38.93-4.62 4.5 1.09 6.36L12 17.36l-5.7 3-1.09-6.36-4.62-4.5 6.38-.93z"/>'),
  sparkles: ICO('<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 14.5v4M17 16.5h4M5 3v3M3.5 4.5h3"/>'),
  code: ICO('<path d="M16 18l6-6-6-6M8 6l-6 6 6 6"/>'),
  server: ICO('<rect x="3" y="3.5" width="18" height="7" rx="2"/><rect x="3" y="13.5" width="18" height="7" rx="2"/><path d="M7 7h.01M7 17h.01"/>'),
  book: ICO('<path d="M2.5 4h6a4 4 0 0 1 4 4v12.5a3 3 0 0 0-3-2.5h-7zM21.5 4h-6a4 4 0 0 0-4 4v12.5a3 3 0 0 1 3-2.5h7z"/>'),
  wrench: ICO('<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94z"/>'),
  image: ICO('<rect x="3" y="3.5" width="18" height="17" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15.5l-5-5-13 10"/>'),
  wallet: ICO('<rect x="2.5" y="5.5" width="19" height="13" rx="2.5"/><path d="M16 12h2.5"/><path d="M2.5 9.5h19"/>'),
  briefcase: ICO('<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8.5 7V5a1.5 1.5 0 0 1 1.5-1.5h4A1.5 1.5 0 0 1 15.5 5v2"/>'),
  grid: ICO('<rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/>'),
  trash: ICO('<path d="M3.5 6h17M8.5 6V4.5a1.5 1.5 0 0 1 1.5-1.5h4a1.5 1.5 0 0 1 1.5 1.5V6"/><path d="M19 6v13a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M10 11v6M14 11v6"/>'),
  edit: ICO('<path d="M17 3.5a2.1 2.1 0 0 1 3 3L7.5 19 3 20.5 4.5 16z"/>'),
  copy: ICO('<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>'),
  check: ICO('<path d="M5 12.5 9.5 17 19 7.5"/>'),
  close: ICO('<path d="M18 6L6 18M6 6l12 12"/>'),
  undo: ICO('<path d="M2 4.5v6h6"/><path d="M4.2 15a9 9 0 1 0 1.9-9.4L2 10.5"/>'),
  chev: ICO('<path d="M9 18l6-6-6-6"/>'),
  arrowRight: ICO('<path d="M5 12h14M13 6l6 6-6 6"/>'),
  plus: ICO('<path d="M12 5v14M5 12h14"/>'),
  checks: ICO('<path d="M9 11.5l2 2 4.5-5"/><rect x="3.5" y="3.5" width="17" height="17" rx="4"/>'),
  down: ICO('<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M7 10l5 5 5-5"/><path d="M12 15V3"/>'),
  up: ICO('<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M17 8l-5-5-5 5"/><path d="M12 3v12"/>'),
  folder: ICO('<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>'),
  search: ICO('<circle cx="11" cy="11" r="7.5"/><path d="m20 20-3.8-3.8"/>'),
  globe: ICO('<circle cx="12" cy="12" r="9.5"/><path d="M2.5 12h19M12 2.5a14 14 0 0 1 0 19M12 2.5a14 14 0 0 0 0 19"/>'),
  sliders: ICO('<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M2 14h4M10 8h4M18 16h4"/>'),
  ext: ICO('<path d="M15 3h6v6M10 14L21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>'),
  lock: ICO('<rect x="4" y="11" width="16" height="10" rx="2.5"/><path d="M8 11V7.5a4 4 0 0 1 8 0V11"/>'),
  unlock: ICO('<rect x="4" y="11" width="16" height="10" rx="2.5"/><path d="M8 11V7.5a4 4 0 0 1 7.6-1.7"/>'),
};

export const GROUP_META = {
  "AI": { icon: ICONS.sparkles, accent: "#6366f1" },
  "前端": { icon: ICONS.code, accent: "#0ea5e9" },
  "后端": { icon: ICONS.server, accent: "#10b981" },
  "学习": { icon: ICONS.book, accent: "#f59e0b" },
  "工具": { icon: ICONS.wrench, accent: "#3b82f6" },
  "素材": { icon: ICONS.image, accent: "#ec4899" },
  "设计素材": { icon: ICONS.image, accent: "#ec4899" },
  "数字生活": { icon: ICONS.wallet, accent: "#14b8a6" },
  "工作": { icon: ICONS.briefcase, accent: "#8b5cf6" },
};

export function groupMeta(name) {
  return GROUP_META[name] || { icon: ICONS.grid, accent: "#64748b" };
}
