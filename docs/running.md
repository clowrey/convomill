# Running it

Everything on this page runs on simulated machines. **At a mill:** [Beside your own LinuxCNC](beside-your-linuxcnc.md), or without installing anything [A program for your own LinuxCNC](your-own-linuxcnc.md).

## Fetch it

On Linux, or in WSL on Windows:

```sh
cd ~
wget -O convomill.tar.gz https://github.com/clowrey/convomill/archive/refs/heads/main.tar.gz
mkdir -p convomill && tar xzf convomill.tar.gz -C convomill --strip-components=1
cd convomill
```

Or press *Code*, *Download ZIP* on GitHub, unpack it, and open a terminal in that folder.

## The demo

It needs only Python 3.10 or newer, which is there already on Debian 12 and 13 and on Ubuntu 24.04:

```sh
bash run.sh --demo --no-window
```

It worked when the last line is `Open http://127.0.0.1:8090/ in a browser on this computer`. Open that address. Ctrl+C in the terminal stops it.

## With a simulated LinuxCNC

**LinuxCNC is installed** (tried on Debian 12 and 13 with 2.9.10 from linuxcnc.org). Close it, then:

```sh
bash run.sh --no-window
```

It worked when it says `backend=linuxcnc`. Open <http://127.0.0.1:8090/>. Ctrl+C stops it, and LinuxCNC with it. This is ConvoMill's own practice mill: your configurations are not touched.

**LinuxCNC is not installed.** On Ubuntu 26.04 it can be fetched into your home folder, once:

```sh
sudo apt install bubblewrap tcl8.6
bash linuxcnc/get-linuxcnc/setup-rs274.sh
```

Then as above. Ubuntu 24.04 has no LinuxCNC in its list: take the demo there. On Debian [install LinuxCNC](https://linuxcnc.org/docs/stable/html/getting-started/getting-linuxcnc.html) as its makers say.

**In a window of its own,** without a browser: leave `--no-window` away, after `sudo apt install python3-gi gir1.2-gtk-3.0 gir1.2-webkit2-4.1`.

## When it doesn't start

| What you see | What to do |
|---|---|
| `port 8090 is already in use` | an earlier one still runs: Ctrl+C in its terminal. Or add `--port 8091` and open that address |
| `LinuxCNC is already running` | close it first. Never start the simulated mill on a computer that is running a machine |
| `Parts of LinuxCNC are running here` | is a machine running? Leave it. Else a LinuxCNC that crashed left them: add `--clean` |
| `needs Python 3.10 or newer` | your Linux is too old: Debian 12 or Ubuntu 22.04 at least |
| `no LinuxCNC in ...` | LinuxCNC is not installed: see above |

`DP_WEB_HOST=0.0.0.0` in front of the command serves other computers on the network as well: whoever is there can then
watch and stop the machine, and use it if it is a simulated one without a password. See [Security](security.md).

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

The spindle can also stand in the machine's INI. LinuxCNC itself knows only the first of these, and turns the spindle no faster than that. No program that asks for more is started then:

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
