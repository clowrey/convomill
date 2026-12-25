#!/usr/bin/env python3
"""LinuxCNC [FILTER] program for ConvoMill conversational programs.

    python3 dp2ngc.py PROGRAM > PROGRAM.ngc

See docs/translator.md for the INI lines and options.
"""

import os
import sys


from dp_to_gcode.cli import main  # noqa: E402

if __name__ == "__main__":
    sys.exit(main())
