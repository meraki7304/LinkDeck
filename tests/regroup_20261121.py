# -*- coding: utf-8 -*-
"""navesa 全库重组迁移 · 2026-11-21

- 35 个分类:新增 9 个(AI 编程/提示词工程/AI 办公演示/AI 图像生成/AI 心得与文章/
  网页与作品灵感/设计工具与系统/订阅与比价/投资与量化),改名 6 个,改组 1 个,
  删除 5 个空/杂分类(未分类、GitHub 项目、it、web、书签栏)
- 251 条书签全部重新归类,组内按语义排序重写 sort
- 删除 3 条重复书签(251 Tabler 旧域名长标题版、252 labuladong 旧站、253 VueHook 旧文档)
- 补全所有空 description
- 运行前自动备份(沿用 app.py backup_db 约定,保留最近 5 份)
"""
import sqlite3
import time
from contextlib import closing
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent / "data"
DB = DATA / "navesa.db"
BDIR = DATA / "backups"

# ---- 新分类体系: (grp, 类名, 原分类id 或 None=新建, [书签 id 按组内顺序]) ----
PLAN = [
    ("AI", "AI 对话", 3, [19, 20, 21, 22, 23, 24]),
    ("AI", "Agent 与 Skills", 4, [25, 26, 27, 32, 33, 34, 35, 36, 37, 28, 29, 38, 39, 40, 41, 42, 43, 44, 46, 265]),
    ("AI", "AI 编程", None, [50, 49, 51, 258, 52]),
    ("AI", "模型与平台", 5, [54, 55, 56, 57, 61]),
    ("AI", "AI 工具", 6, [62, 66, 259, 262, 175]),
    ("AI", "提示词工程", None, [63, 64, 65, 45]),
    ("AI", "AI 办公演示", None, [67, 68, 69]),
    ("AI", "AI 图像生成", None, [70, 71]),
    ("前端", "Vue 生态", 7, [74, 75, 76, 77, 78, 82, 83, 81, 84, 85, 86, 87, 88, 96, 97, 99]),
    ("前端", "UI 与 CSS", 8, [106, 108, 107, 109, 98]),
    ("前端", "可视化", 23, [102, 103, 104, 105]),
    ("前端", "移动与跨端", 24, [79, 80, 89, 90, 91, 92, 93, 94, 95]),
    ("前端", "桌面端 Electron", 14, [167, 168, 169, 170, 171]),
    ("前端", "演示与创作", 25, [100, 101]),
    ("后端", "微服务与中间件", 10, [122, 124, 125, 126, 127, 123, 128, 129, 130]),
    ("后端", "架构与运维", 12, [145, 146, 147, 138, 148, 149]),
    ("学习", "AI 教程与课程", 22, [58, 30, 59, 60, 263, 31, 72, 73]),
    ("学习", "AI 心得与文章", None, [264, 47, 48, 53]),
    ("学习", "Java", 9, [110, 111, 112, 113, 114, 115, 116, 117, 118, 119, 120, 121]),
    ("学习", "编程基础与社区", 11, [135, 136, 137, 143, 144]),
    ("学习", "算法", 26, [131, 132, 133, 134]),
    ("学习", "编程语言", 27, [139, 140, 141, 142]),
    ("学习", "掘金收藏", 16, [176, 177, 178, 179, 180, 181, 182, 183, 184, 185]),
    ("工具", "开发工具", 13, [150, 151, 152, 153, 154, 155, 156, 157, 158, 164, 173]),
    ("工具", "文档与导航", 28, [159, 160, 161, 162, 163, 165, 166, 250, 172]),
    ("素材", "设计导航与社区", 17, [186, 187, 188, 189, 190, 191, 192, 199, 194]),
    ("素材", "网页与作品灵感", None, [193, 266, 267, 197, 198]),
    ("素材", "设计工具与系统", None, [195, 196, 268]),
    ("素材", "图标", 18, [200, 201, 202, 203, 204, 205, 206, 207, 208, 209, 210, 211, 212, 213, 214, 215, 216]),
    ("素材", "图片", 19, [217, 218, 219, 220, 221, 222, 223, 224, 225, 226, 227, 228, 249]),
    ("素材", "配色渐变", 20, [229, 230, 231, 232, 233, 234, 235, 236, 237, 238, 239]),
    ("素材", "字体与素材", 21, [240, 241, 242, 243, 244, 245, 246, 247, 248]),
    ("工作", "MindMotive 平台", 31, [254, 255, 256, 257]),
    ("数字生活", "订阅与比价", None, [260, 261, 269]),
    ("数字生活", "投资与量化", None, [174]),
]

DROP_CATS = [1, 15, 29, 30, 32]          # 未分类 / GitHub 项目 / it / web / 书签栏
DROP_BOOKMARKS = [251, 252, 253]         # 重复:Tabler 旧域名版 / labuladong 旧站 / VueHook 旧文档

# 补全空 description(以及个别改名)
DESC = {
    258: "AI 编程代理配置参考大全(Codex / Claude Code 等 agents-misc)",
    259: "用一句 Plain English 生成技术架构图",
    260: "发现全球 App Store 最低价,比价各区定价",
    261: "数字订阅跨区比价与访问指南,比较 App 全球定价",
    262: "提一个难题,拿到一页 HTML 图解",
    254: "Mind Motive 数字化管理平台 · 测试环境",
    255: "Mind Motive 数字化运营平台 · 测试环境",
    256: "Mind Motive 数字化管理平台 · 生产环境",
    257: "Mind Motive 数字化运营平台 · 生产环境",
}
RENAME = {250: "陈序员开源项目导航"}

# ---- 校验映射完整性 ----
all_ids = [i for _, _, _, ids in PLAN for i in ids]
assert len(all_ids) == len(set(all_ids)), "PLAN 中有重复 id"
assert len(all_ids) + len(DROP_BOOKMARKS) == 251, f"覆盖 {len(all_ids)} + 删 {len(DROP_BOOKMARKS)} != 251"

with closing(sqlite3.connect(DB)) as conn:
    db_ids = {r[0] for r in conn.execute("SELECT id FROM bookmarks")}
    missing = (set(all_ids) | set(DROP_BOOKMARKS) | set(DESC) | set(RENAME)) - db_ids
    assert not missing, f"数据库缺少 id: {sorted(missing)}"

    # 备份
    dest = BDIR / f"navesa_before-regroup_{time.strftime('%Y%m%d_%H%M%S')}.db"
    with closing(sqlite3.connect(str(dest))) as bk:
        conn.backup(bk)
    print("备份:", dest.name)

    conn.execute("BEGIN")
    # 1. 分类:改名 / 改组 / 新建,并按 PLAN 顺序写全局 sort
    for sort, (grp, name, old_id, _ids) in enumerate(PLAN):
        if old_id:
            conn.execute("UPDATE categories SET name=?, grp=?, sort=? WHERE id=?", (name, grp, sort, old_id))
        else:
            conn.execute("INSERT INTO categories(name, grp, sort) VALUES(?,?,?)", (name, grp, sort))
    # 2. 书签:逐类更新 category_id + 组内 sort
    for grp, name, old_id, ids in PLAN:
        cid = old_id or conn.execute(
            "SELECT id FROM categories WHERE name=? AND grp=?", (name, grp)).fetchone()[0]
        for pos, bid in enumerate(ids):
            conn.execute("UPDATE bookmarks SET category_id=?, sort=? WHERE id=?", (cid, pos, bid))
    # 3. 删重复书签、删空分类
    conn.executemany("DELETE FROM bookmarks WHERE id=?", [(i,) for i in DROP_BOOKMARKS])
    conn.executemany("DELETE FROM categories WHERE id=?", [(i,) for i in DROP_CATS])
    # 4. 补描述 / 改名
    for bid, d in DESC.items():
        conn.execute("UPDATE bookmarks SET description=? WHERE id=? AND (description IS NULL OR description='')", (d, bid))
    for bid, n in RENAME.items():
        conn.execute("UPDATE bookmarks SET name=? WHERE id=?", (n, bid))
    conn.commit()

    # ---- 验证 ----
    total, = conn.execute("SELECT COUNT(*) FROM bookmarks WHERE deleted_at IS NULL").fetchone()
    cats = conn.execute("""SELECT c.sort, c.grp, c.name, COUNT(b.id)
                           FROM categories c LEFT JOIN bookmarks b ON b.category_id=c.id AND b.deleted_at IS NULL
                           GROUP BY c.id ORDER BY c.sort""").fetchall()
    orphan, = conn.execute(
        "SELECT COUNT(*) FROM bookmarks b LEFT JOIN categories c ON c.id=b.category_id WHERE c.id IS NULL").fetchone()
    empty_desc, = conn.execute(
        "SELECT COUNT(*) FROM bookmarks WHERE deleted_at IS NULL AND (description IS NULL OR description='')").fetchone()
    print(f"\n有效书签: {total} (期望 248) | 孤儿书签: {orphan} | 空描述: {empty_desc}\n")
    for sort, grp, name, cnt in cats:
        print(f"{sort:>3}  {grp:<4} {name:<14} {cnt}")
