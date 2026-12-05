# -*- coding: utf-8 -*-
"""Compare Edge/Chrome bookmarks against navesa.db.

Usage: python -I navesa_check.py <navesa.db> <bookmarks.json> [<bookmarks.json> ...]
Each bookmarks.json arg is labeled as browser:Default by default; use "label=path" to override.
"""
import json
import sqlite3
import sys
import urllib.parse


def load_db_urls(db_path):
    conn = sqlite3.connect(db_path)
    rows = conn.execute("SELECT url, name, deleted_at FROM bookmarks").fetchall()
    conn.close()
    live = {}
    deleted = {}
    for url, name, deleted_at in rows:
        # DB stores url possibly unique; keep first occurrence
        (deleted if deleted_at else live).setdefault(url, name)
    return live, deleted


def walk(node, folder, out):
    if node.get("type") == "url":
        url = node.get("url", "")
        if url:
            out.append((node.get("name", ""), url, folder))
    elif node.get("type") == "folder":
        children = node.get("children", [])
        base = node.get("name", "")
        # skip synthetic roots' own name level, keep readable path
        sub = folder if base in ("bookmark_bar", "other", "synced") else (
            folder + "/" + base if folder else base)
        for ch in children:
            walk(ch, sub, out)


def load_browser(path, label):
    with open(path, "r", encoding="utf-8") as f:
        data = json.load(f)
    out = []
    roots = data.get("roots", {})
    for key, root in roots.items():
        if isinstance(root, dict) and root.get("type") == "folder":
            walk(root, "", out)
    return out


def norm(url):
    p = urllib.parse.urlsplit(url.strip())
    scheme = p.scheme.lower()
    host = p.netloc.lower()
    path = p.path or "/"
    if path != "/" and path.endswith("/"):
        path = path.rstrip("/")
    return (scheme, host, path, p.query)


def main():
    db_path = sys.argv[1]
    live, deleted = load_db_urls(db_path)
    live_norm = {}
    for u in live:
        live_norm.setdefault(norm(u), u)
    del_norm = set()
    for u in deleted:
        del_norm.add(norm(u))

    seen_norm = {}  # norm -> first browser url seen (for dup detection across browsers)
    report = {}
    for arg in sys.argv[2:]:
        if "=" in arg and not arg.startswith(("C:", "D:")):
            label, path = arg.split("=", 1)
        else:
            label, path = arg, arg
            if "Edge" in path:
                label = "Edge"
            elif "Chrome" in path:
                label = "Chrome"
        items = load_browser(path, label)
        report[label] = items

    total_missing = 0
    for label, items in report.items():
        print("=" * 70)
        print(f"[{label}] 共 {len(items)} 条收藏")
        missing = []
        for name, url, folder in items:
            n = norm(url)
            if n in live_norm:
                continue
            status = "已删除状态存在" if n in del_norm else "缺失"
            missing.append((name, url, folder, status))
        print(f"  数据库未收录: {len(missing)} 条")
        for name, url, folder, status in missing:
            total_missing += 1
            print(f"  - [{status}] {name!r} | {url} | 文件夹: {folder or '(根)'}")
        # duplicates inside browser
        # (informational only)

    print("=" * 70)
    print(f"数据库现有有效书签: {len(live)} 条, 已删除(软删)书签: {len(deleted)} 条")
    print(f"浏览器侧缺失合计: {total_missing} 条(含跨浏览器重复)")


if __name__ == "__main__":
    main()
