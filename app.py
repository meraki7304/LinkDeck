#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Navesa · 本地网址导航

零依赖（仅 Python 标准库），双击 start.bat 或运行 `python app.py` 启动。
数据保存在 data/navesa.db，网站图标缓存在 data/favicons/。
"""
import base64
import hashlib
import hmac
import html as html_mod
import json
import os
import queue
import re
import secrets
import socket
import sqlite3
import ssl
import sys
import threading
import time
import traceback
import urllib.error
import urllib.parse
import urllib.request
import uuid
import webbrowser
from contextlib import closing, contextmanager
from html.parser import HTMLParser
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DATA_DIR = ROOT / "data"
DB_PATH = DATA_DIR / "navesa.db"
FAVICON_DIR = DATA_DIR / "favicons"
STATIC_DIR = ROOT / "static"

HOST = os.environ.get("NAVESA_HOST", "127.0.0.1")
PORT = 8765
# 只读模式默认开启（公网部署安全）：页面默认只能浏览/搜索/点击统计/收藏，写接口全部拒绝。
# 配置 NAVESA_EDIT_KEY 后，可在页面「设置 → 进入编辑模式」输入口令临时解锁编辑（HttpOnly Cookie 会话），改完一键锁回。
# 如需彻底免密常开编辑（兼容旧用法/自动化测试），可设 NAVESA_READONLY=0。
READ_ONLY = os.environ.get("NAVESA_READONLY", "1").lower() not in ("0", "false", "no")
EDIT_KEY = os.environ.get("NAVESA_EDIT_KEY", "").strip()
try:
    EDIT_TTL = max(60, int(os.environ.get("NAVESA_EDIT_TTL", "86400")))
except ValueError:
    EDIT_TTL = 86400
EDIT_COOKIE = "navesa_edit"
_SESSION_SECRET = secrets.token_bytes(32)
_auth_lock = threading.Lock()
_auth_fails = {}
UNCATEGORIZED = "未分类"
UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/124.0 Safari/537.36 NavesaLocal/1.0")

try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

# ---------------------------------------------------------------- 数据库

SCHEMA = """
CREATE TABLE IF NOT EXISTS categories(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  grp TEXT NOT NULL DEFAULT '',
  sort INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE TABLE IF NOT EXISTS bookmarks(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category_id INTEGER NOT NULL DEFAULT 1,
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  clicks INTEGER NOT NULL DEFAULT 0,
  sort INTEGER NOT NULL DEFAULT 0,
  pinned INTEGER NOT NULL DEFAULT 0,
  deleted_at TEXT,
  link_status TEXT NOT NULL DEFAULT '',
  checked_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_bookmarks_cat ON bookmarks(category_id);
CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value INTEGER NOT NULL);
"""


def query(sql, args=(), one=False):
    with closing(sqlite3.connect(DB_PATH)) as conn:
        conn.row_factory = sqlite3.Row
        rows = conn.execute(sql, args).fetchall()
        if one:
            return rows[0] if rows else None
        return rows


def execute(sql, args=()):
    with closing(sqlite3.connect(DB_PATH)) as conn:
        cur = conn.execute(sql, args)
        conn.commit()
        return cur.lastrowid


@contextmanager
def write_tx(tag=None, backup_if=None):
    """Reserve the writer only after taking a readable, still-current snapshot."""
    with closing(sqlite3.connect(DB_PATH)) as conn, conn:
        conn.row_factory = sqlite3.Row
        for _ in range(4):
            version = conn.execute("PRAGMA data_version").fetchone()[0]
            backup = backup_db(tag) if tag and (backup_if is None or backup_if(conn)) else None
            conn.execute("BEGIN IMMEDIATE")
            if not tag or conn.execute("PRAGMA data_version").fetchone()[0] == version:
                break
            conn.rollback()
            if backup is not None:
                (DATA_DIR / "backups" / backup).unlink(missing_ok=True)
        else:
            raise RuntimeError("database changed during snapshot; retry the operation")
        yield conn, backup


def _default_id(conn):
    row = conn.execute(
        "SELECT c.id FROM app_settings s JOIN categories c ON c.id=s.value WHERE s.key='default_category_id'"
    ).fetchone()
    if not row:
        raise RuntimeError("default category not initialized")
    return row[0]


def _ensure_default(conn):
    try:
        return _default_id(conn)
    except RuntimeError:
        row = conn.execute("SELECT id FROM categories WHERE name=? AND COALESCE(grp,'')='' ORDER BY id",
                           (UNCATEGORIZED,)).fetchone()
        cid = row[0] if row else conn.execute(
            "INSERT INTO categories(name,sort) VALUES(?,0)", (UNCATEGORIZED,)
        ).lastrowid
        conn.execute("INSERT OR REPLACE INTO app_settings VALUES('default_category_id',?)", (cid,))
        return cid


def init_db():
    DATA_DIR.mkdir(exist_ok=True)
    FAVICON_DIR.mkdir(exist_ok=True)
    with closing(sqlite3.connect(DB_PATH)) as conn:
        conn.executescript(SCHEMA)
    orphan_where = "WHERE NOT EXISTS (SELECT 1 FROM categories WHERE id=bookmarks.category_id)"
    with write_tx("before-category-repair",
                  lambda c: c.execute("SELECT 1 FROM bookmarks " + orphan_where + " LIMIT 1").fetchone()
                  ) as (conn, _):
        # 旧版本数据库迁移：补齐新增列
        cols = {r[1] for r in conn.execute("PRAGMA table_info(bookmarks)")}
        if "pinned" not in cols:
            conn.execute("ALTER TABLE bookmarks ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0")
        if "deleted_at" not in cols:
            conn.execute("ALTER TABLE bookmarks ADD COLUMN deleted_at TEXT")
        if "link_status" not in cols:
            conn.execute("ALTER TABLE bookmarks ADD COLUMN link_status TEXT NOT NULL DEFAULT ''")
        if "checked_at" not in cols:
            conn.execute("ALTER TABLE bookmarks ADD COLUMN checked_at TEXT")
        cat_cols = {r[1] for r in conn.execute("PRAGMA table_info(categories)")}
        if "grp" not in cat_cols:
            conn.execute("ALTER TABLE categories ADD COLUMN grp TEXT NOT NULL DEFAULT ''")
        cid = _ensure_default(conn)
        conn.execute("UPDATE bookmarks SET category_id=? " + orphan_where, (cid,))
        # 回收站超过 30 天的内容自动清除
        conn.execute("DELETE FROM bookmarks WHERE deleted_at IS NOT NULL "
                     "AND deleted_at < datetime('now','-30 day','localtime')")
        conn.commit()


def uncategorized_id():
    with closing(sqlite3.connect(DB_PATH)) as conn:
        return _default_id(conn)


# ---------------------------------------------------------------- 网络辅助

_ssl_ctx = ssl.create_default_context()
_ssl_ctx_noverify = ssl.create_default_context()
_ssl_ctx_noverify.check_hostname = False
_ssl_ctx_noverify.verify_mode = ssl.CERT_NONE


def http_get(url, timeout=6, max_bytes=1_500_000):
    """GET 请求，证书校验失败时自动降级重试，返回 (bytes, content-type)。"""
    last_err = None
    for ctx in (_ssl_ctx, _ssl_ctx_noverify):
        try:
            req = urllib.request.Request(
                url, headers={"User-Agent": UA, "Accept": "text/html,image/*,*/*;q=0.8"})
            with urllib.request.urlopen(req, timeout=timeout, context=ctx) as resp:
                return resp.read(max_bytes), resp.headers.get("Content-Type", "")
        except Exception as e:  # noqa: BLE001 - 本地工具，任何失败都降级
            last_err = e
    raise last_err


def decode_bytes(data, ctype=""):
    m = re.search(r"charset=[\"']?([\w\-]+)", ctype or "", re.I)
    enc = m.group(1) if m else None
    if not enc:
        head = data[:4096].decode("ascii", "ignore")
        m = re.search(r"<meta[^>]+charset=[\"']?([\w\-]+)", head, re.I)
        enc = m.group(1) if m else "utf-8"
    try:
        return data.decode(enc, "replace")
    except LookupError:
        return data.decode("utf-8", "replace")


TITLE_RE = re.compile(r"<title[^>]*>(.*?)</title>", re.I | re.S)


def fetch_title(url):
    data, ctype = http_get(url, timeout=6, max_bytes=400_000)
    m = TITLE_RE.search(decode_bytes(data, ctype))
    if not m:
        return None
    title = html_mod.unescape(re.sub(r"\s+", " ", m.group(1))).strip()
    return title[:120] or None


def check_url(url, timeout=8):
    """简单可达性检测：只要服务器有响应（哪怕 4xx/5xx）就算活着。"""
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    try:
        with urllib.request.urlopen(req, timeout=timeout, context=_ssl_ctx_noverify) as resp:
            resp.read(65536)
        return "ok"
    except urllib.error.HTTPError:
        return "ok"
    except Exception:  # noqa: BLE001
        return "dead"


def backup_db(tag):
    """Publish only complete, integrity-checked snapshots with unique names."""
    bdir = DATA_DIR / "backups"
    bdir.mkdir(exist_ok=True)
    stamp = time.strftime('%Y%m%d_%H%M%S')
    dest = bdir / f"navesa_{tag}_{stamp}_{time.time_ns():020d}_{uuid.uuid4().hex}.db"
    tmp = dest.with_suffix(".tmp")
    try:
        with closing(sqlite3.connect(DB_PATH)) as src, closing(sqlite3.connect(str(tmp))) as dst:
            src.backup(dst)
            if dst.execute("PRAGMA quick_check").fetchone() != ("ok",):
                raise RuntimeError("SQLite snapshot integrity check failed")
        tmp.replace(dest)
    finally:
        tmp.unlink(missing_ok=True)
    return dest.name


def prune_backups(tag):
    for old in sorted((DATA_DIR / "backups").glob(f"navesa_{tag}_*.db"))[:-5]:
        try:
            old.unlink(missing_ok=True)
        except OSError:
            pass


KNOWN_SCHEMES = {"http", "https", "ftp", "file", "javascript", "data", "mailto",
                 "tel", "about", "chrome", "edge", "vbscript", "blob"}


def normalize_url(url):
    url = (url or "").strip()
    if not url:
        return None, "网址不能为空"
    if not re.match(r"^[a-zA-Z][a-zA-Z0-9+.\-]*://", url):
        m = re.match(r"^([a-zA-Z][a-zA-Z0-9+.\-]*):", url)
        # "localhost:3000/x" 不是协议前缀，补 https://；javascript: 之类直接拒绝
        if m and m.group(1).lower() in KNOWN_SCHEMES:
            return None, "仅支持 http/https 链接"
        url = "https://" + url
    try:
        p = urllib.parse.urlsplit(url)
    except ValueError:
        return None, "网址格式不正确"
    if p.scheme.lower() not in ("http", "https"):
        return None, "仅支持 http/https 链接"
    host = p.hostname or ""
    if not host or ("." not in host and host != "localhost"):
        return None, "网址格式不正确"
    return url, None


def host_of(url):
    try:
        return (urllib.parse.urlsplit(url).netloc or "").lower()
    except ValueError:
        return ""


def dedup_key(url):
    p = urllib.parse.urlsplit(url)
    tail = p.path.rstrip("/")
    if p.query:
        tail += "?" + p.query
    return (p.netloc.lower() or p.path) + tail


# ---------------------------------------------------------------- 网站图标

_favicon_q = queue.Queue()
_favicon_pending = set()
_favicon_lock = threading.Lock()

LINK_TAG_RE = re.compile(r"<link\b[^>]*>", re.I)
REL_RE = re.compile(r"rel\s*=\s*[\"']([^\"']*)[\"']", re.I)
HREF_RE = re.compile(r"href\s*=\s*[\"']([^\"']*)[\"']", re.I)


def _favicon_path(host):
    return FAVICON_DIR / (hashlib.md5(host.encode("utf-8")).hexdigest()[:20] + ".ico")


def _looks_like_image(data):
    if not data or len(data) < 8:
        return False
    return (data[:8].startswith(b"\x89PNG") or data[:3] == b"GIF"
            or data[:2] == b"\xff\xd8" or data[:4] in (b"\x00\x00\x01\x00", b"\x00\x00\x02\x00")
            or data[:200].lower().lstrip().startswith((b"<svg", b"<?xml")))


def _save_favicon(host, data):
    if _looks_like_image(data):
        _favicon_path(host).write_bytes(data)
        return True
    return False


def _fetch_favicon(host):
    path = _favicon_path(host)
    if path.exists():
        return
    for scheme in ("https", "http"):
        try:
            data, _ = http_get(f"{scheme}://{host}/favicon.ico", timeout=5, max_bytes=300_000)
            if _save_favicon(host, data):
                return
        except Exception:  # noqa: BLE001
            pass
    # 退而求其次：解析首页 <link rel="icon">
    for scheme in ("https", "http"):
        try:
            data, ctype = http_get(f"{scheme}://{host}/", timeout=6, max_bytes=400_000)
            text = decode_bytes(data, ctype)
            for tag in LINK_TAG_RE.finditer(text):
                attrs = tag.group(0)
                rel = REL_RE.search(attrs)
                if not rel:
                    continue
                tokens = rel.group(1).lower().split()
                if "icon" not in tokens and "apple-touch-icon" not in tokens:
                    continue
                href = HREF_RE.search(attrs)
                if not href:
                    continue
                href = href.group(1).strip()
                if href.startswith("data:image"):
                    m = re.match(r"data:image/[\w.+\-]+;base64,(.+)", href, re.S)
                    if m and _save_favicon(host, base64.b64decode(m.group(1) + "===")):
                        return
                    continue
                icon_url = urllib.parse.urljoin(f"{scheme}://{host}/", href)
                data2, _ = http_get(icon_url, timeout=5, max_bytes=300_000)
                if _save_favicon(host, data2):
                    return
        except Exception:  # noqa: BLE001
            continue
    # 最终兜底：通过公共图标服务抓取并缓存到本地（抓取后完全离线使用）
    for fb_url in (
        f"https://www.google.com/s2/favicons?domain={urllib.parse.quote(host)}&sz=64",
        f"https://icons.duckduckgo.com/ip3/{urllib.parse.quote(host)}.ico",
    ):
        try:
            data3, _ = http_get(fb_url, timeout=6, max_bytes=300_000)
            if _save_favicon(host, data3):
                return
        except Exception:  # noqa: BLE001
            continue


def _favicon_worker():
    while True:
        host = _favicon_q.get()
        try:
            _fetch_favicon(host)
        except Exception:  # noqa: BLE001
            pass
        finally:
            with _favicon_lock:
                _favicon_pending.discard(host)
            _favicon_q.task_done()


def queue_favicon(url):
    host = host_of(url)
    if not host:
        return
    with _favicon_lock:
        if host in _favicon_pending or _favicon_path(host).exists():
            return
        _favicon_pending.add(host)
    _favicon_q.put(host)


def drop_favicon_if_unused(host, keep_url_ids=None):
    """删除某 host 的图标缓存（当没有其它网址还在使用时）。"""
    if not host:
        return
    for r in query("SELECT id, url FROM bookmarks"):
        if keep_url_ids and r["id"] in keep_url_ids:
            continue
        if host_of(r["url"]) == host:
            return
    _favicon_path(host).unlink(missing_ok=True)


# ---------------------------------------------------------------- 收藏夹 HTML 解析（Netscape 格式）

class BookmarkHTMLParser(HTMLParser):
    """解析浏览器导出的书签 HTML，产出 [{path: [文件夹...], url, name}]"""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.stack = []          # 每层 <dl> 对应的文件夹名
        self.next_dl_name = None
        self.cur_a = None
        self.items = []

    @staticmethod
    def _clean(parts):
        if isinstance(parts, str):
            return parts
        return re.sub(r"\s+", " ", "".join(parts)).strip()

    def handle_starttag(self, tag, attrs):
        tag = tag.lower()
        if tag == "h3":
            self.next_dl_name = []
        elif tag == "dl":
            name = self._clean(self.next_dl_name) if self.next_dl_name is not None else ""
            self.next_dl_name = None
            self.stack.append(name)
        elif tag == "a":
            self.cur_a = {"href": dict(attrs).get("href", ""), "text": []}

    def handle_startendtag(self, tag, attrs):
        if tag.lower() == "a":
            self.cur_a = {"href": dict(attrs).get("href", ""), "text": []}
            self.handle_endtag("a")

    def handle_data(self, data):
        if self.cur_a is not None:
            self.cur_a["text"].append(data)
        elif isinstance(self.next_dl_name, list):
            self.next_dl_name.append(data)

    def handle_endtag(self, tag):
        tag = tag.lower()
        if tag == "a" and self.cur_a is not None:
            url = (self.cur_a["href"] or "").strip()
            name = self._clean(self.cur_a["text"])
            if url:
                self.items.append({"path": [s for s in self.stack if s],
                                   "url": url, "name": name})
            self.cur_a = None
        elif tag == "h3":
            if self.next_dl_name is not None:
                self.next_dl_name = self._clean(self.next_dl_name)
        elif tag == "dl" and self.stack:
            self.stack.pop()


# ---------------------------------------------------------------- API 处理函数
# 约定：fn(raw_body_bytes, *url_groups) -> (status, payload[, headers])

def jbody(raw):
    if not raw:
        return {}
    try:
        v = json.loads(raw.decode("utf-8", "replace"))
        return v if isinstance(v, dict) else {}
    except Exception:  # noqa: BLE001
        return {}


def bm_json(r):
    host = host_of(r["url"])
    icon = None
    if host:
        fp = _favicon_path(host)
        if fp.exists():
            icon = "/favicons/" + base64.b64encode(host.encode("utf-8")).decode("ascii") + f"?v={int(fp.stat().st_mtime)}"
    return {"id": r["id"], "category_id": r["category_id"], "name": r["name"],
            "url": r["url"], "description": r["description"], "clicks": r["clicks"],
            "sort": r["sort"], "created_at": r["created_at"],
            "host": host, "icon": icon, "pinned": bool(r["pinned"]),
            "link_status": r["link_status"] or "", "checked_at": r["checked_at"]}


def _make_edit_token():
    exp = int(time.time()) + EDIT_TTL
    sig = hmac.new(_SESSION_SECRET, f"edit:{exp}".encode("ascii"), hashlib.sha256).hexdigest()
    return f"{exp}.{sig}"


def _valid_edit_token(token):
    if not EDIT_KEY or not token or "." not in token:
        return False
    exp_s, sig = token.split(".", 1)
    try:
        exp = int(exp_s)
    except ValueError:
        return False
    if exp <= int(time.time()):
        return False
    expected = hmac.new(_SESSION_SECRET, f"edit:{exp}".encode("ascii"), hashlib.sha256).hexdigest()
    return hmac.compare_digest(sig, expected)


def _auth_rate_limited(ip):
    now = time.time()
    with _auth_lock:
        recent = [t for t in _auth_fails.get(ip, []) if now - t < 300]
        _auth_fails[ip] = recent
        return len(recent) >= 8


def _auth_record_fail(ip):
    with _auth_lock:
        _auth_fails.setdefault(ip, []).append(time.time())


def _auth_clear_fail(ip):
    with _auth_lock:
        _auth_fails.pop(ip, None)


def api_data(raw, is_ro=None):
    if is_ro is None:
        is_ro = READ_ONLY
    cats = []
    counts = {r["category_id"]: r["c"] for r in
              query("SELECT category_id, COUNT(*) AS c FROM bookmarks "
                    "WHERE deleted_at IS NULL GROUP BY category_id")}
    default_id = uncategorized_id()
    for r in query("SELECT id, name, grp, sort FROM categories ORDER BY sort, id"):
        cats.append({"id": r["id"], "name": r["name"], "grp": r["grp"] or "",
                     "count": counts.get(r["id"], 0), "is_default": r["id"] == default_id})
    bms = [bm_json(r) for r in
           query("SELECT * FROM bookmarks WHERE deleted_at IS NULL ORDER BY sort, id")]
    # 只读模式（公网）不下发回收站内容，已删除的网址不对访客暴露
    trash = [] if is_ro else [bm_json(r) for r in
                              query("SELECT * FROM bookmarks WHERE deleted_at IS NOT NULL "
                                    "ORDER BY deleted_at DESC")]
    return 200, {"categories": cats, "bookmarks": bms, "trash": trash,
                 "readonly": is_ro,
                 "can_unlock": bool(READ_ONLY and EDIT_KEY),
                 "unlocked": bool(READ_ONLY and not is_ro)}


def _next_sort(cid):
    r = query("SELECT COALESCE(MAX(sort),-1)+1 AS s FROM bookmarks WHERE category_id=?",
              (cid,), one=True)
    return r["s"]


def api_bookmark_create(raw):
    b = jbody(raw)
    url, err = normalize_url(b.get("url"))
    if err:
        return 400, {"error": err}
    name = (b.get("name") or "").strip()[:200]
    if not name:
        try:
            name = fetch_title(url)
        except Exception:  # noqa: BLE001
            name = None
        name = name or host_of(url) or url
    desc = (b.get("description") or "").strip()[:500]
    with write_tx() as (conn, _):
        default = _default_id(conn)
        try:
            cid = int(b.get("category_id") or default)
        except (TypeError, ValueError):
            cid = default
        if not conn.execute("SELECT 1 FROM categories WHERE id=?", (cid,)).fetchone():
            cid = default
        pinned = 1 if b.get("pinned") else 0
        bid = conn.execute(
            "INSERT INTO bookmarks(category_id,name,url,description,pinned,sort) "
            "VALUES(?,?,?,?,?,(SELECT COALESCE(MAX(sort),-1)+1 FROM bookmarks WHERE category_id=?))",
            (cid,name,url,desc,pinned,cid),
        ).lastrowid
    queue_favicon(url)
    return 200, {"id": bid, "name": name}


def api_bookmark_update(raw, bid):
    b = jbody(raw)
    with write_tx() as (conn, _):
        row = conn.execute("SELECT * FROM bookmarks WHERE id=? AND deleted_at IS NULL", (bid,)).fetchone()
        if not row:
            return 404, {"error": "网址不存在"}
        url, err = normalize_url(b.get("url", row["url"]))
        if err:
            return 400, {"error": err}
        name = (b.get("name", row["name"]) or "").strip()[:200]
        if not name:
            name = host_of(url) or url
        desc = (b.get("description", row["description"]) or "").strip()[:500]
        cid = b.get("category_id", row["category_id"])
        try:
            cid = int(cid)
        except (TypeError, ValueError):
            cid = row["category_id"]
        if not conn.execute("SELECT id FROM categories WHERE id=?", (cid,)).fetchone():
            cid = row["category_id"]
        pinned = 1 if b.get("pinned", bool(row["pinned"])) else 0
        conn.execute("UPDATE bookmarks SET name=?, url=?, description=?, category_id=?, pinned=? WHERE id=?",
                (name, url, desc, cid, pinned, bid))
    old_host, new_host = host_of(row["url"]), host_of(url)
    if old_host != new_host:
        drop_favicon_if_unused(old_host)
        queue_favicon(url)
    return 200, {"id": int(bid), "name": name}


def api_bookmark_pin(raw, bid):
    b = jbody(raw)
    execute("UPDATE bookmarks SET pinned=? WHERE id=?", (1 if b.get("pinned") else 0, bid))
    return 200, {"ok": True}


def api_bookmark_delete(raw, bid):
    """软删除：移入回收站"""
    row = query("SELECT id FROM bookmarks WHERE id=? AND deleted_at IS NULL", (bid,), one=True)
    if not row:
        return 404, {"error": "网址不存在"}
    execute("UPDATE bookmarks SET deleted_at=datetime('now','localtime') WHERE id=?", (bid,))
    return 200, {"ok": True}


def api_bookmark_restore(raw, bid):
    execute("UPDATE bookmarks SET deleted_at=NULL WHERE id=?", (bid,))
    return 200, {"ok": True}


def api_bookmark_purge(raw, bid):
    row = query("SELECT url FROM bookmarks WHERE id=?", (bid,), one=True)
    if not row:
        return 404, {"error": "网址不存在"}
    execute("DELETE FROM bookmarks WHERE id=?", (bid,))
    drop_favicon_if_unused(host_of(row["url"]))
    return 200, {"ok": True}


def api_trash_empty(raw):
    for r in query("SELECT id, url FROM bookmarks WHERE deleted_at IS NOT NULL"):
        execute("DELETE FROM bookmarks WHERE id=?", (r["id"],))
        drop_favicon_if_unused(host_of(r["url"]))
    return 200, {"ok": True}


def api_bookmark_check(raw, bid):
    row = query("SELECT url FROM bookmarks WHERE id=?", (bid,), one=True)
    if not row:
        return 404, {"error": "网址不存在"}
    t0 = time.time()
    status = check_url(row["url"])
    execute("UPDATE bookmarks SET link_status=?, checked_at=datetime('now','localtime') WHERE id=?",
            (status, bid))
    return 200, {"status": status, "ms": int((time.time() - t0) * 1000)}


def api_bookmark_refresh_icon(raw, bid):
    row = query("SELECT url FROM bookmarks WHERE id=?", (bid,), one=True)
    if not row:
        return 404, {"error": "网址不存在"}
    _favicon_path(host_of(row["url"])).unlink(missing_ok=True)
    queue_favicon(row["url"])
    return 200, {"ok": True}


def api_bookmark_click(raw, bid):
    execute("UPDATE bookmarks SET clicks=clicks+1 WHERE id=?", (bid,))
    return 200, {"ok": True}


def api_reorder(raw):
    b = jbody(raw)
    try:
        cid = int(b.get("category_id"))
        ids = [int(i) for i in (b.get("ids") or [])]
    except (TypeError, ValueError):
        return 400, {"error": "参数不正确"}
    for i, bid in enumerate(ids):
        execute("UPDATE bookmarks SET sort=? WHERE id=? AND category_id=?", (i, bid, cid))
    return 200, {"ok": True}


def api_categories(raw):
    counts = {r["category_id"]: r["c"] for r in
              query("SELECT category_id, COUNT(*) AS c FROM bookmarks "
                    "WHERE deleted_at IS NULL GROUP BY category_id")}
    default_id = uncategorized_id()
    cats = [{"id": r["id"], "name": r["name"], "grp": r["grp"] or "",
             "count": counts.get(r["id"], 0), "is_default": r["id"] == default_id}
            for r in query("SELECT id, name, grp FROM categories ORDER BY sort, id")]
    return 200, {"categories": cats}


def api_categories_reorder(raw):
    b = jbody(raw)
    try:
        ids = [int(i) for i in (b.get("ids") or [])]
    except (TypeError, ValueError):
        return 400, {"error": "参数不正确"}
    for i, cid in enumerate(ids):
        execute("UPDATE categories SET sort=? WHERE id=?", (i, cid))
    return 200, {"ok": True}


def api_category_create(raw):
    b = jbody(raw)
    name = (b.get("name") or "").strip()[:60]
    grp = (b.get("grp") or "").strip()[:30]
    if not name:
        return 400, {"error": "分类名称不能为空"}
    if query("SELECT id FROM categories WHERE name=? AND COALESCE(grp,'')=?", (name, grp), one=True):
        return 400, {"error": "同名分类已存在（同组内）"}
    cid = execute("INSERT INTO categories(name, grp, sort) "
                  "VALUES(?, ?, (SELECT COALESCE(MAX(sort),0)+1 FROM categories))", (name, grp))
    return 200, {"id": cid, "name": name, "grp": grp}


def api_category_update(raw, cid):
    b = jbody(raw)
    name = (b.get("name") or "").strip()[:60]
    if not name:
        return 400, {"error": "分类名称不能为空"}
    with write_tx() as (conn, _):
        row = conn.execute("SELECT id, name, grp FROM categories WHERE id=?", (cid,)).fetchone()
        if not row:
            return 404, {"error": "分类不存在"}
        grp = (b.get("grp") or "").strip()[:30] if "grp" in b else (row["grp"] or "")
        if row["id"] == _default_id(conn) and (name, grp) != (row["name"], row["grp"] or ""):
            return 400, {"error": "默认分类不能改名或移入分组"}
        if conn.execute("SELECT 1 FROM categories WHERE name=? AND COALESCE(grp,'')=? AND id<>?",
                        (name,grp,cid)).fetchone():
            return 400, {"error": "同名分类已存在（同组内）"}
        conn.execute("UPDATE categories SET name=?,grp=? WHERE id=?", (name,grp,cid))
    return 200, {"ok": True}


def api_category_delete(raw, cid):
    with write_tx() as (conn, _):
        row = conn.execute("SELECT id FROM categories WHERE id=?", (cid,)).fetchone()
        if not row:
            return 404, {"error": "分类不存在"}
        default = _default_id(conn)
        if row["id"] == default:
            return 400, {"error": "默认分类不能删除"}
        conn.execute("UPDATE bookmarks SET category_id=? WHERE category_id=?", (default,cid))
        conn.execute("DELETE FROM categories WHERE id=?", (cid,))
    return 200, {"ok": True}


def _insert_bookmarks(conn, items):
    """Merge the complete HTML import within the caller's transaction."""
    active, trash = set(), set()
    for r in conn.execute("SELECT url,deleted_at FROM bookmarks"):
        (trash if r["deleted_at"] is not None else active).add(dedup_key(r["url"]))
    cat_ids = {(r["grp"] or "", r["name"]): r["id"]
               for r in conn.execute("SELECT id,name,grp FROM categories")}
    default = _default_id(conn)
    counts = {"imported": 0, "skipped": 0, "trashed": 0, "invalid": 0}
    created, icons = [], []
    for item in items:
        url, err = normalize_url(item["url"])
        if err:
            counts["invalid"] += 1
            continue
        key = dedup_key(url)
        if key in active:
            counts["skipped"] += 1
            continue
        if key in trash:
            counts["trashed"] += 1
            continue
        path = item["path"]
        cid = default
        if path:
            name = path[-1][:60] or UNCATEGORIZED
            grp = (path[-2] if len(path) > 1 else "")[:30]
            if (grp,name) not in cat_ids:
                cat_ids[grp,name] = conn.execute(
                    "INSERT INTO categories(name,grp,sort) "
                    "VALUES(?,?,(SELECT COALESCE(MAX(sort),0)+1 FROM categories))", (name,grp)
                ).lastrowid
                created.append((grp + " / " if grp else "") + name)
            cid = cat_ids[grp,name]
        title = item["name"][:200] or host_of(url) or url
        conn.execute("INSERT INTO bookmarks(category_id,name,url,description,sort) "
                     "VALUES(?,?,?,'',(SELECT COALESCE(MAX(sort),-1)+1 FROM bookmarks WHERE category_id=?))",
                     (cid,title,url,cid))
        active.add(key)
        icons.append(url)
        counts["imported"] += 1
    return counts, created, icons


def api_import(raw):
    if not raw:
        return 400, {"error": "没有收到文件内容"}
    parser = BookmarkHTMLParser()
    try:
        parser.feed(raw.decode("utf-8-sig", "replace"))
        parser.close()
    except Exception as exc:
        return 400, {"error": f"文件解析失败：{exc}"}
    if not parser.items:
        return 400, {"error": "没解析到任何书签：请上传浏览器导出的书签 HTML 文件"}
    with write_tx("before-import") as (conn, backup):
        counts, created, icons = _insert_bookmarks(conn, parser.items)
    prune_backups("before-import")
    for url in icons:
        queue_favicon(url)
    return 200, {**counts, "categories_created": created, "backup": backup}


def api_export(raw):
    parts = ['<!DOCTYPE NETSCAPE-Bookmark-file-1>',
             '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
             '<TITLE>Navesa Bookmarks</TITLE>', '<H1>Navesa Bookmarks</H1>', '<DL><p>']

    def esc(s):
        return html_mod.escape(str(s), quote=True)

    now = str(int(time.time()))

    def emit_bookmarks(cid, indent):
        for r in query("SELECT name, url FROM bookmarks WHERE category_id=? AND deleted_at IS NULL ORDER BY sort, id",
                       (cid,)):
            parts.append(f'{indent}<DT><A HREF="{esc(r["url"])}" ADD_DATE="{now}">{esc(r["name"])}</A>')

    cur_grp = None
    for c in query("SELECT id, name, grp FROM categories ORDER BY sort, id"):
        grp = c["grp"] or ""
        if grp != cur_grp:
            if cur_grp is not None:
                parts.append("  </DL><p>")   # 关闭上一个组级文件夹
            if grp:
                parts.append(f'  <DT><H3>{esc(grp)}</H3>')
                parts.append("  <DL><p>")
            cur_grp = grp or None
        parts.append(f'    <DT><H3>{esc(c["name"])}</H3>')
        parts.append("    <DL><p>")
        emit_bookmarks(c["id"], "        ")
        parts.append("    </DL><p>")
    if cur_grp is not None:
        parts.append("  </DL><p>")           # 关闭最后一个组级文件夹
    parts.append("</DL><p>")
    data = "\n".join(parts).encode("utf-8")
    return 200, data, {"Content-Type": "text/html; charset=utf-8",
                       "Content-Disposition": 'attachment; filename="navesa_bookmarks.html"'}


def api_fetch_title(raw):
    b = jbody(raw)
    url, err = normalize_url(b.get("url"))
    if err:
        return 400, {"error": err}
    try:
        return 200, {"title": fetch_title(url)}
    except Exception:  # noqa: BLE001
        return 200, {"title": None}


ROUTES = [
    ("GET", r"^/api/data$", api_data),
    ("POST", r"^/api/bookmarks$", api_bookmark_create),
    ("PUT", r"^/api/bookmarks/(\d+)$", api_bookmark_update),
    ("DELETE", r"^/api/bookmarks/(\d+)$", api_bookmark_delete),
    ("POST", r"^/api/bookmarks/(\d+)/click$", api_bookmark_click),
    ("POST", r"^/api/bookmarks/(\d+)/pin$", api_bookmark_pin),
    ("POST", r"^/api/bookmarks/(\d+)/restore$", api_bookmark_restore),
    ("DELETE", r"^/api/bookmarks/(\d+)/purge$", api_bookmark_purge),
    ("POST", r"^/api/bookmarks/(\d+)/check$", api_bookmark_check),
    ("POST", r"^/api/bookmarks/(\d+)/refresh-icon$", api_bookmark_refresh_icon),
    ("POST", r"^/api/trash/empty$", api_trash_empty),
    ("POST", r"^/api/reorder$", api_reorder),
    ("GET", r"^/api/categories$", api_categories),
    ("POST", r"^/api/categories$", api_category_create),
    ("POST", r"^/api/categories/reorder$", api_categories_reorder),
    ("PUT", r"^/api/categories/(\d+)$", api_category_update),
    ("DELETE", r"^/api/categories/(\d+)$", api_category_delete),
    ("POST", r"^/api/import$", api_import),
    ("GET", r"^/api/export$", api_export),
    ("POST", r"^/api/fetch-title$", api_fetch_title),
]

STATIC_MIME = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
               ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml",
               ".png": "image/png", ".ico": "image/x-icon", ".json": "application/json",
               ".woff2": "font/woff2"}


def sniff_mime(data):
    if data[:8].startswith(b"\x89PNG"):
        return "image/png"
    if data[:3] == b"GIF":
        return "image/gif"
    if data[:2] == b"\xff\xd8":
        return "image/jpeg"
    if data[:200].lower().lstrip().startswith((b"<svg", b"<?xml")):
        return "image/svg+xml"
    return "image/x-icon"


# ---------------------------------------------------------------- HTTP 服务

class Handler(BaseHTTPRequestHandler):
    server_version = "Navesa/1.0"
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):  # 安静模式
        pass

    def _send(self, status, data, ctype="application/json; charset=utf-8", extra=None):
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-cache")
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(data)

    def _body(self):
        try:
            n = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            n = 0
        if n <= 0:
            return b""
        if n > 32 * 1024 * 1024:
            return b""
        return self.rfile.read(n)

    def _cookie(self, name):
        raw = self.headers.get("Cookie")
        if not raw:
            return ""
        c = SimpleCookie()
        try:
            c.load(raw)
        except Exception:  # noqa: BLE001
            return ""
        m = c.get(name)
        return m.value if m else ""

    def _is_readonly(self):
        if not READ_ONLY:
            return False
        if EDIT_KEY and _valid_edit_token(self._cookie(EDIT_COOKIE)):
            return False
        return True

    def _cookie_header(self, value, max_age):
        parts = [f"{EDIT_COOKIE}={value}", "Path=/", "HttpOnly", "SameSite=Lax", f"Max-Age={max_age}"]
        if (self.headers.get("X-Forwarded-Proto") or "").lower() == "https":
            parts.append("Secure")
        return "; ".join(parts)

    def _client_ip(self):
        fwd = (self.headers.get("X-Forwarded-For") or "").split(",")[0].strip()
        return fwd or (self.client_address[0] if self.client_address else "unknown")

    def _handle_auth(self, path, raw):
        if path == "/api/auth/unlock":
            if not READ_ONLY:
                return self._send(200, b'{"ok":true,"readonly":false}')
            if not EDIT_KEY:
                return self._send(403, '{"error":"当前站点未配置 NAVESA_EDIT_KEY，不允许页面解锁"}'.encode("utf-8"))
            ip = self._client_ip()
            if _auth_rate_limited(ip):
                return self._send(429, '{"error":"口令错误次数过多，请 5 分钟后再试"}'.encode("utf-8"))
            given = str(jbody(raw).get("key") or "")
            if not given or not hmac.compare_digest(given.encode("utf-8"), EDIT_KEY.encode("utf-8")):
                _auth_record_fail(ip)
                return self._send(401, '{"error":"编辑口令不正确"}'.encode("utf-8"))
            _auth_clear_fail(ip)
            return self._send(
                200,
                b'{"ok":true,"readonly":false}',
                extra={"Set-Cookie": self._cookie_header(_make_edit_token(), EDIT_TTL)},
            )
        if path == "/api/auth/lock":
            payload = json.dumps({"ok": True, "readonly": READ_ONLY}).encode("utf-8")
            return self._send(
                200,
                payload,
                extra={"Set-Cookie": self._cookie_header("", 0)},
            )
        return None

    def _handle(self, method):
        try:
            path = urllib.parse.unquote(urllib.parse.urlsplit(self.path).path)
            if method == "GET" and path.startswith("/favicons/"):
                return self.serve_favicon(path[len("/favicons/"):])
            if method == "GET" and not path.startswith("/api/"):
                return self.serve_static(path)
            if method == "POST" and path in ("/api/auth/unlock", "/api/auth/lock"):
                return self._handle_auth(path, self._body())
            is_ro = self._is_readonly()
            for m, pattern, fn in ROUTES:
                if m != method:
                    continue
                match = re.match(pattern, path)
                if match:
                    # 只读模式：除点击计数与加入常用外，一切写接口（增删改/导入/排序等）全部拒绝
                    if is_ro and method != "GET" and fn not in (api_bookmark_click,
                                                                api_bookmark_pin):
                        return self._send(403, '{"error":"站点为只读模式，不能修改"}'.encode("utf-8"))
                    raw = self._body() if method in ("POST", "PUT") else b""
                    res = api_data(raw, is_ro=is_ro) if fn is api_data else fn(raw, *match.groups())
                    status, payload = res[0], res[1]
                    extra = dict(res[2]) if len(res) > 2 else {}
                    if isinstance(payload, (dict, list)):
                        data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
                        ctype = extra.pop("Content-Type", "application/json; charset=utf-8")
                    else:
                        data = payload if isinstance(payload, bytes) else str(payload).encode("utf-8")
                        ctype = extra.pop("Content-Type", "application/octet-stream")
                    return self._send(status, data, ctype, extra)
            self._send(404, b'{"error":"not found"}')
        except (BrokenPipeError, ConnectionResetError):
            pass
        except Exception:  # noqa: BLE001
            traceback.print_exc()
            try:
                self._send(500, b'{"error":"internal error"}')
            except Exception:  # noqa: BLE001
                pass

    def do_GET(self):
        self._handle("GET")

    def do_POST(self):
        self._handle("POST")

    def do_PUT(self):
        self._handle("PUT")

    def do_DELETE(self):
        self._handle("DELETE")

    def serve_favicon(self, b64host):
        try:
            host = base64.b64decode(b64host + "=" * (-len(b64host) % 4)).decode("utf-8").lower()
        except Exception:  # noqa: BLE001
            return self._send(404, b'{"error":"bad host"}')
        f = _favicon_path(host)
        if not f.is_file():
            return self._send(404, b'{"error":"no icon"}')
        data = f.read_bytes()
        self._send(200, data, sniff_mime(data), {"Cache-Control": "public, max-age=86400"})

    def serve_static(self, path):
        if path == "/":
            path = "/index.html"
        f = (STATIC_DIR / path.lstrip("/")).resolve()
        if not (f.is_relative_to(STATIC_DIR.resolve()) and f.is_file()):
            return self._send(404, b"<h1>404</h1>", "text/html; charset=utf-8")
        mime = STATIC_MIME.get(f.suffix.lower(), "application/octet-stream")
        self._send(200, f.read_bytes(), mime)


class Server(ThreadingHTTPServer):
    """Windows 上 SO_REUSEADDR 允许两个进程绑同一端口（端口探测失效，请求被随机瓜分），
    改为独占绑定：端口被占用时 bind 抛 OSError，由 main() 的端口递增逻辑接管。"""
    allow_reuse_address = os.name != "nt"

    def server_bind(self):
        if not self.allow_reuse_address and hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()

    def handle_error(self, request, client_address):
        _, exc, _ = sys.exc_info()
        if isinstance(exc, (ConnectionResetError, ConnectionAbortedError, BrokenPipeError)):
            return
        super().handle_error(request, client_address)


def main():
    init_db()
    for _ in range(4):
        threading.Thread(target=_favicon_worker, daemon=True).start()

    port, server = PORT, None
    for _ in range(20):
        try:
            server = Server((HOST, port), Handler)
            break
        except OSError:
            port += 1
    if server is None:
        print(f"启动失败：端口 {PORT}-{port} 都被占用")
        sys.exit(1)

    display_host = "127.0.0.1" if HOST == "0.0.0.0" else HOST
    url = f"http://{display_host}:{port}"
    print("=" * 46)
    print("  Navesa · 本地网址导航已启动")
    print(f"  请用浏览器访问:  {url}")
    print(f"  数据文件:  {DB_PATH}")
    if READ_ONLY and EDIT_KEY:
        print("  当前为【只读模式】（已启用编辑口令，可在页面设置中随时切换编辑）")
    elif READ_ONLY:
        print("  当前为【只读模式】：只能浏览/搜索/收藏，写接口已关闭")
    print("  关闭本窗口或按 Ctrl+C 即可停止")
    print("=" * 46)
    if not os.environ.get("NAVENSA_NO_BROWSER"):
        threading.Timer(0.6, lambda: webbrowser.open(url)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n已退出，下次运行 start.bat 或 `python app.py` 再见")


if __name__ == "__main__":
    main()
