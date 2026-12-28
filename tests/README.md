# Does it still work?

`bash check.sh` runs them all, some minutes; `--quick` leaves out the long run at the end.
**Where is the test of a file?** In the same folder as the file, under `tests/`: `planner/holes/part_holes.js` is tested in `tests/planner/holes/`. A test of several files stands one folder higher.

**Begin with** [check.sh](check.sh).

| | |
|---|---|
| [check.sh](check.sh) | all tests |
| [python_tests.py](python_tests.py) | only those in Python, or some of them: `python3 python_tests.py login jobs` |
| [run_e2e.sh](run_e2e.sh) | every program through the translator and LinuxCNC's own reader |
| [test_run_sh.py](test_run_sh.py)<br>[test_run_scripts.py](test_run_scripts.py) | the commands that start it |
| [test_issue_forms.py](test_issue_forms.py) | the forms for a report on GitHub are as GitHub wants them |
| [test_licence.py](test_licence.py) | the licence goes along with everything |

**Folders**

| | |
|---|---|
| [page/](page/) | as page/ |
| [planner/](planner/) | as planner/ |
| [simulator/](simulator/) | as simulator/ |
| [server/](server/) | as server/ |
| [translator/](translator/) | The translator |
| [classic/](classic/) | as classic/ |
| [online-copy/](online-copy/) | as online-copy/ |
| [linuxcnc/](linuxcnc/) | On LinuxCNC with a pretend mill |
| [programs/](programs/) | Programs to test with |
| [test-data/](test-data/) | What the tests work with |
| [helpers/](helpers/) | What the tests share |
