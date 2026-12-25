# LinuxCNC on this computer, without installing it

For the practice machine and for the tests. Not needed where LinuxCNC is installed.

**Begin with** [setup-rs274.sh](setup-rs274.sh).

| | |
|---|---|
| [setup-rs274.sh](setup-rs274.sh) | once: fetches LinuxCNC 2.9.4 into your home folder |
| [lcnc-env.sh](lcnc-env.sh) | runs a command as if it were installed. `run.sh` uses it |
| [rs274.sh](rs274.sh) | a G-code program through LinuxCNC's own reader. The server and the tests use it |
