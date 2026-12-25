# Running it

Everything here runs on simulated machines. For a LinuxCNC of your own see [Beside your own LinuxCNC](beside-your-linuxcnc.md).

## The demo

On Linux, or in WSL on Windows, with only Python 3.10 or newer:

```sh
bash run.sh --demo --no-window     # then open http://127.0.0.1:8090/     Ctrl+C stops it
```

`--port 8091` takes another port. `DP_WEB_HOST=0.0.0.0` in front of the command serves other computers on the network as well: whoever is there can then
watch and stop the machine, and use it if it is a simulated one without a password. See [Security](security.md).

## With a simulated LinuxCNC

On Ubuntu 26.04. Others were not tried: they need the package `linuxcnc-uspace` 2.9 in their list, or LinuxCNC 2.9 installed.

```sh
sudo apt install bubblewrap tcl8.6
bash linuxcnc/get-linuxcnc/setup-rs274.sh          # once: LinuxCNC 2.9.4 into ~/opt, as a normal user. Not needed when LinuxCNC is installed
bash run.sh --no-window            # LinuxCNC with a simulated machine: open http://127.0.0.1:8090/
bash run.sh                        # the same in a window of its own
```

- The window needs `sudo apt install python3-gi gir1.2-gtk-3.0 gir1.2-webkit2-4.1`.
- **Ctrl+C stops it**, and LinuxCNC with it.
- It doesn't start while another LinuxCNC or a HAL session runs on this computer. Don't run the simulation on a computer that is running a machine.

## Where your work is

Outside of this folder, so an update never touches it: programs, tools, zeros and settings of the simulated machine are in `~/.local/share/convomill`. The demo keeps its programs in
`~/.local/share/convomill/demo/programs` and its settings in `~/.config/convomill-web`. The examples are copied there at the start; those in this folder are only read.
Delete such a folder to begin again. With `CONVOMILL_DATA=/some/folder` in front of the command, all of that goes into the folder you name.
One part with all that belongs to it can be saved as a file: **3 Program**, *All of it (.millpart)*.

## Tell it what is in your shop

**Set up this shop** in the menu at the top right asks for it, one thing after the other. Nothing of it has to be said first. What it counts on until then stands on the page.

- **Your tools**, under **Tools**: press *Have none* and tick what is in your drawer, or *Bring in* your list: a LinuxCNC tool table, a CSV file, or the tool library of a CAM
  program (.json, .tools). Until you do, it plans as if you had all 517.
- **Your spindle**, under **This shop** in the menu: its power, and the fastest it turns. Without that 3750 rpm is taken, which is too fast for many mills.
- **Your vise, how long a tool change takes, tapped or milled threads, coolant**: there too.
- **G-code or conversational**, inches or millimetres: in the menu itself.

The spindle can also stand in the machine's INI:

```ini
[SPINDLE_0]
# the fastest it turns, rpm
MAX_FORWARD_VELOCITY = 2800
# the motor's plate, hp
MOTOR_HP = 5
# the spindle speed at which it gives that (with an inverter: at 60 Hz)
MOTOR_HP_RPM = 2800
# the top of the low gear; leave it out if there is none
LOW_GEAR_RPM = 420
```

New programs ask for about two thirds of that power, and less in proportion below that speed.

## The assistant

It is optional, and off until you set one up. With it you can say what you want in words, or give it a picture. It needs `python3-requests` and one of these:

- a Gemini key, typed in on the page or in `GEMINI_API_KEY`;
- a Claude key of your own, typed in on the page or in `ANTHROPIC_API_KEY`;
- Claude Code, signed in on this computer.

What you type, your pictures and the part go to that company, and it may charge you for it. Speech goes to Gemini, or without a Gemini key through your browser, which may send it to its maker.
No assistant can move the machine. [More on it](console.md#the-assistant).

## The older page

The page from before, with every screen of the control (AUTO, JOG, PROG 1, PROG 2, PART, CATALOG, MDI, TOOLS, SET UP, STATUS), is at `/current.html`.
