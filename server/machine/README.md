# LinuxCNC, and the pretend machine

**Begin with** [lcnc_backend.py](lcnc_backend.py).

## Talking with it

| | |
|---|---|
| [lcnc_backend.py](lcnc_backend.py) | `LinuxCNCBackend` for LinuxCNC, `MockBackend` for the demo |
| [jog_guard.py](jog_guard.py) | a program of its own beside the service: stops a held jog when the service is gone |
| [late_order.py](late_order.py) | an order that begins motion and comes seconds late over a bad link is not carried out |
| [ini_file.py](ini_file.py) | reads a machine's INI as LinuxCNC does |
| [hal_pins.py](hal_pins.py) | does anything in HAL drive a pin |
| [drive_status.py](drive_status.py) | the state of the motor drives |
| [button_hints.py](button_hints.py) | why a button is off, in words |

## While a program runs

| | |
|---|---|
| [live_progress.py](live_progress.py) | which line is being cut |
| [air_run.py](air_run.py) | run it in the air first |
| [before_run.py](before_run.py) | what a start is held against on somebody's own mill: its tools, its spindle, what it does at a tool change, zeros from another job |
| [in_travel.py](in_travel.py) | does all of a program lie within the machine's travel, before it starts |
| [turned_zero.py](turned_zero.py) | the stops where the part is turned |
| [run_log.py](run_log.py) | what was cut |
| [alerts.py](alerts.py) | when it calls somebody |
| [sim_timing.py](sim_timing.py) | how fast the simulation goes |

## Conversational programs

| | |
|---|---|
| [console_core.py](console_core.py) | their steps, how they are edited and run |
| [panel_keys.py](panel_keys.py) | the keys that it knows |
