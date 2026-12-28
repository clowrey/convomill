"""What the project hands out says its licence: the offline page carries it, and the README's links lead somewhere."""
import re
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
REPO = folders.REPO


class Licence(unittest.TestCase):
    def test_the_offline_page_has_the_licence_beside_it(self):
        with tempfile.TemporaryDirectory() as tmp:
            r = subprocess.run([sys.executable, str(folders.REPO / "online-copy/build.py"), tmp], capture_output=True, text=True, timeout=300)
            self.assertEqual(r.returncode, 0, r.stderr)
            out = Path(tmp)
            self.assertEqual((out / "LICENSE.txt").read_text(), (folders.REPO / "LICENSE").read_text())
            self.assertTrue((out / "THIRD_PARTY.txt").is_file())
            self.assertIn('href="LICENSE.txt"', (out / "index.html").read_text(encoding="utf-8"))

    def test_the_links_of_the_documents_lead_somewhere(self):
        for name in ("README.md", "CHANGELOG.md", "CONTRIBUTING.md", "docs/running.md", "docs/beside-your-linuxcnc.md", "docs/security.md", "THIRD_PARTY.md", "docs/console.md", "docs/translator.md"):
            doc = REPO / name
            text = doc.read_text(encoding="utf-8")
            for link in re.findall(r"\]\(([^)\s]+)\)", text) + re.findall(r'src="([^"]+)"', text):
                if link.startswith("http"):
                    continue
                path, _, mark = link.partition("#")
                target = (doc.parent / path) if path else doc
                self.assertTrue(target.exists(), f"{name}: {link}")
                if mark:
                    heads = re.findall(r"^#+ (.*)$", target.read_text(encoding="utf-8"), re.M)
                    self.assertIn(mark, {re.sub(r"\s", "-", re.sub(r"[^\w\s-]", "", h.lower())) for h in heads}, f"{name}: {link}")


if __name__ == "__main__":
    unittest.main()
