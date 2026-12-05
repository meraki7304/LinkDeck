# -*- coding: utf-8 -*-
"""Navesa API 冒烟测试（服务需已启动在 127.0.0.1:8765）"""
import json
import urllib.request

BASE = "http://127.0.0.1:8765"
failures = []


def call(method, path, payload=None, raw=None, ctype="application/json"):
    data = raw if raw is not None else (json.dumps(payload, ensure_ascii=False).encode("utf-8") if payload is not None else None)
    req = urllib.request.Request(BASE + path, data=data, method=method,
                                 headers={"Content-Type": ctype} if data else {})
    try:
        with urllib.request.urlopen(req) as r:
            body = r.read()
            return r.status, json.loads(body) if body[:1] in (b"{", b"[") else body
    except urllib.error.HTTPError as e:
        body = e.read()
        return e.code, json.loads(body) if body[:1] in (b"{", b"[") else body


def check(name, cond, detail=""):
    mark = "✓" if cond else "✗"
    print(f"{mark} {name}" + (f"  {detail}" if detail and not cond else ""))
    if not cond:
        failures.append(name)


# 1. host:port 网址 + 无效分类回退
s, r = call("POST", "/api/bookmarks", {"url": "localhost:3000/app", "name": "本地服务", "category_id": 999})
check("host:port 网址可添加", s == 200 and r.get("id"), r)
s, r = call("GET", "/api/data")
bm = next((b for b in r["bookmarks"] if b["name"] == "本地服务"), None)
check("无效分类回退到未分类", bm and bm["category_id"] == 1, bm)

# 2. 危险协议拒绝
s, r = call("POST", "/api/bookmarks", {"url": "javascript:alert(1)"})
check("javascript: 被拒绝", s == 400, r)

# 3. 中文编辑无失真
s, r = call("PUT", "/api/bookmarks/1", {"name": "GitHub 主站", "description": "全球最大代码托管社区"})
s, r = call("GET", "/api/data")
bm = next((b for b in r["bookmarks"] if b["id"] == 1), None)
check("中文编辑无失真", bm and bm["name"] == "GitHub 主站" and bm["description"] == "全球最大代码托管社区", bm)

# 4. 点击计数
call("POST", "/api/bookmarks/1/click")
call("POST", "/api/bookmarks/1/click")
s, r = call("GET", "/api/data")
bm = next(b for b in r["bookmarks"] if b["id"] == 1)
check("点击计数 = 2", bm["clicks"] == 2, bm)

# 5. 分类 CRUD
s, r = call("POST", "/api/categories", {"name": "学习资料"})
cid = r.get("id")
check("新建分类", s == 200 and cid, r)
s, r = call("POST", "/api/categories", {"name": "学习资料"})
check("重名分类被拒绝", s == 400, r)
s, r = call("PUT", f"/api/categories/{cid}", {"name": "学习"})
check("分类改名", s == 200, r)
s, r = call("DELETE", "/api/categories/1")
check("未分类不可删除", s == 400, r)

# 6. 移动书签到新分类
s, r = call("PUT", "/api/bookmarks/5", {"category_id": cid})
s, r = call("GET", "/api/data")
cats = {c["name"]: c["count"] for c in r["categories"]}
check("书签移动到新分类", cats.get("学习") == 1, cats)

# 7. 拖动排序
ids = [b["id"] for b in r["bookmarks"] if b["category_id"] == 2]
s, r = call("POST", "/api/reorder", {"category_id": 2, "ids": list(reversed(ids))})
s, r = call("GET", "/api/data")
new_order = [b["id"] for b in r["bookmarks"] if b["category_id"] == 2]
check("排序生效", new_order == list(reversed(ids)), (ids, new_order))

# 8. 删除分类后书签移入未分类
s, r = call("DELETE", f"/api/categories/{cid}")
s, r = call("GET", "/api/data")
bm = next((b for b in r["bookmarks"] if b["id"] == 5), None)
check("删分类后书签移入未分类", bm and bm["category_id"] == 1, bm)

# 9. 置顶
s, r = call("POST", "/api/bookmarks/1/pin", {"pinned": True})
s, r = call("GET", "/api/data")
bm = next(b for b in r["bookmarks"] if b["id"] == 1)
check("置顶生效", bm["pinned"] is True, bm)
s, r = call("PUT", "/api/bookmarks/1", {"pinned": False})
s, r = call("GET", "/api/data")
bm = next(b for b in r["bookmarks"] if b["id"] == 1)
check("PUT 取消置顶", bm["pinned"] is False, bm)

# 10. 链接检测
s, r = call("POST", "/api/bookmarks/5/check")
check("链接检测返回状态", s == 200 and r.get("status") in ("ok", "dead"), r)
s, r = call("GET", "/api/data")
bm = next(b for b in r["bookmarks"] if b["id"] == 5)
check("检测结果已保存", bm["link_status"] in ("ok", "dead") and bm["checked_at"], bm)

# 11. 刷新图标接口
s, r = call("POST", "/api/bookmarks/1/refresh-icon")
check("刷新图标接口", s == 200, r)

# 12. 软删除 → 回收站 → 恢复 → 彻底删除
s, r = call("DELETE", "/api/bookmarks/8")
check("删除(软)返回 ok", s == 200, r)
s, r = call("GET", "/api/data")
check("软删除后不在列表", not any(b["id"] == 8 for b in r["bookmarks"]))
check("软删除后出现在回收站", any(b["id"] == 8 for b in r["trash"]))
s, r = call("POST", "/api/bookmarks/8/restore")
s, r = call("GET", "/api/data")
check("恢复后回到列表", any(b["id"] == 8 for b in r["bookmarks"]) and not any(b["id"] == 8 for b in r["trash"]))
s, r = call("DELETE", "/api/bookmarks/8")
s, r = call("DELETE", "/api/bookmarks/8/purge")
s, r = call("GET", "/api/data")
check("彻底删除后消失", not any(b["id"] == 8 for b in r["trash"]))

# 13. 清空回收站
call("DELETE", "/api/bookmarks/2")
call("DELETE", "/api/bookmarks/3")
s, r = call("POST", "/api/trash/empty")
s, r = call("GET", "/api/data")
check("清空回收站", r["trash"] == [], r["trash"])

# 14. 重复导入应全部跳过，且返回备份文件名（先导一次补回前面删除测试清掉的，再导一次验证幂等）
raw = open("tests/sample_bookmarks.html", "rb").read()
call("POST", "/api/import", raw=raw, ctype="text/html")
s, r = call("POST", "/api/import", raw=raw, ctype="text/html")
check("重复导入全部跳过", s == 200 and r["imported"] == 0, r)
check("导入前自动备份", ".db" in r.get("backup", ""), r)

# 15. 导出
s, r = call("GET", "/api/export")
text = r.decode("utf-8") if isinstance(r, bytes) else r
check("导出为标准书签 HTML", "NETSCAPE-Bookmark-file-1" in text and "GitHub 主站" in text and "开发工具" in text)

# 16. 抓取标题
s, r = call("POST", "/api/fetch-title", {"url": "example.com"})
check("抓取标题接口", s == 200 and ("title" in r), r)

# 17. 静态页
s, _ = call("GET", "/")
check("首页可访问", s == 200)

print()
print("全部通过 ✓" if not failures else f"失败 {len(failures)} 项: {failures}")
