"""Every Python file has to be readable by the oldest Python that the README promises (3.10), and Debian 12, which most LinuxCNC mills run, has 3.11.
Python 3.12 takes more inside an f-string: its own kind of quote once more, a backslash, a new line. On an older one the whole console then
doesn't start, and nobody sees it on a new computer. With an older Python this test simply reads the files."""
import io
import sys
import token
import tokenize
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
START, END = getattr(token, "FSTRING_START", None), getattr(token, "FSTRING_END", None)


def too_new(text: str) -> list[str]:
    if START is None:
        try:
            compile(text, "file", "exec")
        except SyntaxError as e:
            return [f"line {e.lineno}: {e.msg}"]
        return []
    said, inside = [], []           # inside: for each f-string that is open, its quote and how many braces are open in it
    for t in tokenize.generate_tokens(io.StringIO(text).readline):
        within = [q for q, deep in inside if deep]
        if within and (t.type == token.STRING or t.type == START):
            quote = t.string.lstrip("rRbBfFuU")
            if any(q in quote for q in within):
                said.append(f"line {t.start[0]}: the quote of the f-string, again inside it")
            if "\\" in t.string:
                said.append(f"line {t.start[0]}: a backslash inside the braces of an f-string")
        if t.type == START:
            inside.append([t.string.lstrip("rRfF"), 0])
        elif t.type == END:
            inside.pop()
        elif inside and t.type == token.OP and t.string in "{}":
            inside[-1][1] += 1 if t.string == "{" else -1
        elif within and t.type == token.NL and len(within[-1]) == 1:
            said.append(f"line {t.start[0]}: a new line inside the braces of an f-string")
    return said


class OldPython(unittest.TestCase):
    def test_every_file(self):
        bad = {}
        for p in sorted(REPO.rglob("*.py")):
            if "add-ons" not in p.parts and (said := too_new(p.read_text(encoding="utf-8"))):
                bad[str(p.relative_to(REPO))] = said
        self.assertEqual(bad, {})

    @unittest.skipIf(sys.version_info < (3, 12), "needs a Python that takes them")
    def test_it_finds_what_an_older_one_refuses(self):
        for text in ('f"{a / "b"}"', "f\"{re.sub(r'\\w', '', a)}\"", 'f"{f"{a}"}"'):
            compile(text, "file", "eval")
            self.assertTrue(too_new(text + "\n"), text)
        for text in ("f\"{a / 'b'} \\n\"", 'f"""{a["b"]}"""', "f\"{f'{a}'}\"", 'f"{a:>{w}}" + "b"'):
            self.assertEqual(too_new(text + "\n"), [], text)


if __name__ == "__main__":
    unittest.main()
