"""Non-blocking shop-floor PCM audio capture & playback helpers.

Designed specifically so microphone/speaker probes NEVER hang the GTK GUI or
LinuxCNC control loop (including WSLg PulseAudio environments where blocking
`pa_simple_new()` calls can stall when no RDP audio stream is active).
"""
from __future__ import annotations

import ctypes
import io
import math
import os
import queue
import shutil
import struct
import subprocess
import sys
import threading
import time
import wave
from typing import Callable

import ai_keys


def compute_rms_level(pcm16: bytes) -> float:
    """Return normalized RMS loudness in [0.0, 1.0] for 16-bit signed LE PCM."""
    n = len(pcm16) // 2
    if n <= 0:
        return 0.0
    samples = struct.unpack(f"<{n}h", pcm16[: n * 2])
    mean_sq = sum(s * s for s in samples) / n
    rms = math.sqrt(mean_sq) / 32768.0
    # Boost speech dynamic range slightly for meter visibility
    return max(0.0, min(1.0, rms * 3.5))


def pcm16_to_wav(pcm16: bytes, sample_rate: int = 16000, channels: int = 1) -> bytes:
    """Wrap raw 16-bit signed LE PCM bytes in a standard RIFF WAV header."""
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(channels)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(pcm16)
    return buf.getvalue()


_PULSE_REC_CHILD = r"""
import ctypes, sys
rate = int(sys.argv[1])
lib = ctypes.CDLL("libpulse-simple.so.0")
class PaSpec(ctypes.Structure):
    _fields_ = [("format", ctypes.c_int), ("rate", ctypes.c_uint32), ("channels", ctypes.c_uint8)]
lib.pa_simple_new.argtypes = [ctypes.c_char_p, ctypes.c_char_p, ctypes.c_int, ctypes.c_char_p, ctypes.c_char_p, ctypes.POINTER(PaSpec), ctypes.c_void_p, ctypes.c_void_p, ctypes.POINTER(ctypes.c_int)]
lib.pa_simple_new.restype = ctypes.c_void_p
spec = PaSpec(3, rate, 1)
err = ctypes.c_int(0)
h = lib.pa_simple_new(None, b"convomill-voice", 2, None, b"mic", ctypes.byref(spec), None, None, ctypes.byref(err))
if not h:
    sys.exit(2)
chunk = max(640, (rate // 20) * 2)
buf = ctypes.create_string_buffer(chunk)
out = sys.stdout.buffer
try:
    while lib.pa_simple_read(ctypes.c_void_p(h), buf, chunk, ctypes.byref(err)) >= 0:
        out.write(buf.raw)
        out.flush()
except BrokenPipeError:
    pass
finally:
    lib.pa_simple_free(ctypes.c_void_p(h))
"""

_PULSE_PLAY_CHILD = r"""
import ctypes, sys
rate = int(sys.argv[1])
lib = ctypes.CDLL("libpulse-simple.so.0")
class PaSpec(ctypes.Structure):
    _fields_ = [("format", ctypes.c_int), ("rate", ctypes.c_uint32), ("channels", ctypes.c_uint8)]
lib.pa_simple_new.argtypes = [ctypes.c_char_p, ctypes.c_char_p, ctypes.c_int, ctypes.c_char_p, ctypes.c_char_p, ctypes.POINTER(PaSpec), ctypes.c_void_p, ctypes.c_void_p, ctypes.POINTER(ctypes.c_int)]
lib.pa_simple_new.restype = ctypes.c_void_p
spec = PaSpec(3, rate, 1)
err = ctypes.c_int(0)
h = lib.pa_simple_new(None, b"convomill-voice", 1, None, b"tts", ctypes.byref(spec), None, None, ctypes.byref(err))
if not h:
    sys.exit(2)
inp = sys.stdin.buffer
try:
    while True:
        data = inp.read(4800)
        if not data:
            break
        lib.pa_simple_write(ctypes.c_void_p(h), data, len(data), ctypes.byref(err))
    lib.pa_simple_drain(ctypes.c_void_p(h), ctypes.byref(err))
finally:
    lib.pa_simple_free(ctypes.c_void_p(h))
"""


def _has_libpulse() -> bool:
    try:
        ctypes.CDLL("libpulse-simple.so.0")
        return True
    except OSError:
        return False


_WINMM_REC_CHILD = r"""
import ctypes, sys, time
rate = int(sys.argv[1])
winmm = ctypes.windll.winmm
if winmm.waveInGetNumDevs() <= 0:
    sys.stderr.write("No Windows microphone device found\n")
    sys.exit(3)

class WAVEFORMATEX(ctypes.Structure):
    _fields_ = [
        ("wFormatTag", ctypes.c_uint16), ("nChannels", ctypes.c_uint16),
        ("nSamplesPerSec", ctypes.c_uint32), ("nAvgBytesPerSec", ctypes.c_uint32),
        ("nBlockAlign", ctypes.c_uint16), ("wBitsPerSample", ctypes.c_uint16),
        ("cbSize", ctypes.c_uint16),
    ]

class WAVEHDR(ctypes.Structure):
    _fields_ = [
        ("lpData", ctypes.c_void_p), ("dwBufferLength", ctypes.c_uint32),
        ("dwBytesRecorded", ctypes.c_uint32), ("dwUser", ctypes.c_size_t),
        ("dwFlags", ctypes.c_uint32), ("dwLoops", ctypes.c_uint32),
        ("lpNext", ctypes.c_void_p), ("reserved", ctypes.c_size_t),
    ]

winmm.waveInOpen.argtypes = [ctypes.POINTER(ctypes.c_void_p), ctypes.c_uint32, ctypes.POINTER(WAVEFORMATEX), ctypes.c_size_t, ctypes.c_size_t, ctypes.c_uint32]
winmm.waveInOpen.restype = ctypes.c_uint32
for fn in (winmm.waveInPrepareHeader, winmm.waveInAddBuffer, winmm.waveInUnprepareHeader):
    fn.argtypes = [ctypes.c_void_p, ctypes.POINTER(WAVEHDR), ctypes.c_uint32]
    fn.restype = ctypes.c_uint32
for fn in (winmm.waveInStart, winmm.waveInStop, winmm.waveInReset, winmm.waveInClose):
    fn.argtypes = [ctypes.c_void_p]
    fn.restype = ctypes.c_uint32

hwi = ctypes.c_void_p()
wf = WAVEFORMATEX(1, 1, rate, rate * 2, 2, 16, 0)
rc = winmm.waveInOpen(ctypes.byref(hwi), 0xFFFFFFFF, ctypes.byref(wf), 0, 0, 0)
if rc != 0:
    sys.stderr.write(f"waveInOpen failed rc={rc}\n")
    sys.exit(2)

chunk = max(640, (rate // 20) * 2)
hdrs = []
bufs = []
for _ in range(4):
    b = ctypes.create_string_buffer(chunk)
    h = WAVEHDR()
    h.lpData = ctypes.addressof(b)
    h.dwBufferLength = chunk
    winmm.waveInPrepareHeader(hwi, ctypes.byref(h), ctypes.sizeof(h))
    winmm.waveInAddBuffer(hwi, ctypes.byref(h), ctypes.sizeof(h))
    bufs.append(b)
    hdrs.append(h)

winmm.waveInStart(hwi)
out = sys.stdout.buffer
try:
    idx = 0
    while True:
        h = hdrs[idx]
        if h.dwFlags & 1:
            n = int(h.dwBytesRecorded)
            if n > 0:
                out.write(bufs[idx].raw[:n])
                out.flush()
            h.dwFlags &= ~1
            winmm.waveInAddBuffer(hwi, ctypes.byref(h), ctypes.sizeof(h))
            idx = (idx + 1) % len(hdrs)
        else:
            time.sleep(0.008)
except (BrokenPipeError, OSError):
    pass
finally:
    winmm.waveInStop(hwi)
    winmm.waveInReset(hwi)
    for h in hdrs:
        winmm.waveInUnprepareHeader(hwi, ctypes.byref(h), ctypes.sizeof(h))
    winmm.waveInClose(hwi)
"""

_WINMM_PLAY_CHILD = r"""
import ctypes, sys, time
rate = int(sys.argv[1])
winmm = ctypes.windll.winmm
if winmm.waveOutGetNumDevs() <= 0:
    sys.exit(3)

class WAVEFORMATEX(ctypes.Structure):
    _fields_ = [
        ("wFormatTag", ctypes.c_uint16), ("nChannels", ctypes.c_uint16),
        ("nSamplesPerSec", ctypes.c_uint32), ("nAvgBytesPerSec", ctypes.c_uint32),
        ("nBlockAlign", ctypes.c_uint16), ("wBitsPerSample", ctypes.c_uint16),
        ("cbSize", ctypes.c_uint16),
    ]

class WAVEHDR(ctypes.Structure):
    _fields_ = [
        ("lpData", ctypes.c_void_p), ("dwBufferLength", ctypes.c_uint32),
        ("dwBytesRecorded", ctypes.c_uint32), ("dwUser", ctypes.c_size_t),
        ("dwFlags", ctypes.c_uint32), ("dwLoops", ctypes.c_uint32),
        ("lpNext", ctypes.c_void_p), ("reserved", ctypes.c_size_t),
    ]

winmm.waveOutOpen.argtypes = [ctypes.POINTER(ctypes.c_void_p), ctypes.c_uint32, ctypes.POINTER(WAVEFORMATEX), ctypes.c_size_t, ctypes.c_size_t, ctypes.c_uint32]
winmm.waveOutOpen.restype = ctypes.c_uint32
for fn in (winmm.waveOutPrepareHeader, winmm.waveOutWrite, winmm.waveOutUnprepareHeader):
    fn.argtypes = [ctypes.c_void_p, ctypes.POINTER(WAVEHDR), ctypes.c_uint32]
    fn.restype = ctypes.c_uint32
for fn in (winmm.waveOutReset, winmm.waveOutClose):
    fn.argtypes = [ctypes.c_void_p]
    fn.restype = ctypes.c_uint32

hwo = ctypes.c_void_p()
wf = WAVEFORMATEX(1, 1, rate, rate * 2, 2, 16, 0)
if winmm.waveOutOpen(ctypes.byref(hwo), 0xFFFFFFFF, ctypes.byref(wf), 0, 0, 0) != 0:
    sys.exit(2)

slots = []
inp = sys.stdin.buffer
try:
    while True:
        data = inp.read(4800)
        if not data:
            break
        # Reap completed slots
        alive = []
        for b, h in slots:
            if h.dwFlags & 1:
                winmm.waveOutUnprepareHeader(hwo, ctypes.byref(h), ctypes.sizeof(h))
            else:
                alive.append((b, h))
        slots = alive
        b = ctypes.create_string_buffer(data, len(data))
        h = WAVEHDR()
        h.lpData = ctypes.addressof(b)
        h.dwBufferLength = len(data)
        winmm.waveOutPrepareHeader(hwo, ctypes.byref(h), ctypes.sizeof(h))
        winmm.waveOutWrite(hwo, ctypes.byref(h), ctypes.sizeof(h))
        slots.append((b, h))
    t0 = time.monotonic()
    while slots and (time.monotonic() - t0) < 3.0:
        still = []
        for b, h in slots:
            if h.dwFlags & 1:
                winmm.waveOutUnprepareHeader(hwo, ctypes.byref(h), ctypes.sizeof(h))
            else:
                still.append((b, h))
        slots = still
        if slots:
            time.sleep(0.015)
finally:
    winmm.waveOutReset(hwo)
    for b, h in slots:
        winmm.waveOutUnprepareHeader(hwo, ctypes.byref(h), ctypes.sizeof(h))
    winmm.waveOutClose(hwo)
"""


def _is_wsl() -> bool:
    return bool(os.environ.get("WSL_DISTRO_NAME") and os.environ.get("WSL_INTEROP"))


def _find_win_python() -> str | None:
    """Locate a Windows Python interpreter reachable from WSL interop."""
    if not _is_wsl():
        return None
    candidates = [
        os.environ.get("CONVOMILL_WIN_PYTHON", "").strip(),
        shutil.which("python.exe") or "",
        "/mnt/c/tools/python/python.exe",
    ]
    for p in candidates:
        if p and os.path.isfile(p) and os.access(p, os.X_OK):
            return p
    return None


def detect_audio_capabilities() -> dict[str, str | bool]:
    """Return available capture/playback backend names without blocking."""
    win_py = _find_win_python()

    rec = "none"
    if win_py:
        rec = "wsl-winmm"
    else:
        try:
            import sounddevice  # noqa: F401
            rec = "sounddevice"
        except Exception:
            if shutil.which("parecord"):
                rec = "parecord"
            elif shutil.which("pw-record"):
                rec = "pw-record"
            elif shutil.which("arecord"):
                rec = "arecord"
            elif _has_libpulse():
                rec = "libpulse-child"
            elif shutil.which("ffmpeg"):
                rec = "ffmpeg"

    play = "none"
    if win_py:
        play = "wsl-winmm"
    else:
        try:
            import sounddevice  # noqa: F401
            play = "sounddevice"
        except Exception:
            if shutil.which("paplay"):
                play = "paplay"
            elif shutil.which("pw-play"):
                play = "pw-play"
            elif shutil.which("aplay"):
                play = "aplay"
            elif _has_libpulse():
                play = "libpulse-child"
            elif shutil.which("ffplay"):
                play = "ffplay"
    return {"record_backend": rec, "play_backend": play}


def _build_record_cmd(backend: str, rate: int) -> list[str] | None:
    if backend == "wsl-winmm":
        win_py = _find_win_python()
        if win_py:
            return [win_py, "-u", "-c", _WINMM_REC_CHILD, str(rate)]
        return None
    if backend == "parecord":
        return ["parecord", "--raw", f"--rate={rate}", "--format=s16le", "--channels=1"]
    if backend == "pw-record":
        return ["pw-record", "--raw", "--rate", str(rate), "--format", "s16", "--channels", "1", "-"]
    if backend == "arecord":
        return ["arecord", "-q", "-t", "raw", "-f", "S16_LE", "-r", str(rate), "-c", "1"]
    if backend == "libpulse-child":
        return [sys.executable, "-c", _PULSE_REC_CHILD, str(rate)]
    if backend == "ffmpeg":
        return [
            "ffmpeg", "-hide_banner", "-loglevel", "error",
            "-f", "pulse", "-i", "default",
            "-ac", "1", "-ar", str(rate), "-f", "s16le", "pipe:1",
        ]
    return None


class AudioRecorder:
    """Thread-safe non-blocking 16 kHz mono PCM16 recorder with startup timeout guard."""

    def __init__(self, sample_rate: int = 16000, startup_timeout_s: float = 1.8):
        self.sample_rate = int(sample_rate)
        caps = detect_audio_capabilities()
        self.backend: str = str(caps["record_backend"])
        self.startup_timeout_s = max(float(startup_timeout_s), 3.0 if self.backend == "wsl-winmm" else float(startup_timeout_s))
        self._lock = threading.Lock()
        self._stop_ev = threading.Event()
        self._proc: subprocess.Popen | None = None
        self._sd_stream = None
        self._thread: threading.Thread | None = None
        self._pcm_chunks: list[bytes] = []
        self.last_error: str = ""
        self.is_recording: bool = False

    def start(
        self,
        *,
        on_chunk: Callable[[bytes], None] | None = None,
        on_level: Callable[[float], None] | None = None,
        on_error: Callable[[str], None] | None = None,
    ) -> bool:
        with self._lock:
            if self.is_recording:
                return True
            self._pcm_chunks = []
            self.last_error = ""
            self._stop_ev.clear()

            if self.backend == "none":
                self.last_error = "No microphone capture backend found; type your command below or install parecord/sounddevice."
                if on_error:
                    on_error(self.last_error)
                return False

            if self.backend == "sounddevice":
                try:
                    import sounddevice as sd
                    blocksize = max(320, self.sample_rate // 10)

                    def _cb(indata, _frames, _tinfo, _status):
                        if self._stop_ev.is_set():
                            return
                        raw = bytes(indata)
                        with self._lock:
                            self._pcm_chunks.append(raw)
                        if on_chunk:
                            on_chunk(raw)
                        if on_level:
                            on_level(compute_rms_level(raw))

                    self._sd_stream = sd.RawInputStream(
                        samplerate=self.sample_rate,
                        channels=1,
                        dtype="int16",
                        blocksize=blocksize,
                        callback=_cb,
                    )
                    self._sd_stream.start()
                    self.is_recording = True
                    return True
                except Exception as exc:
                    self.last_error = f"Mic open failed ({exc}); use typed input below."
                    if on_error:
                        on_error(self.last_error)
                    return False

            cmd = _build_record_cmd(self.backend, self.sample_rate)
            if not cmd:
                self.last_error = f"Unsupported audio backend {self.backend}"
                if on_error:
                    on_error(self.last_error)
                return False

            try:
                self._proc = subprocess.Popen(
                    cmd,
                    cwd=ai_keys.empty_folder(),
                    stdin=subprocess.DEVNULL,
                    stdout=subprocess.PIPE,
                    stderr=subprocess.PIPE,
                )
            except Exception as exc:
                self.last_error = f"Mic launch failed ({exc})"
                if on_error:
                    on_error(self.last_error)
                return False

            self.is_recording = True
            self._thread = threading.Thread(
                target=self._read_loop,
                args=(self._proc, on_chunk, on_level, on_error),
                daemon=True,
            )
            self._thread.start()
            return True

    def _read_loop(
        self,
        proc: subprocess.Popen,
        on_chunk: Callable[[bytes], None] | None,
        on_level: Callable[[float], None] | None,
        on_error: Callable[[str], None] | None,
    ) -> None:
        chunk_bytes = max(640, (self.sample_rate // 10) * 2)
        got_first = threading.Event()

        def _watchdog():
            if not got_first.wait(self.startup_timeout_s) and not self._stop_ev.is_set():
                try:
                    proc.terminate()
                except Exception:
                    pass
                self.last_error = (
                    f"Mic stream ({self.backend}) did not produce audio within "
                    f"{self.startup_timeout_s:.1f}s — verify mic or type command below."
                )
                self._stop_ev.set()
                if on_error:
                    on_error(self.last_error)

        wd = threading.Thread(target=_watchdog, daemon=True)
        wd.start()
        try:
            stdout = proc.stdout
            if stdout is None:
                return
            while not self._stop_ev.is_set():
                data = stdout.read(chunk_bytes)
                if not data:
                    break
                got_first.set()
                with self._lock:
                    self._pcm_chunks.append(data)
                if on_chunk:
                    on_chunk(data)
                if on_level:
                    on_level(compute_rms_level(data))
            if not got_first.is_set() and not self._stop_ev.is_set() and not self.last_error:
                err_txt = ""
                try:
                    if proc.stderr is not None:
                        err_txt = proc.stderr.read().decode("utf-8", errors="replace").strip().splitlines()[-1]
                except Exception:
                    pass
                self.last_error = f"No mic audio ({err_txt or self.backend}); check mic or type command."
                if on_error:
                    on_error(self.last_error)
        finally:
            got_first.set()
            self.is_recording = False
            if on_level:
                try:
                    on_level(0.0)
                except Exception:
                    pass

    def stop(self) -> bytes:
        """Stop capture cleanly and return complete WAV bytes."""
        # Give wsl-winmm a brief window on very fast taps to deliver its first 50 ms frame
        if self.backend == "wsl-winmm" and self._proc is not None and self._proc.poll() is None:
            t_wait = time.monotonic()
            while (time.monotonic() - t_wait) < 0.25:
                with self._lock:
                    if self._pcm_chunks:
                        break
                time.sleep(0.02)

        self._stop_ev.set()
        proc = self._proc
        sd_s = self._sd_stream
        t = self._thread
        self._proc = None
        self._sd_stream = None
        self._thread = None

        if sd_s is not None:
            try:
                sd_s.stop()
                sd_s.close()
            except Exception:
                pass
        if proc is not None:
            try:
                proc.terminate()
                proc.wait(timeout=0.8)
            except Exception:
                try:
                    proc.kill()
                except Exception:
                    pass
        if t is not None and t.is_alive():
            t.join(timeout=0.7)

        with self._lock:
            self.is_recording = False
            pcm = b"".join(self._pcm_chunks)
            self._pcm_chunks = []
        return pcm16_to_wav(pcm, sample_rate=self.sample_rate, channels=1) if pcm else b""


class AudioPlayer:
    """Non-blocking queued 24 kHz mono PCM16 speaker playback for Live Talk."""

    def __init__(self, sample_rate: int = 24000):
        self.sample_rate = int(sample_rate)
        caps = detect_audio_capabilities()
        self.backend: str = str(caps["play_backend"])
        self._q: queue.Queue[bytes | None] = queue.Queue(maxsize=256)
        self._proc: subprocess.Popen | None = None
        self._thread: threading.Thread | None = None
        self._closed = False

    def _ensure_started(self) -> None:
        if self._closed or self.backend == "none":
            return
        if self._thread is not None and self._thread.is_alive():
            return
        self._thread = threading.Thread(target=self._play_loop, daemon=True)
        self._thread.start()

    def _play_loop(self) -> None:
        cmd: list[str] | None = None
        if self.backend == "wsl-winmm":
            win_py = _find_win_python()
            if win_py:
                cmd = [win_py, "-u", "-c", _WINMM_PLAY_CHILD, str(self.sample_rate)]
        elif self.backend == "paplay":
            cmd = ["paplay", "--raw", f"--rate={self.sample_rate}", "--format=s16le", "--channels=1"]
        elif self.backend == "pw-play":
            cmd = ["pw-play", "--raw", "--rate", str(self.sample_rate), "--format", "s16", "--channels", "1", "-"]
        elif self.backend == "aplay":
            cmd = ["aplay", "-q", "-t", "raw", "-f", "S16_LE", "-r", str(self.sample_rate), "-c", "1"]
        elif self.backend == "libpulse-child":
            cmd = [sys.executable, "-c", _PULSE_PLAY_CHILD, str(self.sample_rate)]

        if self.backend == "sounddevice":
            try:
                import sounddevice as sd
                with sd.RawOutputStream(samplerate=self.sample_rate, channels=1, dtype="int16") as stream:
                    while not self._closed:
                        item = self._q.get()
                        if item is None:
                            break
                        stream.write(item)
                return
            except Exception:
                return

        if not cmd:
            return
        try:
            self._proc = subprocess.Popen(
                cmd, cwd=ai_keys.empty_folder(), stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL
            )
            stdin = self._proc.stdin
            while not self._closed and stdin is not None:
                item = self._q.get()
                if item is None:
                    break
                stdin.write(item)
                stdin.flush()
        except Exception:
            pass
        finally:
            self._terminate_proc()

    def _terminate_proc(self) -> None:
        p = self._proc
        self._proc = None
        if p is not None:
            try:
                if p.stdin:
                    p.stdin.close()
                p.terminate()
                p.wait(timeout=0.4)
            except Exception:
                try:
                    p.kill()
                except Exception:
                    pass

    def feed(self, pcm16: bytes) -> None:
        if self._closed or not pcm16 or self.backend == "none":
            return
        self._ensure_started()
        try:
            self._q.put_nowait(pcm16)
        except queue.Full:
            pass

    def flush(self) -> None:
        while not self._q.empty():
            try:
                self._q.get_nowait()
            except queue.Empty:
                break

    def close(self) -> None:
        self._closed = True
        self.flush()
        try:
            self._q.put_nowait(None)
        except queue.Full:
            pass
        self._terminate_proc()
        if self._thread is not None and self._thread.is_alive():
            self._thread.join(timeout=0.5)
        self._thread = None
