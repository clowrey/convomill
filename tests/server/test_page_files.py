"""The page's own files as they are sent (page_files.py): packed, by version, and only once (python3 -m unittest)."""
import gzip
import http.client
import os
import re
import shutil
import tempfile
import threading
import unittest
from pathlib import Path
from unittest import mock

import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
import connections
import login
import page_files
import server


class Files(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="dp-page-"))
        self.addCleanup(shutil.rmtree, self.dir, True)
        (self.dir / "a.html").write_text('<head>\n<link rel="stylesheet" href="a.css">\n</head><script type="module" src="a.js"></script>')
        (self.dir / "a.css").write_text("b{}")
        (self.dir / "a.js").write_text("import { b } from './b.js';\nimport { c } from './more/c.js';\nconst w = new URL('./w.js', import.meta.url);\n")
        (self.dir / "b.js").write_text("import {\n  c,\n} from './more/c.js';\nexport const b = 1;\n")
        (self.dir / "more").mkdir()
        (self.dir / "more/c.js").write_text("export const c = 1;\n")
        (self.dir / "w.js").write_text("import './more/c.js';\n")
        (self.dir / "tests").mkdir()
        (self.dir / "tests/x.js").write_text("nobody gets this")
        self.files = page_files.PageFiles({"": self.dir})

    def text(self, path):
        got = self.files.of_version(path)
        return got and got.bytes(False)[0].decode()

    def test_every_address_in_a_page_has_the_version_in_it(self):
        v = self.files.now().id
        page = self.files.page("a.html", self.dir / "a.html").bytes(False)[0].decode()
        self.assertIn(f'href="/v/{v}/a.css"', page)
        self.assertIn(f'src="/v/{v}/a.js"', page)
        self.assertEqual(re.findall(r'modulepreload" href="/v/\w+/([^"]+)"', page), ["a.js", "b.js", "more/c.js"])      # (the worker is not needed at the start)
        self.assertEqual(self.text(f"/v/{v}/a.js"), (self.dir / "a.js").read_text())       # (what it names lies beside it: the same version anyway)
        self.assertIsNone(self.text(f"/v/{v}/tests/x.js"))
        bare = self.files.bare("a.html", self.dir / "a.html").bytes(False)[0].decode()          # the login's page: before anybody may have the rest
        self.assertIn('href="/a.css"', bare)
        self.assertIn('src="/a.js"', bare)
        self.assertEqual(self.files.plain(self.dir / "a.js").bytes(False)[0], (self.dir / "a.js").read_bytes())    # the plain address: as it is on disk

    def test_a_new_version_is_taken_at_once_and_an_open_page_keeps_its_own(self):
        old, new = self.files.now().id, "export const c = 2;\n"
        self.assertIsNotNone(self.text(f"/v/{old}/a.js"))       # (more/c.js was never asked for)
        (self.dir / "more/c.js").write_text(new)
        os.utime(self.dir / "more/c.js", (1, 1))
        page = self.files.page("a.html", self.dir / "a.html").bytes(False)[0].decode()
        now = self.files.now().id
        self.assertNotEqual(old, now)
        self.assertNotIn(old, page)
        self.assertEqual(self.text(f"/v/{now}/more/c.js"), new)
        self.assertEqual(self.text(f"/v/{old}/more/c.js"), "export const c = 1;\n")
        self.assertIsNone(self.files.of_version(f"/v/{'0' * 16}/more/c.js"))
        self.assertIsNone(self.files.of_version(f"/v/{now}/../a.js"))
        # another service with the same files gives them the same name
        self.assertEqual(page_files.PageFiles({"": self.dir}).now().id, now)
        for n in range(page_files.KEEPS):                       # and only the last few stay in memory
            (self.dir / "more/c.js").write_text(f"export const c = {n + 10};\n")
            self.files.now()
        self.assertIsNone(self.files.of_version(f"/v/{old}/more/c.js"))

    def test_who_unpacks(self):
        for said, yes in (("gzip, deflate, br", True), ("br;q=1.0, gzip;q=0.8", True), ("gzip;q=0", False), ("gzip; q=0.0", False), ("identity", False), (None, False)):
            self.assertEqual(page_files.accepts_gzip({"Accept-Encoding": said} if said else {}), yes, said)
        self.assertTrue(page_files.knows({"If-None-Match": 'W/"x", "abc"'}, '"abc"'))
        self.assertFalse(page_files.knows({}, '"abc"'))


class Served(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        with mock.patch.object(server, "TOOLS_OUT_FILE", Path(cls.tmp.name) / "out.json"):
            cls.app = server.WebConsole(server.make_backend(demo=True, program_dir=cls.tmp.name))
        cls.web = connections.Server(("127.0.0.1", 0), server.make_handler(cls.app, login.Login(cls.app.backend, Path(cls.tmp.name) / "login.json")))
        threading.Thread(target=cls.web.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.web.shutdown()
        cls.web.server_close()
        cls.app.stop()
        cls.tmp.cleanup()

    def ask(self, path, **headers):
        c = http.client.HTTPConnection("127.0.0.1", self.web.server_address[1], timeout=20)
        try:
            c.request("GET", path, headers={k.replace("_", "-"): v for k, v in headers.items()})
            r = c.getresponse()
            return r.status, dict(r.getheaders()), r.read()
        finally:
            c.close()

    def test_the_whole_page_a_second_time_is_one_question(self):
        code, head, body = self.ask("/", Accept_Encoding="gzip")
        self.assertEqual((code, head["Cache-Control"], head["Content-Encoding"]), (200, "no-cache", "gzip"))
        self.assertIn("Content-Security-Policy", head)
        page = gzip.decompress(body).decode()
        wants = re.findall(r'(?:src|href)="(/v/[^"]+)"', page)
        self.assertGreater(len(wants), 100)
        for path in wants:
            code, h, _ = self.ask(path, Accept_Encoding="gzip")
            self.assertEqual((code, h["Cache-Control"]), (200, page_files.FOR_GOOD), path)
        code, h, body = self.ask("/", If_None_Match=head["ETag"])
        self.assertEqual((code, body), (304, b""))
        self.assertIn("Content-Security-Policy", h)

    def test_all_that_a_module_names_is_there_and_of_the_same_version(self):
        """Every import, worker and later part, for all pages."""
        v = self.web.RequestHandlerClass.page.now()
        for name in sorted(v.names):
            if name.endswith((".js", ".mjs")):
                text = v.get(name).bytes(False)[0].decode()
                # (/x.js would have no version, and be a second copy of that module: they name each other by where they lie)
                self.assertEqual(re.findall(r"""(?:from|import|import\(|Worker\(|later\()\s*['"](/[\w./-]+)['"]""", re.sub(r"^\s*//.*$", "", text, flags=re.M)), [], name)
                named = re.findall(r"""new URL\(\s*['"](\.[\w./-]+\.\w+)['"],\s*import\.meta\.url""", text) + re.findall(r"""\bimport\(\s*['"](\.[\w./-]+)['"]""", text)
                for at in page_files.imports_of(name, text) + [page_files.beside(name, q) for q in named]:
                    self.assertIsNotNone(folders.served(at), f"{name}: {at}")
                    if not at.endswith(page_files.PICTURES):
                        self.assertIn(at, v.names, name)

    def test_what_lies_beside_the_page_is_in_it(self):
        names = self.web.RequestHandlerClass.page.now().names
        there = [n for n in names if n.startswith(folders.ADD_ONS) and n.endswith("/add_on.js")]
        book, page = (self.ask(p)[2].decode() for p in ("/handbook.html", "/"))
        self.assertEqual(len(re.findall(r'<meta name="add-on" content="/v/', page)), len(there))
        self.assertEqual(self.ask("/current.html")[2].decode().count('name="add-on"'), 0)
        for n in names:
            if n.startswith(folders.ADD_ONS) and n.endswith("/handbook_page.html"):
                title = re.search(r'<a href="#(\w+)">', self.web.RequestHandlerClass.page.now().text(n))[1]
                self.assertEqual((book.count(f'href="#{title}"'), book.count(f'<article id="{title}">')), (1, 1))
        self.assertEqual(book.count("<article"), book.count("</article>"))

    def test_the_plain_addresses_go_on(self):
        for file in ("page.js", "examples.json", "mill.py", "photo_example.jpg"):
            path = "/" + folders.address_of(file)
            code, h, body = self.ask(path)
            self.assertEqual((code, h["Cache-Control"], body), (200, "no-cache", folders.page_file(file).read_bytes()), path)
            self.assertEqual(self.ask(path, If_None_Match=h["ETag"])[0], 304)
        self.assertEqual(self.ask("/v/0123456789abcdef/next.js")[0], 404)
        self.assertEqual(self.ask("/api/program")[1]["Cache-Control"], "no-store")
        self.assertNotIn("Content-Encoding", self.ask("/api/program", Accept_Encoding="gzip")[1])        # on this computer packing would only take time

    def test_the_login_goes_for_a_version_as_well(self):
        v = self.web.RequestHandlerClass.page.now().id
        self.assertEqual(login.need("GET", f"/v/{v}/{folders.address_of('page.js')}"), login.LOOK)
        self.assertEqual(login.need("GET", f"/v/{v}/{folders.address_of('viewer.js')}"), login.LOOK)
        self.assertEqual(login.need("GET", f"/v/{v}/../server.py"), login.RUN)
        self.assertEqual(login.need("GET", f"/v/{v}/api/program"), login.RUN)


if __name__ == "__main__":
    unittest.main()
