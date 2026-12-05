# -*- coding: utf-8 -*-
"""书签 HTML 导入 + 常用（置顶）功能测试。

全程沙箱运行：把 app.py 复制到临时目录导入（数据库落在临时目录，不碰真实数据），
起真实 HTTP 服务验证。运行：python tests/browser_import_test.py
"""
import importlib.util
import json
import shutil
import tempfile
import threading
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
failures = []


def check(name, cond, detail=""):
    print(f"{'✓' if cond else '✗'} {name}" + (f"  {detail}" if detail and not cond else ""))
    if not cond:
        failures.append(name)


# 模拟浏览器导出的书签 HTML：多层文件夹、非法协议、文件内重复、顶层散链
SAMPLE_HTML = """<!DOCTYPE NETSCAPE-Bookmark-file-1>
<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">
<TITLE>Bookmarks</TITLE><H1>Bookmarks</H1>
<DL><p>
    <DT><H3 PERSONAL_TOOLBAR_FOLDER="true">书签栏</H3>
    <DL><p>
        <DT><A HREF="https://github.com/">GitHub</A>
        <DT><A HREF="javascript:void(0)">书签小工具</A>
        <DT><A HREF="https://github.com/">GitHub 重复</A>
        <DT><H3>工作</H3>
        <DL><p>
            <DT><A HREF="https://developer.mozilla.org/">MDN</A>
            <DT><H3>周报</H3>
            <DL><p>
                <DT><A HREF="https://www.yuque.com/">语雀</A>
            </DL><p>
        </DL><p>
    </DL><p>
    <DT><A HREF="https://www.zhihu.com/">知乎</A>
</DL><p>
""".encode("utf-8")


def call(method, url, payload=None, raw=None, ctype="application/json", cookie=None):
    data = raw if raw is not None else (json.dumps(payload).encode() if payload is not None else None)
    headers = {"Content-Type": ctype} if data else {}
    if cookie:
        headers["Cookie"] = cookie
    req = urllib.request.Request(url, data=data, method=method, headers=headers)
    try:
        with urllib.request.urlopen(req) as r:
            body = r.read()
            return r.status, json.loads(body) if body[:1] in (b"{", b"[") else body, r.headers
    except urllib.error.HTTPError as e:
        body = e.read()
        return e.code, json.loads(body) if body[:1] in (b"{", b"[") else body, e.headers


tmp = Path(tempfile.mkdtemp(prefix="navesa_test_"))
server = None
import os
old_ro_env = os.environ.get("NAVESA_READONLY")
try:
    # 沙箱环境：app.py 副本（ROOT→tmp，数据库不碰真实 data/）
    # 程序默认只读，这里显式设 0 得到完整功能（对应本机 start.bat 的行为）
    shutil.copy2(ROOT / "app.py", tmp / "app.py")
    os.environ["NAVESA_READONLY"] = "0"
    spec = importlib.util.spec_from_file_location("navesa_sandbox", str(tmp / "app.py"))
    app = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(app)
    os.environ.pop("NAVESA_READONLY")
    if old_ro_env is not None:
        os.environ["NAVESA_READONLY"] = old_ro_env
    app.init_db()
    server = ThreadingHTTPServer(("127.0.0.1", 0), app.Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{server.server_address[1]}"

    # 1. 首次导入：文件夹变分类、非法协议丢弃、文件内去重
    s, r, _ = call("POST", base + "/api/import", raw=SAMPLE_HTML, ctype="text/html")
    check("HTML 导入返回 200", s == 200, r)
    check("新增 4 个（javascript: 丢弃、github 文件内去重）", r.get("imported") == 4, r)
    check("文件内重复跳过 1 个", r.get("skipped") == 1, r)
    check("导入前自动备份", ".db" in r.get("backup", ""), r)

    s, r, _ = call("GET", base + "/api/data")
    urls = {b["url"] for b in r["bookmarks"]}
    check("入库网址与预期一致",
          urls == {"https://github.com/", "https://developer.mozilla.org/",
                   "https://www.yuque.com/", "https://www.zhihu.com/"}, urls)
    cats = {c["name"]: c for c in r["categories"]}
    check("文件夹变分类：书签栏/工作/周报 + 顶层散链进未分类",
          {"书签栏", "工作", "周报", "未分类"} <= set(cats), list(cats))
    check("文件夹层级：工作 归 书签栏 组、周报 归 工作 组",
          cats["工作"]["grp"] == "书签栏" and cats["周报"]["grp"] == "工作",
          {k: v["grp"] for k, v in cats.items()})

    # 2. 再次导入同一文件：幂等，全部跳过
    s, r, _ = call("POST", base + "/api/import", raw=SAMPLE_HTML, ctype="text/html")
    check("重复导入全部跳过", s == 200 and r.get("imported") == 0 and r.get("skipped") == 5, r)

    # 3. 非书签内容报错
    s, r, _ = call("POST", base + "/api/import", raw=b"plain text", ctype="text/plain")
    check("非书签文件报 400", s == 400 and "没解析到" in r.get("error", ""), r)
    s, r, _ = call("POST", base + "/api/import", raw=json.dumps({"roots": {}}).encode())
    check("JSON 书签文件不再支持（报 400）", s == 400, r)

    # 4. 添加网址时可直接勾选「加入常用」
    s, r, _ = call("POST", base + "/api/bookmarks",
                   {"url": "example.com", "name": "示例", "pinned": True})
    check("创建时勾选常用", s == 200 and r.get("id"), r)
    s, r, _ = call("GET", base + "/api/data")
    bm = next((b for b in r["bookmarks"] if b["name"] == "示例"), None)
    check("常用状态已保存", bm and bm["pinned"] is True, bm)
    check("NAVESA_READONLY=0 时非只读", r.get("readonly") is False, r.get("readonly"))

    # 5. 只读模式（不设环境变量，程序默认）：写接口拒绝、浏览/点击/导出正常
    old_ro = os.environ.get("NAVESA_READONLY")
    old_ek = os.environ.get("NAVESA_EDIT_KEY")
    os.environ.pop("NAVESA_READONLY", None)
    os.environ.pop("NAVESA_EDIT_KEY", None)
    ro_dir = tmp / "ro"
    ro_dir.mkdir()
    shutil.copy2(ROOT / "app.py", ro_dir / "app.py")
    spec2 = importlib.util.spec_from_file_location("navesa_ro", str(ro_dir / "app.py"))
    app_ro = importlib.util.module_from_spec(spec2)
    spec2.loader.exec_module(app_ro)
    app_ro.init_db()
    # 预置数据：模拟维护者绕过 HTTP 直接写库（AI / 本机改库同步），含一条软删除
    app_ro.execute("INSERT INTO bookmarks(category_id,name,url,sort) "
                   "VALUES(1,'只读测试','https://ro.example.com',0)")
    app_ro.execute("INSERT INTO bookmarks(category_id,name,url,deleted_at,sort) "
                   "VALUES(1,'已删除的','https://deleted.example.com',datetime('now','localtime'),0)")
    server_ro = ThreadingHTTPServer(("127.0.0.1", 0), app_ro.Handler)
    threading.Thread(target=server_ro.serve_forever, daemon=True).start()
    base_ro = f"http://127.0.0.1:{server_ro.server_address[1]}"
    try:
        s, r, _ = call("GET", base_ro + "/api/data")
        check("未设置环境变量时默认只读且能看到数据",
              r.get("readonly") is True and r.get("can_unlock") is False and len(r["bookmarks"]) == 1, r)
        check("只读模式不暴露回收站内容",
              r.get("trash") == [] and not any(b["url"] == "https://deleted.example.com" for b in r["bookmarks"]),
              (r.get("trash"), ))
        s, r, _ = call("POST", base_ro + "/api/auth/unlock", {"key": "anything"})
        check("未配置 NAVESA_EDIT_KEY 时禁止解锁（403）", s == 403, (s, r))
        s, r, _ = call("POST", base_ro + "/api/bookmarks", {"url": "example.com"})
        check("只读模式禁止新增", s == 403, (s, r))
        s, r, _ = call("POST", base_ro + "/api/import", raw=SAMPLE_HTML, ctype="text/html")
        check("只读模式禁止导入", s == 403, (s, r))
        s, r, _ = call("DELETE", base_ro + "/api/bookmarks/1")
        check("只读模式禁止删除", s == 403, (s, r))
        s, r, _ = call("POST", base_ro + "/api/bookmarks/1/click")
        check("只读模式点击计数仍可用", s == 200, (s, r))
        s, _, _ = call("GET", base_ro + "/api/export")
        check("只读模式导出仍可用", s == 200, s)
    finally:
        server_ro.shutdown()

    # 6. 默认只读 + NAVESA_EDIT_KEY 口令按需解锁/锁回
    ek_dir = tmp / "ek"
    ek_dir.mkdir()
    shutil.copy2(ROOT / "app.py", ek_dir / "app.py")
    os.environ["NAVESA_EDIT_KEY"] = "my-secret-key"
    spec3 = importlib.util.spec_from_file_location("navesa_ek", str(ek_dir / "app.py"))
    app_ek = importlib.util.module_from_spec(spec3)
    spec3.loader.exec_module(app_ek)
    app_ek.init_db()
    app_ek.execute("INSERT INTO bookmarks(category_id,name,url,deleted_at,sort) "
                   "VALUES(1,'回收站项','https://trash.example.com',datetime('now','localtime'),0)")
    server_ek = ThreadingHTTPServer(("127.0.0.1", 0), app_ek.Handler)
    threading.Thread(target=server_ek.serve_forever, daemon=True).start()
    base_ek = f"http://127.0.0.1:{server_ek.server_address[1]}"
    try:
        s, r, _ = call("GET", base_ek + "/api/data")
        check("配置 NAVESA_EDIT_KEY 后默认仍为只读且标记 can_unlock",
              r.get("readonly") is True and r.get("can_unlock") is True and r.get("unlocked") is False and r.get("trash") == [], r)
        s, r, _ = call("POST", base_ek + "/api/auth/unlock", {"key": "wrong"})
        check("错误口令返回 401", s == 401, (s, r))
        s, r, _ = call("POST", base_ek + "/api/bookmarks", {"url": "forged.example.com"},
                       cookie="navesa_edit=9999999999.deadbeef")
        check("伪造 Cookie 仍被 403 拒绝", s == 403, (s, r))

        s, r, hdrs = call("POST", base_ek + "/api/auth/unlock", {"key": "my-secret-key"})
        sc = hdrs.get("Set-Cookie", "")
        cookie_kv = sc.split(";", 1)[0] if sc else ""
        check("正确口令返回 200 并下发 HttpOnly Cookie",
              s == 200 and cookie_kv.startswith("navesa_edit=") and "HttpOnly" in sc, (s, sc))

        s, r, _ = call("GET", base_ek + "/api/data", cookie=cookie_kv)
        check("携带 Cookie 后切换为已解锁编辑态并可见回收站",
              r.get("readonly") is False and r.get("unlocked") is True and len(r.get("trash", [])) == 1, r)
        s, r, _ = call("POST", base_ek + "/api/bookmarks", {"url": "unlocked.example.com", "name": "解锁写入"},
                       cookie=cookie_kv)
        check("携带 Cookie 可正常新增网址", s == 200 and r.get("id"), (s, r))

        # 其他未携带 Cookie 的访客仍保持只读隔离
        s, r, _ = call("POST", base_ek + "/api/bookmarks", {"url": "anon.example.com"})
        check("无 Cookie 访客仍被只读隔离（403）", s == 403, (s, r))

        s, r, hdrs2 = call("POST", base_ek + "/api/auth/lock", cookie=cookie_kv)
        check("退出编辑模式清除 Cookie（Max-Age=0）",
              s == 200 and "Max-Age=0" in hdrs2.get("Set-Cookie", ""), (s, hdrs2.get("Set-Cookie")))

        # 连续输错口令触发 429 限流
        statuses = [call("POST", base_ek + "/api/auth/unlock", {"key": "bad"})[0] for _ in range(9)]
        check("连续 8 次错误后触发 429 限流", statuses[:8] == [401] * 8 and statuses[8] == 429, statuses)
    finally:
        server_ek.shutdown()
        if old_ro is not None:
            os.environ["NAVESA_READONLY"] = old_ro
        else:
            os.environ.pop("NAVESA_READONLY", None)
        if old_ek is not None:
            os.environ["NAVESA_EDIT_KEY"] = old_ek
        else:
            os.environ.pop("NAVESA_EDIT_KEY", None)
finally:
    if server:
        server.shutdown()
    shutil.rmtree(tmp, ignore_errors=True)

print()
print("全部通过 ✓" if not failures else f"失败 {len(failures)} 项: {failures}")
raise SystemExit(0 if not failures else 1)
