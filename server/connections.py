"""The service's connections. Each costs a thread and a file handle, and opening one takes no login: without a limit one computer on the network could
hold so many that a page opened now gets no answer, not even from its E-stop.

So each address has only so many, and all together as well. Nobody new is turned away for it: who holds the most loses the one that has been quiet the longest,
first of those that never asked for anything, and one that is being answered (a stream of states too) only when there is no quiet one. A browser opens a lost one again by itself. This computer's own
connections are counted apart, so that nobody on the network can push out the machine's own screen."""
from __future__ import annotations

import os
import socket
import threading
import time
from dataclasses import dataclass, field
from http.server import ThreadingHTTPServer

import login

HERE, PASSED_ON = "here", "passed on"       # from this computer: of the account the service runs under, or somebody else's (a proxy, for all its visitors)


@dataclass(eq=False)
class Open:
    whose: str
    busy: bool = False                      # a request is being answered
    waits: int = 0                          # how often a request was waited for: more than once, and one was answered
    since: float = field(default_factory=time.monotonic)
    ended: bool = False                     # it was told to end, its thread has not yet


def _handles() -> int:
    try:
        import resource
        n = resource.getrlimit(resource.RLIMIT_NOFILE)[0]
        return n if n > 0 else 1024
    except (ImportError, OSError, ValueError):
        return 1024


class Server(ThreadingHTTPServer):
    daemon_threads = True
    request_queue_size = 128
    MOST = {HERE: 100, PASSED_ON: 200}      # at once
    ADDRESS = 40                            # each address on the network: a page takes one for the stream and some more for moments
    ALL = 250                               # all but this computer's own

    def __init__(self, *a, **k):
        self._open: dict[socket.socket, Open] = {}
        self._open_lock = threading.Lock()
        self._part = min(1.0, _handles() / 1000)        # (1024 file handles is what a service usually gets)
        super().__init__(*a, **k)

    def _limit(self, whose: str | None) -> int:
        """None: all but this computer's own"""
        return max(4, int(self._part * (self.ALL if whose is None else self.MOST.get(whose, self.ADDRESS))))

    def whose(self, request, client_address) -> str:
        addr = str(client_address[0])
        if not login._loopback(addr):
            return login.visitor(addr) or addr
        try:
            mine = os.getuid() != 0 and login._other_end(client_address, request.getsockname())[0] == os.getuid()
        except (OSError, ValueError, AttributeError, IndexError):
            mine = False
        return HERE if mine else PASSED_ON

    def process_request(self, request, client_address):
        if self._room(request, self.whose(request, client_address)):
            super().process_request(request, client_address)
        else:
            self.shutdown_request(request)

    def _room(self, request, whose: str) -> bool:
        end = []
        with self._open_lock:
            for of in (whose, None) if whose != HERE else (whose,):
                all_ = [c for c in self._open.items() if (c[1].whose == whose if of else c[1].whose != HERE)]
                if len(all_) >= 2 * self._limit(of):
                    return False                        # so many were told to end and have not yet: that is no browser
                live = [c for c in all_ if not c[1].ended]
                if end or len(live) < self._limit(of):  # (one that its address loses makes room for this one in all as well)
                    continue
                if of is None:                          # too many in all: it is taken from who has the most
                    count: dict[str, int] = {}
                    for _s, c in live:
                        count[c.whose] = count.get(c.whose, 0) + 1
                    most = max(count, key=count.get)
                    live = [c for c in live if c[1].whose == most]
                sock, gone = min(live, key=lambda c: (c[1].busy, c[1].waits > 1, c[1].since))
                gone.ended = True
                end.append(sock)
            self._open[request] = Open(whose)
        for sock in end:
            try:
                sock.shutdown(socket.SHUT_RDWR)         # its thread wakes up and closes it
            except OSError:
                pass
        return True

    def busy(self, request, yes: bool) -> None:
        """The handler tells what a connection is doing (login.Gate)."""
        c = self._open.get(request)
        if c:
            c.busy, c.since, c.waits = yes, time.monotonic(), c.waits + (not yes)

    def shutdown_request(self, request):
        with self._open_lock:
            self._open.pop(request, None)
        super().shutdown_request(request)
