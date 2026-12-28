"""The states of a part (part_history.py, part_states.py): what is kept when, going back, locks, room, numbered copies put together, and what waits to be made."""
from __future__ import annotations

import base64
import json
import os
import sys
import tempfile
import unittest
import unittest.mock
from pathlib import Path

os.environ.setdefault("CONVOMILL_VOICE_CONFIG_DIR", tempfile.mkdtemp(prefix="dpweb-test-ai-"))

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)

import server  # noqa: E402  (it puts the folders on the path)
import app_version  # noqa: E402
import switches  # noqa: E402
import part_history  # noqa: E402
from lcnc_backend import make_backend  # noqa: E402

STEP = b"ISO-10303-21;\nHEADER;\n" + b"#1=CARTESIAN_POINT('',(0.,0.,0.));\n" * 40 + b"END-ISO-10303-21;\n"
PIC = "data:image/jpeg;base64," + base64.b64encode(b"\xff\xd8\xff\xe0" + b"x" * 900).decode()


def ngc(x: float = 3) -> str:
    return f"G17 G40 G80 G90 G94\nG20\nT1 M6 G43 H1\nS2000 M3\nG0 X1 Y1\nG0 Z0.1\nG1 Z-0.1 F100\nG1 X{x} F60\nG0 Z0.1\nM30\n"


def kept(x: float = 3) -> str:
    """the same as it lies in the folder: with the version in it"""
    return app_version.stamped(ngc(x))


def script(height: float = 0.75, up: str = "") -> str:
    return f'from build123d import *\nfrom mill import *\nunits("inch")\nheight = {height}  # Height\npart = step({up})\nsetup("top")\n'


class Shop(unittest.TestCase):
    limits: dict = {}

    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        folder = Path(self.dir.name)
        for name in ("TOOLS_OUT_FILE", "LENGTHS_FILE", "ZEROS_FILE"):
            p = unittest.mock.patch.object(server, name, folder / "set" / f"{name}.json")
            p.start()
            self.addCleanup(p.stop)
        self.programs = folder / "programs"
        self.programs.mkdir()
        self.be = make_backend(demo=True)
        self.be._explicit_program_dir = self.programs
        self.svc = server.WebConsole(self.be)
        self.addCleanup(self.svc.stop)
        self.svc.states.open(self.programs / ".history", **self.limits)
        self.kept = self.svc.states.kept
        self.addCleanup(self.kept.wait)

    def make(self, name: str, x: float = 3, height: float = 0.75, step: bytes | None = STEP, file: str = "bearing.step", up: str = "", cam: dict | None = None, **make) -> dict:
        """as the page does it"""
        return self.svc.set_part({"title": self.svc.part_dict()["title"], "script": script(height, up), "setup": "top", "cam": {"material": "aluminum", "name": name, **(cam or {})},
                                  **({"step": {"name": file, "data": base64.b64encode(step).decode()}} if step else {}),
                                  "make": {"name": name, "kind": "ngc", "text": ngc(x), "units": "inch", "stock": {"min": [0, 0, -1], "max": [4, 3, 0]}, **make}})

    def again(self, name: str, **more) -> dict:
        got = self.make(name, step=None, sizes=True, overwrite=True, **more)
        self.assertTrue(got["ok"], got["message"])
        return got

    def view(self, name: str = "BEARING.ngc", **more) -> dict:
        return self.svc.states.view(name, **more)

    def do(self, action: str, ok: bool = True, **req) -> dict:
        got = self.svc.states.action({"action": action, **req})
        self.assertEqual(got["ok"], ok, got["message"])
        return got

    def files(self) -> list[str]:
        return sorted(p.name for p in self.programs.iterdir() if p.name[0] != ".")


class States(Shop):
    def test_every_program_that_is_made_is_a_state_of_its_part(self):
        self.assertTrue(self.make("BEARING")["ok"])
        self.again("BEARING", x=3.1, height=0.8)
        self.again("BEARING", x=3.2, height=0.9)
        v = self.view()
        self.assertEqual([s["how"] for s in v["states"]], ["made"] * 3)
        self.assertEqual(v["now"], v["states"][0]["id"])
        self.assertEqual(self.files(), ["BEARING.cad.json", "BEARING.cad.step", "BEARING.ngc"])
        # a drawing that all of them share is there once
        blobs = [p for p in (self.programs / ".history" / "files").rglob("*") if p.is_file()]
        self.assertEqual(len(blobs), 7)
        core = self.svc.states.state("BEARING.ngc", v["states"][1]["id"])
        self.assertIn("height = 0.8", core["script"])
        self.assertFalse(core["hand"])

    def test_the_same_once_more_is_no_new_state(self):
        self.make("BEARING")
        self.svc.catalog_action({"action": "load", "name": "BEARING.ngc"})
        self.svc.catalog_action({"action": "load", "name": "BEARING.ngc"})
        self.assertEqual(len(self.view()["states"]), 1)

    def test_a_program_that_was_there_is_kept_as_it_was_found(self):
        (self.programs / "OLD.ngc").write_text(ngc(), encoding="utf-8")
        self.assertEqual(self.view("OLD.ngc")["states"], [])          # (looking alone writes nothing)
        self.svc.catalog_action({"action": "load", "name": "OLD.ngc"})
        self.assertEqual([s["how"] for s in self.view("OLD.ngc")["states"]], ["first"])
        # somebody else wrote over it
        (self.programs / "OLD.ngc").write_text(ngc(5), encoding="utf-8")
        self.assertEqual([s["how"] for s in self.view("OLD.ngc")["states"]], ["found", "first"])

    def test_an_earlier_one_put_back_by_hand_is_that_one(self):
        self.make("BEARING")
        self.again("BEARING", x=3.1)
        first = self.view()["states"][-1]["id"]
        for end in (".ngc", ".cad.json"):
            (self.programs / f"BEARING{end}").write_bytes(self.kept.files(self.kept.state("BEARING", first))[end])
        self.assertEqual((self.view()["now"], len(self.view()["states"])), (first, 2))

    def test_another_block_is_a_state_that_says_so(self):
        self.make("BEARING")
        self.assertTrue(self.svc.set_workpiece({"min": [0, 0, -2], "max": [4, 3, 0]})["ok"])
        self.assertEqual([s["how"] for s in self.view()["states"]], ["side", "made"])

    def test_a_deleted_program_keeps_its_states(self):
        self.make("BEARING")
        self.do("waiting", name="BEARING.ngc", set={"sizes": {"height": "1"}})
        self.make("OTHER", file="other.step")
        self.assertTrue(self.svc.catalog_action({"action": "delete", "name": "BEARING.ngc"})["ok"])
        part = self.kept.part("BEARING")
        self.assertEqual((len(part["states"]), part["waits"]), (1, None))

    def test_an_example_is_left_alone(self):
        (self.programs / "SHOW.ngc").write_text(ngc(), encoding="utf-8")
        (self.programs / "SHOW.cad.json").write_text(json.dumps({"example": True}), encoding="utf-8")
        self.svc.catalog_action({"action": "load", "name": "SHOW.ngc"})
        self.assertEqual(self.view("SHOW.ngc")["states"], [])

    def test_changed_by_hand_and_made_again_loses_nothing_and_asks_nothing(self):
        self.make("BEARING")
        self.svc.edit({"action": "set_gcode", "title": "BEARING.ngc", "text": ngc(3.5), "base": kept()})
        self.assertEqual([s["how"] for s in self.view()["states"]], ["hand", "made"])
        self.assertTrue(self.svc.states.state("BEARING.ngc", self.view()["states"][0]["id"])["hand"])
        got = self.again("BEARING", x=3.3, height=0.8)
        self.assertIn("by hand is in its list", got["message"])
        self.assertEqual([s["how"] for s in self.view()["states"]], ["made", "hand", "made"])

    def test_without_a_folder_all_is_as_before(self):
        self.svc.states = server.PartStates(self.svc)
        self.make("BEARING")
        (self.programs / "BEARING.ngc").write_text(ngc(9), encoding="utf-8")
        self.assertTrue(self.make("BEARING", step=None, sizes=True, overwrite=True).get("edited"))
        self.assertFalse(self.svc.part_dict()["keeps"])
        self.assertFalse(self.view()["on"])

    def test_where_it_cannot_be_kept_the_page_still_asks_first(self):
        self.make("BEARING")
        (self.programs / "BEARING.ngc").write_text(ngc(9), encoding="utf-8")
        with unittest.mock.patch.object(self.kept, "_write", side_effect=OSError(28, "No space left")), unittest.mock.patch("sys.stderr"):
            self.assertTrue(self.make("BEARING", step=None, sizes=True, overwrite=True).get("edited"))
        self.assertIn("X9", (self.programs / "BEARING.ngc").read_text())


class Back(Shop):
    def test_back_is_a_new_state_and_what_was_there_stays(self):
        self.make("BEARING")
        self.again("BEARING", x=3.1, height=0.8)
        first = self.view()["states"][-1]["id"]
        self.do("facts", name="BEARING.ngc", id=first, minutes=4.5, tools=[[1, "1/2 end mill"]], pic=PIC)
        self.do("back", name="BEARING.ngc", id=first)
        v = self.view(pics=True)
        self.assertEqual([s["how"] for s in v["states"]], ["back", "made", "made"])
        self.assertEqual((v["states"][0]["from"], v["states"][0]["minutes"], v["states"][0]["pic"]), (first, 4.5, PIC))
        self.assertEqual(v["now"], v["states"][0]["id"])
        self.assertEqual((self.programs / "BEARING.ngc").read_text(), kept())
        self.assertEqual(self.svc.program_dict()["title"], "BEARING.ngc")
        self.assertIn("height = 0.75", self.svc.part_dict()["script"])
        self.do("back", ok=False, name="BEARING.ngc", id=v["states"][0]["id"])

    def test_to_a_state_that_was_conversational_only_one_program_is_left(self):
        text = (folders.REPO / "examples/programs/drill_row.dp").read_text(encoding="utf-8")
        (self.programs / "PLATE.dp").write_text(text, encoding="utf-8")
        self.svc.catalog_action({"action": "load", "name": "PLATE.dp"})
        got = self.make("PLATE", step=None, overwrite=True, switch=True)
        self.assertTrue(got["ok"], got["message"])
        self.assertEqual(self.files(), ["PLATE.cad.json", "PLATE.ngc"])
        old = self.view("PLATE.ngc")["states"][-1]
        self.assertEqual((old["how"], old["file"]), ("first", "PLATE.dp"))
        self.do("back", name="PLATE.ngc", id=old["id"])
        self.assertEqual(self.files(), ["PLATE.dp"])
        self.assertEqual((self.programs / "PLATE.dp").read_text(encoding="utf-8"), text)
        self.assertEqual(len(self.view("PLATE.dp")["states"]), 3)

    def test_the_quick_step_back_makes_no_numbered_file(self):
        self.make("BEARING")
        self.again("BEARING", x=3.1)
        self.svc.edit({"action": "set_gcode", "title": "BEARING.ngc", "text": ngc(3.7), "base": kept(3.1)})
        got = self.svc.set_part({"title": "BEARING.ngc", "back": True})
        self.assertTrue(got["ok"], got["message"])
        self.assertEqual([p for p in self.files() if p.endswith(".ngc")], ["BEARING.ngc"])
        self.assertEqual([s["how"] for s in self.view()["states"]], ["back", "hand", "made", "made"])

    def test_a_damaged_state_changes_nothing(self):
        self.make("BEARING")
        self.again("BEARING", x=3.1)
        old = self.kept.part("BEARING")["states"][0]
        self.kept._blob(old["files"][".ngc"][0]).write_bytes(b"rubbish")
        self.do("back", ok=False, name="BEARING.ngc", id=old["id"])
        self.assertEqual((self.programs / "BEARING.ngc").read_text(), kept(3.1))
        self.assertFalse(self.svc.states.state("BEARING.ngc", old["id"])["ok"])

    def test_not_while_a_program_runs(self):
        self.make("BEARING")
        self.again("BEARING", x=3.1)
        with unittest.mock.patch.object(self.svc, "_machine_idle", return_value=False):
            self.do("back", ok=False, name="BEARING.ngc", id=self.view()["states"][-1]["id"])

    def test_a_list_that_cannot_be_read_is_put_aside_and_not_written_over(self):
        self.make("BEARING")
        file = self.kept._part_file("BEARING")
        file.write_text("{half", encoding="utf-8")
        self.assertEqual(self.view()["states"], [])
        self.assertEqual([p.read_text() for p in file.parent.glob("*.unreadable-*")], ["{half"])

    def test_a_state_can_be_looked_at_without_opening_it(self):
        self.make("BEARING")
        self.again("BEARING", x=2)
        got = self.svc.states.state("BEARING.ngc", self.view()["states"][-1]["id"], look=True)
        self.assertEqual(max(s["end"][0] for s in got["look"]["result"]["segments"]), 3)
        self.assertEqual((self.programs / "BEARING.ngc").read_text(), kept(2))

    def test_a_copy_is_a_part_of_its_own(self):
        self.make("BEARING")
        sid = self.view()["states"][0]["id"]
        self.do("copy", ok=False, name="BEARING.ngc", id=sid, **{"as": "a b/c"})
        self.assertTrue(self.do("copy", ok=False, name="BEARING.ngc", id=sid, **{"as": "bearing"})["exists"])
        self.assertEqual(self.do("copy", name="BEARING.ngc", id=sid, **{"as": "BEARING_LONG"})["name"], "BEARING_LONG.ngc")
        raw = json.loads((self.programs / "BEARING_LONG.cad.json").read_text())
        self.assertEqual((raw["name"], raw["part_cam"]["name"]), ("BEARING_LONG", "BEARING_LONG"))
        self.assertEqual((self.programs / "BEARING_LONG.cad.step").read_bytes(), STEP)
        self.assertEqual([(s["how"], s["of"]) for s in self.view("BEARING_LONG.ngc")["states"]], [("copy", "BEARING")])


class Locks(Shop):
    limits = {"most": 3}

    def test_the_oldest_go_first_and_never_a_locked_one(self):
        self.make("BEARING")
        first = self.view()["states"][0]["id"]
        self.do("keep", name="BEARING.ngc", id=first, called="this one was cut and is good")
        for i in range(6):
            self.again("BEARING", x=3 + (i + 1) / 10)
        v = self.view()
        self.assertEqual(v["states"][-1]["called"], "this one was cut and is good")
        self.assertEqual((len(v["states"]), v["gone"]), (4, 3))         # (the locked one, the present one and two more)
        self.assertEqual((self.programs / "BEARING.ngc").read_text(), kept(3.6))
        # nothing of those that went is left on the disk
        have = {p.name for p in (self.programs / ".history" / "files").rglob("*") if p.is_file()}
        self.assertEqual(have, set(self.kept._uses(self.kept.part("BEARING")["states"])))
        self.do("let", name="BEARING.ngc", id=first)
        self.again("BEARING", x=4)
        self.assertNotIn(first, [s["id"] for s in self.view()["states"]])

    def test_what_ran_locks_itself(self):
        self.make("BEARING")
        self.svc._run_begins()
        self.kept.wait()
        s = self.view()["states"][0]
        self.assertTrue(s["lock"] and s["ran"] and s["sim"])
        self.assertEqual(len(self.view()["states"]), 1)
        self.svc.runs.sim = False
        self.svc._run_begins()
        self.kept.wait()
        self.assertFalse(self.view()["states"][0]["sim"])
        self.svc.runs.sim = True
        self.svc._run_begins()
        self.kept.wait()
        self.assertFalse(self.view()["states"][0]["sim"])               # it was cut in metal: that stays said

    def test_a_run_in_the_air_is_no_cut(self):
        self.make("BEARING")
        with unittest.mock.patch.object(self.svc.air, "running", return_value=True):
            self.svc._run_begins()
        self.kept.wait()
        self.assertNotIn("ran", self.view()["states"][0])

    def test_what_ran_with_changes_that_are_in_no_file_is_a_state(self):
        text = (folders.REPO / "examples/programs/drill_row.dp").read_text(encoding="utf-8")
        (self.programs / "PLATE.dp").write_text(text, encoding="utf-8")
        self.svc.catalog_action({"action": "load", "name": "PLATE.dp"})
        info = {**self.be.program_info(), "source_text": text.replace("X", "X1", 1)}
        with unittest.mock.patch.object(self.be, "program_info", return_value=info):
            self.svc._run_begins()
        self.kept.wait()
        states = self.kept.part("PLATE")["states"]
        self.assertEqual([s["how"] for s in states], ["first", "ran"])
        self.assertEqual(self.kept.files(states[1])[".dp"].decode(), text.replace("X", "X1", 1))
        self.assertEqual((self.programs / "PLATE.dp").read_text(encoding="utf-8"), text)


class Room(Shop):
    limits = {"room": 6000}

    def test_the_room_of_all_parts_together_is_bounded(self):
        noise = lambda i: "".join(f"(n {(i * 7919 + k) * 104729 % 1000003})\n" for k in range(150))          # noqa: E731
        for name in ("ONE", "TWO"):
            for i in range(5):
                got = self.svc.set_part({"title": self.svc.part_dict()["title"], "script": script(), "setup": "top", "cam": {}, "make": {"name": name, "kind": "ngc", "text": ngc() + noise(i + 9 * len(name) + ord(name[0])),
                                         "units": "inch", "stock": {"min": [0, 0, -1], "max": [4, 3, 0]}, "overwrite": True}})
                self.assertTrue(got["ok"], got["message"])
        one, two = self.view("ONE.ngc", pics=True), self.view("TWO.ngc")
        self.assertLessEqual(one["room"]["used"], 6000)
        self.assertGreater(one["gone"], two["gone"])                    # the oldest of all went first
        self.assertTrue(one["states"] and two["states"])                # and never the one in the list


class Together(Shop):
    def put(self, stem: str, drawing: str = "", based: str = "", **more) -> None:
        (self.programs / f"{stem}.ngc").write_text(ngc(3 + len(self.files()) / 100), encoding="utf-8")
        raw = {"name": stem, "part_script": script(), "part_cam": {"name": stem}, **({"part_step": {"name": drawing, "mark": "m"}} if drawing else {}), **({"made_from": {"kind": "sizes", "text": based}} if based else {}), **more}
        (self.programs / f"{stem}.cad.json").write_text(json.dumps(raw), encoding="utf-8")
        if drawing:
            (self.programs / f"{stem}.cad.step").write_bytes(STEP)

    def test_numbered_copies_become_states_and_nothing_goes_without_a_press(self):
        for stem in ("BEARING_", "BEARIN_2", "BEARIN_3"):
            self.put(stem, "Bearing seal.step")
        self.put("BRACKET", "bracket.step")
        self.put("BRACKET_2", "another.step")
        was = self.files()
        v = self.view("BEARING_.ngc", pics=True)
        self.assertEqual([q["name"] for q in v["copies"]], ["BEARIN_2", "BEARIN_3"])
        self.assertEqual(self.view("BRACKET.ngc", pics=True)["copies"], [])
        self.assertEqual(self.files(), was)
        self.do("together", name="BEARING_.ngc", **{"with": ["BEARIN_2.ngc", "BEARIN_3.ngc", "BRACKET_2.ngc"]})
        self.assertEqual([p for p in self.files() if p.endswith(".ngc")], ["BEARING_.ngc", "BRACKET.ngc", "BRACKET_2.ngc"])
        self.assertIn("BEARIN_2.ngc", [p.name for p in (self.programs / ".deleted").iterdir()])
        v = self.view("BEARING_.ngc")
        self.assertEqual(sorted(s.get("of", "") for s in v["states"]), ["", "BEARIN_2", "BEARIN_3"])
        self.assertEqual(next(s for s in v["states"] if s["id"] == v["now"]).get("of", ""), "")
        # one of them is taken: under the part's own name
        self.do("back", name="BEARING_.ngc", id=next(s["id"] for s in v["states"] if s.get("of") == "BEARIN_3"))
        self.assertEqual(json.loads((self.programs / "BEARING_.cad.json").read_text())["name"], "BEARING_")

    def test_one_that_is_needed_stays(self):
        self.put("BOX", "box.step")
        self.put("BOX_2", based="BOX")
        self.put("BOX_3", based="BOX_2")
        self.put("BOX_2_B", made_from={"kind": "side", "text": "BOX_2"})
        self.svc.catalog_action({"action": "load", "name": "BOX_3.ngc"})
        self.assertEqual([q["name"] for q in self.view("BOX.ngc", pics=True)["copies"]], ["BOX_2", "BOX_3"])
        self.put("BOX_4", based="BOX")
        self.svc.jobs.action({"action": "add", "name": "BOX_4.ngc", "many": 2})
        on = unittest.mock.patch.object(switches, "DAY_LIST", True)          # (hidden for now)
        on.start()
        self.addCleanup(on.stop)
        got = self.do("together", ok=False, name="BOX.ngc", **{"with": ["BOX_2.ngc", "BOX_3.ngc", "BOX_4.ngc"]})
        self.assertIn("BOX_4 stays: it is one of today's jobs", got["message"])
        self.assertIn("BOX_2 stays: a program for another side", got["message"])
        self.assertIn("BOX_3 stays: it is open", got["message"])

    def test_the_first_one_is_gone(self):
        self.put("BOX_2", "box.step")
        self.put("BOX_4", "box.step")
        self.assertEqual({k: [p.stem for p in v] for k, v in self.svc.states.copies().items()}, {"BOX_2": ["BOX_4"]})


class Drawings(Shop):
    def test_the_same_drawing_again_is_the_same_part(self):
        self.make("BEARING")
        got = self.make("BEARING", x=4)
        self.assertTrue(got["ok"] and got["again"], got["message"])
        self.assertEqual(len(self.view()["states"]), 2)
        self.assertEqual([p for p in self.files() if p.endswith(".ngc")], ["BEARING.ngc"])

    def test_a_program_beside_it_gets_its_own_name_as_before(self):
        self.make("BEARING")
        self.make("BEARING_J", step=None, sizes=True)
        self.assertTrue(self.make("BEARING_J", x=4, step=None, sizes=True)["exists"])          # (jaws for another holding are other jaws)

    def test_another_drawing_of_that_name_is_asked_about(self):
        self.make("BEARING")
        new = STEP + b"\n"
        got = self.make("BEARING", x=4, step=new)
        self.assertEqual((got["ok"], got["exists"], got["revised"]), (False, True, True))
        self.assertTrue(self.make("BEARING", x=4, step=new, same="no")["exists"])
        self.assertTrue(self.make("BEARING", x=4, step=new, same="yes")["ok"])
        self.assertEqual(len(self.view()["states"]), 2)

    def test_lying_another_way_or_from_another_file_it_is_another_program(self):
        self.make("BEARING")
        for more in ({"up": 'up="-Z"'}, {"file": "other.step"}):
            got = self.make("BEARING", x=4, **more)
            self.assertTrue(got.get("exists") and not got.get("revised"), more)


class Waits(Shop):
    def test_what_is_not_made_yet_is_kept_with_its_part(self):
        self.make("BEARING")
        some = {"sizes": {"height": "0.8"}, "copies": {"count": "6"}}
        self.do("waiting", name="BEARING.ngc", set=some)
        self.assertEqual(self.view()["waits"]["set"], some)
        n = self.svc.states.version
        self.do("waiting", name="BEARING.ngc", set=some)
        self.assertEqual(self.svc.states.version, n)
        self.make("OTHER", file="other.step")
        self.assertIsNone(self.view("OTHER.ngc")["waits"])
        self.assertTrue(next(f for f in self.svc.catalog_list()["items"] if f["name"] == "BEARING.ngc")["history"]["waits"])
        # another console, or this one started again
        self.assertEqual(part_history.PartHistory(self.programs / ".history").part("BEARING")["waits"]["set"], some)
        self.svc.catalog_action({"action": "load", "name": "BEARING.ngc"})
        # the sizes were made: another number of parts was not
        self.again("BEARING", x=3.1, height=0.8)
        self.assertEqual(self.view()["waits"]["set"], {"copies": {"count": "6"}})
        self.again("BEARING", x=3.1, height=0.8, cam={"copies": {"count": 6, "way": "plate"}})
        self.assertIsNone(self.view()["waits"])
        self.do("waiting", ok=False, name="BEARING.ngc", set={"x": "y" * 300_000})

    def test_what_was_made_into_another_program_does_not_wait_any_more(self):
        """an example with other sizes gets a program beside it: opened again, the example has its own sizes, and not the changed ones as if they were still to be made"""
        self.make("BEARING")
        self.do("waiting", name="BEARING.ngc", set={"sizes": {"height": "0.8"}, "copies": {"count": "6"}})
        self.assertTrue(self.make("BEARING_2", height=0.8, step=None, sizes=True, changed=True)["ok"])
        self.assertEqual(self.view()["waits"]["set"], {"copies": {"count": "6"}})
        # soft jaws, another side or G-code of it are no such thing: what is typed stays where it was typed
        self.svc.catalog_action({"action": "load", "name": "BEARING.ngc"})
        self.do("waiting", name="BEARING.ngc", set={"sizes": {"height": "0.9"}})
        self.assertTrue(self.make("BEARING_J", step=None, sizes=True)["ok"])
        self.assertEqual(self.view()["waits"]["set"], {"sizes": {"height": "0.9"}})

    def test_facts_are_only_added(self):
        self.make("BEARING")
        sid = self.view()["states"][0]["id"]
        self.do("facts", name="BEARING.ngc", id=sid, what=["height 0.75 to 0.8", "", 3], minutes=2, tools=[[1, "1/2 end mill"], "x"], pic="data:image/png;base64,AAAA")
        self.do("facts", name="BEARING.ngc", id=sid, what=["another"], minutes=9, pic=PIC)
        s = self.view(pics=True)["states"][0]
        self.assertEqual((s["what"], s["minutes"], s["tools"], s["pic"]), (["height 0.75 to 0.8"], 2, [[1, "1/2 end mill"]], PIC))
        self.do("facts", ok=False, name="BEARING.ngc", id=5, minutes=1)


class SavedOrNot(Shop):
    def test_what_is_set_up_is_kept_as_it_is_typed_and_saved_when_somebody_says_so(self):
        self.assertTrue(self.make("BOX")["ok"])
        do = lambda some, **more: self.svc.states.action({"action": "waiting", "name": "BOX.ngc", "set": some, **more})  # noqa: E731
        now = lambda: self.svc.states.view("BOX.ngc", waits=True)["waits"]  # noqa: E731
        self.assertTrue(do({"sizes": {"height": "1"}})["ok"])
        self.assertEqual((now()["set"], now().get("saved")), ({"sizes": {"height": "1"}}, None))
        self.assertTrue(do({"sizes": {"height": "1"}}, save=True)["ok"])
        self.assertTrue(do({"sizes": {"height": "2"}})["ok"])
        self.assertEqual((now()["set"], now()["saved"]), ({"sizes": {"height": "2"}}, {"sizes": {"height": "1"}}))
        # taken back, and not saved so: the list says nothing of it, and what was saved is known
        self.assertTrue(do(None)["ok"])
        self.assertEqual((now()["set"], now()["saved"]), (None, {"sizes": {"height": "1"}}))
        self.assertFalse(self.svc.states.listed("BOX")["waits"])
        self.assertIsNone(self.svc.states.view("BOX.ngc")["waits"])
        self.assertTrue(do(None, save=True)["ok"])
        self.assertIsNone(now())

    def test_what_is_saved_is_a_change_of_the_part_and_what_is_only_typed_is_none(self):
        self.assertTrue(self.make("BOX")["ok"])
        self.assertTrue(self.make("OTHER", file="other.step")["ok"])
        long_ago = 1_760_000_000
        for q in self.programs.glob("*.*"):
            os.utime(q, (long_ago, long_ago))
        do = lambda some, **more: self.svc.states.action({"action": "waiting", "name": "BOX.ngc", "set": some, **more})  # noqa: E731
        said = lambda svc=self.svc: {f["name"]: f.get("changed") for f in svc.catalog_list()["items"] if f["name"] in ("BOX.ngc", "OTHER.ngc")}  # noqa: E731
        self.assertEqual(said(), {"BOX.ngc": long_ago, "OTHER.ngc": long_ago})
        self.assertTrue(do({"sizes": {"height": "1"}})["ok"])
        self.assertEqual(said()["BOX.ngc"], long_ago)
        now = [1_761_000_000.4]
        clock = unittest.mock.Mock(wraps=part_history.time, time=lambda: now[0])
        self.enterContext(unittest.mock.patch.object(part_history, "time", clock))
        self.assertTrue(do({"sizes": {"height": "1"}}, save=True)["ok"])
        self.assertEqual(said(), {"BOX.ngc": 1_761_000_000, "OTHER.ngc": long_ago})
        # typed on, not saved; saved again without another word; "Don't save": the day of the last Save stays
        now[0] = 1_762_000_000
        self.assertTrue(do({"sizes": {"height": "2"}})["ok"])
        self.assertTrue(do({"sizes": {"height": "1"}})["ok"])
        self.assertTrue(do({"sizes": {"height": "1"}}, save=True)["ok"])
        self.assertEqual(said()["BOX.ngc"], 1_761_000_000)
        self.assertEqual(part_history.PartHistory(self.programs / ".history").saved_at("BOX"), 1_761_000_000.4)
        # the part is as it was made again, and saved so: as old as its files
        self.assertTrue(do(None, save=True)["ok"])
        self.assertEqual(said()["BOX.ngc"], long_ago)

    def test_what_was_saved_before_the_day_was_written_down_has_the_day_it_was_kept(self):
        self.assertTrue(self.make("BOX")["ok"])
        kept, part = self.svc.states.kept, self.svc.states.kept.part("BOX")
        some = {"sizes": {"height": "1"}}
        kept._save("BOX", {**part, "waits": {"at": 5000, "set": some, "saved": some}})
        self.assertEqual(kept.saved_at("BOX"), 5000)
        self.assertTrue(kept.wait_for("BOX", {"sizes": {"height": "2"}})[0])
        self.assertEqual(kept.saved_at("BOX"), 5000)
        # (typed on since, and nobody knows when it was saved)
        kept._save("BOX", {**part, "waits": {"at": 5000, "set": None, "saved": some}})
        self.assertEqual(kept.saved_at("BOX"), 0)


if __name__ == "__main__":
    unittest.main()
