"""The forms for a report on GitHub (.github/ISSUE_TEMPLATE): GitHub says nothing about a wrong one, it only leaves it out. So its rules are held against them here, as its pages
"Syntax for GitHub's form schema" and "Common validation errors when creating issue forms" had them in December 2026. Needs python3-yaml, and is left out without it."""
import re
import unittest
from pathlib import Path

try:
    import yaml
except ImportError:
    yaml = None

REPO = Path(__file__).resolve().parents[1]
FORMS = REPO / ".github/ISSUE_TEMPLATE"
TOP = {"name": True, "description": True, "body": True, "title": False, "labels": False, "assignees": False, "projects": False, "type": False}
TEXT = {"label": True, "description": False, "placeholder": False, "value": False}
FIELDS = {"markdown": {"value": True}, "input": TEXT, "textarea": {**TEXT, "render": False}, "dropdown": {"label": True, "description": False, "multiple": False, "options": True, "default": False},
          "checkboxes": {"label": True, "description": False, "options": True}, "upload": {"label": True, "description": False}}
CHECKS = {"input": {"required", "min_length"}, "textarea": {"required", "min_length"}, "dropdown": {"required"}, "checkboxes": {"required"}, "upload": {"required", "accept"}, "markdown": set()}


def wrong(form) -> list[str]:
    """what GitHub would not take in it"""
    out = [f"{k} is missing" for k, need in TOP.items() if need and not form.get(k)] + [f"{k} is no key" for k in form if k not in TOP]
    out += [f"{k} is no text" for k in ("name", "description") if not isinstance(form.get(k), str) or not form[k].strip()]
    ids, labels = [], []
    for i, f in enumerate(form.get("body") or []):
        at, kind, said = f"body[{i}]", f.get("type"), f.get("attributes") or {}
        if kind not in FIELDS:
            out.append(f"{at}: {kind} is no type")
            continue
        out += [f"{at}: {k} is no key" for k in f if k not in ("type", "id", "attributes", "validations")]
        out += [f"{at}: {k} is missing" for k, need in FIELDS[kind].items() if need and not said.get(k)] + [f"{at}: {k} is no attribute" for k in said if k not in FIELDS[kind]]
        out += [f"{at}: {k} is no text" for k in ("label", "description", "placeholder", "value", "render") if k in said and (not isinstance(said[k], str) or not said[k].strip())]
        checks = f.get("validations") or {}
        out += [f"{at}: {k} is no check" for k in checks if k not in CHECKS[kind]] + ([f"{at}: required is yes or no"] if not isinstance(checks.get("required", False), bool) else [])
        if "id" in f:
            ids.append(f["id"])
            out += [] if re.fullmatch(r"[A-Za-z0-9_-]+", str(f["id"])) else [f"{at}: id {f['id']}"]
        if kind != "markdown":
            labels.append(re.sub(r"[^a-z0-9_-]+", "-", str(said.get("label")).lower()).strip("-"))
            out += [f"{at}: a label with password in it"] if "password" in str(said.get("label")).lower() else []
        if kind == "dropdown":
            choice = said.get("options") or []
            out += [f"{at}: a choice is no text"] if not all(isinstance(q, str) and q.strip() for q in choice) else []
            out += [f"{at}: a choice twice"] if len(set(map(str, choice))) < len(choice) else []
            out += [f"{at}: none is GitHub's own choice"] if any(str(q).lower() in ("none", "n/a") for q in choice) else []
    out += ["an id twice"] if len(set(ids)) < len(ids) else []
    out += ["a label twice"] if len(set(labels)) < len(labels) else []
    return out + ([] if labels else ["no field in it"])


@unittest.skipUnless(yaml, "no python3-yaml")
class IssueForms(unittest.TestCase):
    def test_github_takes_the_forms(self):
        files = sorted(p for p in FORMS.glob("*.y*ml") if p.name != "config.yml")
        self.assertEqual([p.name for p in files], ["cut.yml", "wrong.yml"])
        for p in files:
            self.assertEqual(wrong(yaml.safe_load(p.read_text(encoding="utf-8"))), [], p.name)

    def test_what_it_would_not_take_is_found(self):
        ok = {"name": "A", "description": "B", "body": [{"type": "input", "id": "a", "attributes": {"label": "L"}}]}
        self.assertEqual(wrong(ok), [])
        field = lambda **k: {**ok, "body": [*ok["body"], {"type": "dropdown", "id": "b", "attributes": {"label": "M", "options": ["1 a"]}, **k}]}  # noqa: E731
        for bad in ({**ok, "name": ""}, {**ok, "about": "x"}, {**ok, "body": [{"type": "markdown", "attributes": {"value": "x"}}]}, field(id="a"), field(id="a b"), field(type="text"),
                    field(attributes={"label": "l", "options": ["1 a"]}), field(attributes={"label": "M", "options": [True, False]}), field(attributes={"label": "M", "options": ["None"]}),
                    field(attributes={"label": "M", "options": ["1 a"], "placeholder": "x"}), field(attributes={"label": "The password", "options": ["1 a"]}), field(validations={"required": "yes"})):
            self.assertNotEqual(wrong(bad), [], bad)

    def test_the_links_beside_them(self):
        config = yaml.safe_load((FORMS / "config.yml").read_text(encoding="utf-8"))
        self.assertLessEqual(set(config), {"blank_issues_enabled", "contact_links"})
        self.assertIsInstance(config["blank_issues_enabled"], bool)
        for link in config["contact_links"]:
            self.assertEqual(set(link), {"name", "url", "about"})
            self.assertTrue(all(isinstance(v, str) and v.strip() for v in link.values()))
            if link["url"] == "https://discord.gg/bThvqv9whz":          # (the one place outside)
                continue
            page = link["url"].removeprefix("https://github.com/clowrey/convomill/blob/main/")
            self.assertNotEqual(page, link["url"])
            self.assertTrue((REPO / page).is_file(), f"{page} is not there")


if __name__ == "__main__":
    unittest.main()
