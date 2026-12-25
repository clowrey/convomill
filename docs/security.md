# Security

- **Looking is free, running takes the password.** Whoever can open the address can see the state and the programs, and can always
  use E-stop and Stop. Starting, jogging, the spindle, changing programs, tools, offsets and settings, and the assistant take the password. There are no
  user names: one password runs the machine, a second one can be set that only lets somebody look (`--looking password` closes looking to the rest).
- **On a real machine nothing moves before a password is set**, at its own computer: `python3 server/server.py --set-password`, or the page
  opened there as `http://127.0.0.1:8090/login.html`. The same command replaces a forgotten one. In the simulator and the demo nothing is asked unless one
  was set. In doubt whether something can move, it counts as a real machine.
- Passwords are kept as salted scrypt hashes in a file that only its owner can read, wrong tries are slowed down, logins end after a time.
  [More on it](console.md#the-login), with what to put in front for HTTPS. The login is new and was never tried in a shop.
- **It speaks plain HTTP.** Whoever can listen on the network can read the password when it is typed on another computer. It doesn't protect from
  somebody at the machine's own computer, from LinuxCNC's own network ports, or from somebody who only wants to disturb.
- By default it listens on 127.0.0.1, so only this computer can open it. Never open it to the internet.
- It refuses requests that come from other web pages, and names it doesn't know: it answers to IP addresses and to plain
  local names, and to what `DP_WEB_HOSTS` lists (names with commas between them). That keeps a web page in the same
  browser from sending commands.
- Its pages run the console's own scripts only: what comes in with somebody's program, drawing or .millpart can't act as the page. The Python of a part
  runs in the browser, in a frame that can reach neither the service nor the machine.
- It is not part of the safety chain. E-stop, limits and drive enables belong in hardware.
