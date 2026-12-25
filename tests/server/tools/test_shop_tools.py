"""A shop's own tool list and the tools page, against the service: whose length is whose, pockets, what is in the shop, and a table that can't be written."""
from __future__ import annotations

import os
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
import server


class Tools(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix='shop-tools-')); p = mock.patch.object(server, 'TOOLS_OUT_FILE', self.dir / 'cfg' / 'out.json'); p.start(); self.addCleanup(p.stop)
        self.app = server.WebConsole(server.make_backend(demo=True, program_dir=self.dir)); self.tbl = self.app.backend.tool_table_path
    def table(self, text): self.tbl.write_text(text); self.app.backend._tool_tbl_cache = None
    def bring(self, *rows, only=False): return self.app.tools_action({'action': 'bring', 'only': only, 'tools': [dict(zip(('tool', 'diameter', 'comment', 'pocket'), r)) for r in rows]})
    def test_a_length_is_not_another_kind_of_tools(self):
        """A reamer, a tap and a face mill are flat too: the length measured for an end mill isn't theirs, nor are its other offsets."""
        was, now = ('1/2 end mill', '1/2 end mill', '1/2 end mill', '1/2 reamer', '', '1/2 end mill'), ('1/2 reamer', '1/2-13 tap', '1/2 end mill, 3 flute, carbide', '1/2 boring head', '1/2 end mill', '1/2 em')
        for form in (False, True):
            self.table(''.join(f'T{i + 1} P{i + 1} D0.5 Z3 X0.1 ;{c}\n' for i, c in enumerate(was)))
            st = self.app.backend.poll(); k = self.app._tool_lengths(st); k.holders = True
            for i in range(6): k.measured(i + 1, 3.0, self.app._z_zero(st))
            if form:
                for i, c in enumerate(now): self.assertTrue(self.app.tools_action({'action': 'update', 'orig_tool': i + 1, 'tool': i + 1, 'pocket': i + 1, 'diameter': 0.5, 'z_offset': 3, 'comment': c})['ok'])
            else:
                self.assertTrue(self.bring(*[(i + 1, 0.5, c) for i, c in enumerate(now)])['ok'])
                self.assertEqual([('Z3 ' in ln, 'X0.1' in ln) for ln in self.tbl.read_text().splitlines()], [(False, False), (False, False), (True, True), (False, False), (True, True), (True, True)])
            self.assertEqual(sorted(k.tools), [3, 5, 6], form)
    def test_no_pocket_twice(self):
        self.table('T5 P12 D0.5 Z1 ;1/2 end mill\nT7 P3 D0.25 Z2 ;1/4 drill\n')
        self.bring((12, 0.75, '3/4 end mill'), (20, 0.1, '0.1 drill', 9), (21, 0.1, '0.1 drill', 12)); self.app.tools_action({'action': 'add', 'tool': 3, 'diameter': 0.125, 'z_offset': 0, 'comment': '1/8 end mill'})
        got = {t['tool']: t['pocket'] for t in self.app.tools_dict()['tools']}
        self.assertEqual([got[5], got[7], got[20], got[21]], [12, 3, 9, 21]); self.assertEqual(len(set(got.values())), len(got), got)
    def test_a_new_tool_is_in_the_shop(self):
        self.table('T1 P1 D0.5 Z0 ;1/2 end mill\nT2 P2 D0.25 Z0 ;1/4 drill\n'); act = self.app.tools_action
        act({'action': 'have', 'tools': [1, 2], 'have': False}); act({'action': 'delete', 'tool': 1})
        self.assertEqual(act({'action': 'add', 'tool': 1, 'diameter': 0.375, 'comment': '3/8 end mill'})['tools']['out'], [2])
    def test_not_kept_is_not_kept(self):
        self.table('T1 P1 D0.5 Z3.25 ;1/2 end mill\n')
        with mock.patch.object(self.app, '_set_tools_out', side_effect=OSError(28, 'No space left on device')): r = self.bring((1, 0.25, '1/4 drill'))
        self.assertFalse(r['ok']); self.assertEqual(self.tbl.read_text(), 'T1 P1 D0.5 Z3.25 ;1/2 end mill\n')
    def test_a_table_that_linuxcnc_refused_is_told_again(self):
        self.table('T1 P1 D0.5 Z3.25 ;1/2 end mill\n'); be, said = self.app.backend, []; answers = [False, False, True]
        be.reload_tool_table = lambda: (said.append(1), (answers[len(said) - 1], ''))[1]
        r = self.bring((1, 0.25, '1/4 drill')); self.assertTrue(r['ok']); self.assertIn('has not read the table', r['message']); self.assertTrue(r['tools']['pending_reload'])
        self.app._core_tick(be.poll()); self.assertEqual(len(said), 2); self.app._core_tick(be.poll()); self.assertEqual(len(said), 2)
        self.app._reload_next = 0.0; self.app._core_tick(be.poll()); self.assertEqual(len(said), 3); self.assertFalse(self.app.tools_dict()['pending_reload'])


if __name__ == "__main__":
    unittest.main()
