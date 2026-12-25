# The subroutines, run by LinuxCNC's own reader

**Begin with** [check_ngc.py](check_ngc.py).

| | |
|---|---|
| [check_ngc.py](check_ngc.py) | runs them, and looks where the tool went |

`test_dp_NAME.ngc` calls `dp_NAME.ngc` in many ways; `..._aborts.ngc` with numbers that must be refused; `.tbl` are the tools for it.
