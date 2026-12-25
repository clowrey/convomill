"""The sets of cutters (page/tools/tool_sets.js) against the service: it reads every tool as the page does, and a set goes into its tool table and out again."""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock


sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
import server
from tool_profile import cutting_edge, parse_tool_profile, tool_use

NODE = shutil.which('node') or next((str(p) for p in (Path.home() / 'opt/node/bin/node',) if p.is_file()), None)
JS = """const { SETS, toolsOf } = await import(process.argv[1]), { parseToolCommentProfile } = await import(process.argv[2]), { edgeOf } = await import(process.argv[3]), out = [];
for (const s of SETS) for (const metric of [false, true]) for (const mm of [false, true]) out.push({ id: s.id, mm, tools: toolsOf(s, metric, mm).map((t) => ({ ...t, profile: parseToolCommentProfile(t.comment, t.diameter), edge: edgeOf(t) })) });
console.log(JSON.stringify(out));"""


@unittest.skipUnless(NODE, 'no node')
class Sets(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        r = subprocess.run([NODE, '--input-type=module', '-e', JS, *(folders.page_file(n).as_uri() for n in ('tool_sets.js', 'tools.js', 'part_cam.js'))], capture_output=True, text=True, timeout=60)
        if r.returncode: raise AssertionError(r.stderr)
        cls.sets = json.loads(r.stdout)

    def test_both_read_the_same(self):
        for s in self.sets:
            for t in s['tools']:
                own, page = parse_tool_profile(t['comment'], t['diameter']), t['profile']
                for k in ('shape', 'flutes', 'tip_angle', 'tip_dia', 'corner_radius', 'head_height', 'neck_dia'): self.assertEqual(own[k], page[k], t['comment'])
                use = tool_use(t['comment'], own['shape'])
                self.assertEqual(cutting_edge(t['comment'], use), t['edge'], t['comment'])
                if 'no center' in t['comment']: self.assertNotEqual(use, 'mill', t['comment'])
                self.assertNotEqual(use, '', t['comment'])

    def test_into_the_table_and_out(self):
        home = Path(tempfile.mkdtemp(prefix='tool-sets-')); self.addCleanup(shutil.rmtree, home, True)
        with mock.patch.object(server, 'TOOLS_OUT_FILE', home / 'cfg' / 'out.json'):
            app = server.WebConsole(server.make_backend(demo=True, program_dir=home)); app.backend.tool_table_path.write_text(''); app.backend._tool_tbl_cache = None; want = {}
            for s in self.sets:
                if s['mm'] or len(want) + len(s['tools']) > 900: continue
                rows = [{'tool': len(want) + i + 1, 'diameter': t['diameter'], 'comment': t['comment']} for i, t in enumerate(s['tools'])]
                r = app.tools_action({'action': 'bring', 'only': False, 'tools': rows}); self.assertTrue(r['ok'], r['message'])
                want.update({t['tool']: (t['diameter'], t['comment']) for t in rows})
            got = {t['tool']: (round(t['diameter'], 5), t['comment']) for t in app.tools_dict()['tools']}
            self.assertEqual(got, want); self.assertGreater(len(got), 300)


if __name__ == '__main__':
    unittest.main()
