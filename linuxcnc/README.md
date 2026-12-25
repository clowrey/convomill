# What LinuxCNC loads

The files that LinuxCNC itself opens, and how to get LinuxCNC. Your own INI names some of them: [Beside your own LinuxCNC](../docs/beside-your-linuxcnc.md). It also names two things outside of this folder: the translator, [translator/dp2ngc.py](../translator/dp2ngc.py), and the folder with your programs.

**Begin with** [display.sh](display.sh).

| | |
|---|---|
| [display.sh](display.sh) | the console as LinuxCNC's screen: `DISPLAY = .../linuxcnc/display.sh` |
| [convomill-toolchange.hal](convomill-toolchange.hal) | a tool change by hand that waits for you |
| [axis_sync.py](axis_sync.py) | keeps the 3D picture of LinuxCNC's own screen, Axis, in step |
| [old-names.sh](old-names.sh) | makes the old folder names again, for a configuration that still names them |

**Folders**

| | |
|---|---|
| [subroutines/](subroutines/) | What a conversational program calls |
| [practice-machine/](practice-machine/) | A pretend mill for LinuxCNC |
| [get-linuxcnc/](get-linuxcnc/) | LinuxCNC on this computer, without installing it |
| [ngcgui/](ngcgui/) | Forms on LinuxCNC's own screens |
| [mfiles/](mfiles/) | Codes of your own |
