#!/usr/bin/env python3
"""own_window.py - stands for the window of somebody's LinuxCNC that asks for the tool (hal_manualtoolchange has a screen, and there is none here): own-window.button is its Continue."""
import time

import hal

h = hal.component("own-window")
h.newpin("change", hal.HAL_BIT, hal.HAL_IN)
h.newpin("number", hal.HAL_S32, hal.HAL_IN)
h.newpin("button", hal.HAL_BIT, hal.HAL_IN)
h.newpin("changed", hal.HAL_BIT, hal.HAL_OUT)
h.ready()
try:
    while True:
        h["changed"] = bool(h["change"] and (h["changed"] or h["button"]))
        time.sleep(0.02)
except KeyboardInterrupt:
    pass
