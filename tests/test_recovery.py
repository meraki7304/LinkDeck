"""Recovery regressions using disposable data and no network."""
import json
import sqlite3
import sys
import tempfile
import unittest
from contextlib import closing
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import app


def body(**kwargs):
    return json.dumps(kwargs, ensure_ascii=False).encode()


def bookmarks(*items):
    links = "".join(f'<DT><A HREF="{url}">{title}</A>' for title, url in items)
    return f"<DL><DT><H3>Imported</H3><DL>{links}</DL></DL>".encode()


class RecoveryTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.data = Path(tmp.name) / "data"
        self.db = self.data / "navesa.db"
        p = patch.multiple(app, DATA_DIR=self.data, DB_PATH=self.db, FAVICON_DIR=self.data / "favicons")
        p.start()
        self.addCleanup(p.stop)
        q = patch.object(app, "queue_favicon")
        self.icons = q.start()
        self.addCleanup(q.stop)

    def values(self, sql, args=()):
        return [tuple(row) for row in app.query(sql, args)]

    def test_repair_snapshot_and_stable_default(self):
        self.data.mkdir()
        with closing(sqlite3.connect(self.db)) as conn, conn:
            conn.executescript(app.SCHEMA.split("CREATE TABLE IF NOT EXISTS app_settings")[0])
            conn.execute("INSERT INTO categories(name,grp) VALUES('未分类','同名分组')")
            conn.execute("INSERT INTO bookmarks(category_id,name,url,pinned,clicks) "
                         "VALUES(99,'Orphan','https://example.org/orphan',1,7)")
        app.init_db()
        cid = app.uncategorized_id()
        self.assertNotEqual(cid, 1)
        self.assertEqual(self.values("SELECT category_id,pinned,clicks FROM bookmarks"), [(cid, 1, 7)])
        snapshots = list((self.data / "backups").glob("*before-category-repair*.db"))
        self.assertEqual(len(snapshots), 1)
        with closing(sqlite3.connect(snapshots[0])) as snapshot:
            self.assertEqual(snapshot.execute("PRAGMA quick_check").fetchone(), ("ok",))
            self.assertEqual(snapshot.execute("SELECT category_id FROM bookmarks").fetchone(), (99,))
        self.assertEqual(app.api_category_update(body(name="Renamed"), cid)[0], 400)
        self.assertEqual(app.api_category_delete(b"", cid)[0], 400)
        self.assertEqual(app.api_category_delete(b"", 1)[0], 200)
        app.init_db()
        self.assertEqual(app.uncategorized_id(), cid)
        self.assertEqual(list((self.data / "backups").glob("*.db")), snapshots)
        self.assertIn(b'https://example.org/orphan', app.api_export(b"")[1])

    def test_category_delete_rolls_back_the_move_if_the_delete_fails(self):
        app.init_db()
        cid = app.api_category_create(body(name="Existing"))[1]["id"]
        app.api_bookmark_create(body(name="Live",url="https://example.org/live",category_id=cid))
        app.execute("CREATE TRIGGER stop_delete BEFORE DELETE ON categories "
                    "BEGIN SELECT RAISE(ABORT,'fixture'); END")
        with self.assertRaises(sqlite3.IntegrityError):
            app.api_category_delete(b"", cid)
        self.assertEqual(self.values("SELECT category_id FROM bookmarks"), [(cid,)])
        app.execute("DROP TRIGGER stop_delete")
        self.assertEqual(app.api_category_delete(b"", cid)[0], 200)
        self.assertEqual(self.values("SELECT category_id FROM bookmarks"), [(app.uncategorized_id(),)])

    def test_import_atomic_counts_and_unique_backups(self):
        app.init_db()
        app.api_bookmark_create(body(name="Live",url="https://example.org/live"))
        app.api_bookmark_create(body(name="Trash",url="https://example.org/trash"))
        app.api_bookmark_delete(b"", 2)
        self.icons.reset_mock()
        app.execute("CREATE TRIGGER stop_insert BEFORE INSERT ON bookmarks WHEN new.name='Fail' "
                    "BEGIN SELECT RAISE(ABORT,'fixture'); END")
        with self.assertRaises(sqlite3.IntegrityError):
            app.api_import(bookmarks(("First","https://example.org/first"),("Fail","https://example.org/fail")))
        self.assertEqual(self.values("SELECT count(*) FROM bookmarks"), [(2,)])
        self.assertEqual(self.values("SELECT count(*) FROM categories"), [(1,)])
        self.icons.assert_not_called()
        payload = bookmarks(("Live","https://example.org/live"),("Trash","https://example.org/trash"),
                            ("Unsupported","ftp://example.org/file"),("New","https://example.org/new"))
        with patch.object(app.time, "strftime", return_value="20261206_010101"), patch.object(app.time, "time_ns", return_value=123):
            _, first = app.api_import(payload)
            _, second = app.api_import(payload)
        keys = ("imported","skipped","trashed","invalid")
        self.assertEqual(tuple(first[k] for k in keys), (1,1,1,1))
        self.assertEqual(tuple(second[k] for k in keys), (0,2,1,1))
        self.assertNotEqual(first["backup"], second["backup"])
        for report, expected in ((first,2),(second,3)):
            with closing(sqlite3.connect(self.data / "backups" / report["backup"])) as snapshot:
                self.assertEqual(snapshot.execute("SELECT count(*) FROM bookmarks").fetchone(), (expected,))


if __name__ == "__main__":
    unittest.main()
