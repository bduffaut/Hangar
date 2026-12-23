#!/usr/bin/env python3
"""Hangar's terminal on this computer (D91).

Keeps one WebSocket open to Hangar. Through it Hangar opens terminals in the browser, each a tmux
session of the person who set this computer up, so work keeps running when a tab closes or a
phone loses signal. It also keeps chosen programs running in their own sessions, such as
`claude remote-control`, and starts them again when they stop. Pictures and files pasted or dropped
in the browser are saved here, in ~/.hangar/files, so a program can open them (D99). Claude Code can
use the same sessions through Hangar, when an admin gave its key that permission (D103).

Runs as that person (the systemd unit's User=), never as root. Standard library only.
"""
import base64
import binascii
import hashlib
import json
import os
import pty
import pwd
import select
import shlex
import signal
import socket
import ssl
import struct
import subprocess
import sys
import termios
import fcntl
import time
import zlib
from datetime import datetime, timezone
from urllib.parse import urlsplit

GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
LINK_PATH = "/api/m/cluster/agent/link"
# Hangar pings every 25 seconds, so this much silence means the connection is gone.
SILENT_SECONDS = 90
KEEP_EVERY = 10
MAX_MESSAGE = 1024 * 1024
# A kept program that stops this soon after starting, this many times in a row, is failing.
QUICK_SECONDS = 60
QUICK_TIMES = 3
FAILING_WAIT = 300
SESSION_NAME = "abcdefghijklmnopqrstuvwxyz0123456789-"
# What this agent can do beyond carrying keys and output, so an older one is not asked for it.
FEATURES = ["files", "scroll", "control", "history"]
MAX_FILE = 25 * 1024 * 1024
# Pasted files are for a program to pick up now, not for keeping.
FILE_DAYS = 30
FILE_NAME = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789._-"
MAX_SCROLL = 200
# A session's history goes to the browser in one message, so scrolling happens there (D106).
MAX_HISTORY_LINES = 5000
MAX_HISTORY_BYTES = 700_000
# What one answer about a session's screen may hold; Hangar takes messages of up to 1 MB.
MAX_SCREEN_LINES = 1000
MAX_SCREEN_CHARS = 100_000
MAX_TYPED = 8000
KEYS = {
    "Enter", "Escape", "Tab", "BTab", "Space", "BSpace", "Up", "Down", "Left", "Right", "Home", "End",
    "PageUp", "PageDown", "C-a", "C-c", "C-d", "C-e", "C-l", "C-r", "C-u", "C-z",
}
SHELLS = {"bash", "zsh", "fish", "sh", "dash", "ksh", "tmux", "login"}


class Closed(Exception):
    """Hangar closed the connection."""


# ---- WebSocket frames (RFC 6455). A client masks what it sends; a server never does. ----


def encode(opcode, payload, mask=True):
    length = len(payload)
    head = bytes([0x80 | opcode])
    bit = 0x80 if mask else 0
    if length < 126:
        head += bytes([bit | length])
    elif length < 65536:
        head += bytes([bit | 126]) + struct.pack(">H", length)
    else:
        head += bytes([bit | 127]) + struct.pack(">Q", length)
    if not mask:
        return head + payload
    key = os.urandom(4)
    return head + key + bytes(b ^ key[i & 3] for i, b in enumerate(payload))


def decode(buffer):
    """One whole frame from the front of buffer: (fin, opcode, payload, rest), or None for more."""
    if len(buffer) < 2:
        return None
    fin, opcode = buffer[0] & 0x80, buffer[0] & 0x0F
    masked, length, offset = buffer[1] & 0x80, buffer[1] & 0x7F, 2
    if length == 126:
        if len(buffer) < 4:
            return None
        length, offset = struct.unpack(">H", buffer[2:4])[0], 4
    elif length == 127:
        if len(buffer) < 10:
            return None
        length, offset = struct.unpack(">Q", buffer[2:10])[0], 10
    if length > MAX_MESSAGE:
        raise ConnectionError("Hangar sent a message that is too large")
    key = b""
    if masked:
        key, offset = buffer[offset : offset + 4], offset + 4
    if len(buffer) < offset + length:
        return None
    payload = buffer[offset : offset + length]
    if masked:
        payload = bytes(b ^ key[i & 3] for i, b in enumerate(payload))
    return bool(fin), opcode, payload, buffer[offset + length :]


class Link:
    """The WebSocket to Hangar."""

    def __init__(self, sock, buffered=b""):
        self.sock = sock
        self.buffer = buffered
        self.parts = []
        self.heard = time.monotonic()

    @classmethod
    def connect(cls, url, key, timeout=15):
        parts = urlsplit(url)
        secure = parts.scheme == "https"
        port = parts.port or (443 if secure else 80)
        sock = socket.create_connection((parts.hostname, port), timeout=timeout)
        if secure:
            sock = ssl.create_default_context().wrap_socket(sock, server_hostname=parts.hostname)
        nonce = base64.b64encode(os.urandom(16)).decode()
        sock.sendall(
            (
                f"GET {LINK_PATH} HTTP/1.1\r\nHost: {parts.netloc}\r\nUpgrade: websocket\r\n"
                f"Connection: Upgrade\r\nSec-WebSocket-Key: {nonce}\r\nSec-WebSocket-Version: 13\r\n"
                f"Authorization: Bearer {key}\r\nOrigin: {url}\r\nUser-Agent: hangar-terminal\r\n\r\n"
            ).encode()
        )
        head = b""
        while b"\r\n\r\n" not in head:
            chunk = sock.recv(4096)
            if not chunk or len(head) > 65536:
                raise ConnectionError("Hangar closed the connection before answering")
            head += chunk
        head, rest = head.split(b"\r\n\r\n", 1)
        lines = head.decode("latin-1").split("\r\n")
        if lines[0].split(" ")[1:2] != ["101"]:
            raise ConnectionError("Hangar answered: " + lines[0])
        headers = {
            name.strip().lower(): value.strip()
            for name, value in (line.split(":", 1) for line in lines[1:] if ":" in line)
        }
        expected = base64.b64encode(hashlib.sha1((nonce + GUID).encode()).digest()).decode()
        if headers.get("sec-websocket-accept") != expected:
            raise ConnectionError("Hangar's answer did not match")
        sock.settimeout(SILENT_SECONDS)
        return cls(sock, rest)

    def fileno(self):
        return self.sock.fileno()

    def send(self, opcode, payload):
        self.sock.sendall(encode(opcode, payload))

    def send_json(self, message):
        self.send(1, json.dumps(message).encode())

    def close(self):
        try:
            self.send(8, struct.pack(">H", 1000))
        except OSError:
            pass
        self.sock.close()

    def read(self):
        """Reads what has arrived and returns whole messages as (binary, payload)."""
        chunk = self.sock.recv(65536)
        if not chunk:
            raise Closed()
        self.heard = time.monotonic()
        self.buffer += chunk
        # TLS may already hold more than select saw.
        while isinstance(self.sock, ssl.SSLSocket) and self.sock.pending():
            self.buffer += self.sock.recv(65536)
        messages = []
        while True:
            frame = decode(self.buffer)
            if frame is None:
                return messages
            fin, opcode, payload, self.buffer = frame
            if opcode == 9:
                self.send(10, payload)
            elif opcode == 8:
                raise Closed()
            elif opcode in (0, 1, 2):
                if opcode:
                    self.parts = [(opcode == 2, payload)]
                elif self.parts:
                    self.parts.append((self.parts[0][0], payload))
                if fin and self.parts:
                    messages.append((self.parts[0][0], b"".join(p for _, p in self.parts)))
                    self.parts = []


# ---- Terminals ----


def user_env():
    """The environment a terminal starts with: this person's, with the usual places for tools."""
    me = pwd.getpwuid(os.getuid())
    home = me.pw_dir
    extra = [os.path.join(home, p) for p in (".local/bin", "bin", ".npm-global/bin")]
    path = os.environ.get("PATH", "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin")
    return {
        "HOME": home,
        "USER": me.pw_name,
        "LOGNAME": me.pw_name,
        "SHELL": me.pw_shell or "/bin/bash",
        "PATH": ":".join(extra + [path]),
        "TERM": "xterm-256color",
        "COLORTERM": "truecolor",
        "LANG": os.environ.get("LANG", "C.UTF-8"),
    }


def terminal_command(session):
    """What a terminal runs. TERMINAL_COMMAND replaces tmux, for tests."""
    override = os.environ.get("TERMINAL_COMMAND")
    if override:
        return shlex.split(override)
    # set-clipboard on passes a program's copy (OSC 52, as from tmux copy mode or Claude Code's
    # /copy) out to the browser, which puts it on the clipboard. It is a server option, so it also
    # reaches sessions that were already running.
    #
    # Hangar's tabs say what tmux's own bar would, so the bar shows only when someone has opened more
    # windows inside tmux.
    return [
        "tmux", "new-session", "-A", "-s", session,
        ";", "set-option", "-s", "set-clipboard", "on",
        ";", "if-shell", "-F", "#{==:#{session_windows},1}", "set-option status off", "set-option -u status",
    ]


def set_size(fd, cols, rows):
    fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", rows, cols, 0, 0))


class Upload:
    """A file on its way from the browser. It gets its name only once it is whole."""

    def __init__(self, name, size, folder=None, now=None):
        if not 0 < size <= MAX_FILE:
            raise ValueError("That file is too large.")
        folder = folder or os.path.join(user_env()["HOME"], ".hangar", "files")
        os.makedirs(folder, mode=0o700, exist_ok=True)
        clean_files(folder)
        # Letters, digits, dots and dashes only, so the path needs no quoting wherever it is typed.
        # The ending stays whatever the name, since programs go by it.
        stem, ending = os.path.splitext(name)
        plain = lambda text: "".join(c if c in FILE_NAME else "-" for c in text)
        safe = (plain(stem)[-60:].lstrip(".-") or "file") + plain(ending)[:12]
        stamp = time.strftime("%Y%m%d-%H%M%S", time.localtime(now))
        self.path = os.path.join(folder, f"{stamp}-{os.urandom(2).hex()}-{safe}")
        self.part = self.path + ".part"
        self.size, self.received = size, 0
        self.file = os.fdopen(os.open(self.part, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "wb")

    def write(self, data):
        """Adds a piece. True once the whole file is there."""
        if self.received + len(data) > self.size:
            raise ValueError("More arrived than the file's size.")
        self.file.write(data)
        self.received += len(data)
        if self.received < self.size:
            return False
        self.file.close()
        os.rename(self.part, self.path)
        return True

    def cancel(self):
        self.file.close()
        try:
            os.unlink(self.part)
        except OSError:
            pass


def clean_files(folder, now=None):
    """Removes what was pasted more than FILE_DAYS ago."""
    before = (time.time() if now is None else now) - FILE_DAYS * 86400
    for name in os.listdir(folder):
        path = os.path.join(folder, name)
        try:
            if os.path.isfile(path) and os.path.getmtime(path) < before:
                os.unlink(path)
        except OSError:
            pass


def scroll_command(session, lines):
    """tmux's words for the mouse wheel: up into the session's history, down out of it again.

    A full-screen program without the mouse (less, vim) gets arrow keys, as in any terminal.
    Negative is up. copy-mode -e leaves by itself at the bottom.
    """
    pane, count = f"={session}:", min(abs(lines), MAX_SCROLL)
    if lines < 0:
        return [
            "if-shell", "-F", "-t", pane, "#{&&:#{alternate_on},#{!=:#{pane_in_mode},1}}",
            f"send-keys -t {pane} -N {count} Up",
            f"copy-mode -e -t {pane} ; send-keys -t {pane} -X -N {count} scroll-up",
        ]
    return [
        "if-shell", "-F", "-t", pane, "#{pane_in_mode}",
        f"send-keys -t {pane} -X -N {count} scroll-down",
        f"if-shell -F -t {pane} '#{{alternate_on}}' 'send-keys -t {pane} -N {count} Down'",
    ]


def history(session, lines):
    """What the session printed, with its colors, down to the bottom of the screen, for the browser to
    scroll through by itself. `own` says to scroll here instead: a full-screen program, someone in
    tmux's own copy mode, or a split window, where one pane's lines are not what is on screen.
    """
    pane = f"={session}:"
    fields = ("alternate_on", "pane_in_mode", "window_panes", "session_windows")
    told = (tmux("display-message", "-p", "-t", pane, " ".join("#{%s}" % f for f in fields)) or "").split()
    if told != ["0", "0", "1", "1"]:
        return {"own": True}
    lines = max(0, min(lines, MAX_HISTORY_LINES))
    while lines:
        text = tmux("capture-pane", "-p", "-e", "-t", pane, "-S", str(-lines))
        if text is None:
            break
        data = base64.b64encode(zlib.compress(text.encode("utf-8", "replace"))).decode()
        if len(data) <= MAX_HISTORY_BYTES:
            return {"own": False, "data": data}
        lines //= 2
    return {"own": False}


class Channel:
    def __init__(self, number, session, cols, rows):
        self.number = number
        self.session = session
        self.paused = False
        self.scrolled = False
        self.uploads = {}
        env = user_env()
        pid, fd = pty.fork()
        if pid == 0:
            try:
                os.chdir(env["HOME"])
                command = terminal_command(session)
                os.execvpe(command[0], command, env)
            finally:
                os._exit(127)
        self.pid, self.fd = pid, fd
        set_size(fd, cols, rows)

    def write(self, data):
        if self.scrolled:
            # Typing goes to the program, not to the history: back to the bottom first.
            self.scrolled = False
            pane = f"={self.session}:"
            tmux("if-shell", "-F", "-t", pane, "#{pane_in_mode}", f"send-keys -t {pane} -X cancel")
        while data:
            data = data[os.write(self.fd, data) :]

    def scroll(self, lines):
        if lines:
            self.scrolled = self.scrolled or lines < 0
            tmux(*scroll_command(self.session, lines))

    def close(self):
        for upload in self.uploads.values():
            upload.cancel()
        self.uploads.clear()
        try:
            os.close(self.fd)
        except OSError:
            pass
        try:
            # tmux detaches on a hang-up and leaves the session running.
            os.kill(self.pid, signal.SIGHUP)
        except OSError:
            pass


def tmux(*args):
    try:
        done = subprocess.run(["tmux", *args], capture_output=True, text=True, timeout=10, env=user_env())
    except (OSError, subprocess.TimeoutExpired):
        return None
    return done.stdout if done.returncode == 0 else None


def list_sessions():
    listed = tmux(
        "list-sessions",
        "-F",
        "#{session_name}\t#{session_attached}\t#{session_created}\t#{pane_current_command}",
    )
    sessions = []
    for line in (listed or "").splitlines():
        name, attached, created, program = (line.split("\t") + ["", "", "", ""])[:4]
        if not name or any(c not in SESSION_NAME for c in name) or len(name) > 31:
            continue
        when = None
        if created.isdigit():
            when = datetime.fromtimestamp(int(created), timezone.utc).isoformat().replace("+00:00", "Z")
        # What runs in it, so nobody ends a session without knowing. Null is a shell at its prompt.
        running = None if not program or program.lstrip("-") in SHELLS else program[:40]
        sessions.append({"name": name, "attached": int(attached or 0), "createdAt": when, "running": running})
    return sessions


class Refused(Exception):
    """Why something asked of a session was not done, in words for the person asking."""


def at_prompt(pid, program):
    """Whether a pane is a shell waiting for a command, so typing one runs it and nothing else.

    tmux names the program in front, but a script and a kept program are shells too. A shell at its
    prompt is itself in front, and was not started with a command to run (-c).
    """
    if program.lstrip("-") not in SHELLS:
        return False
    try:
        with open(f"/proc/{int(pid)}/stat") as file:
            group, _, _, front = file.read().rsplit(")", 1)[1].split()[2:6]
        with open(f"/proc/{int(pid)}/cmdline") as file:
            words = file.read().split("\0")[1:]
    except (OSError, ValueError, IndexError):
        return False
    return group == front and not any(w[:1] == "-" and w[:2] != "--" and "c" in w for w in words)


def look(session):
    """How a session is now, or None when there is no such session."""
    fields = ("pane_pid", "history_size", "history_limit", "cursor_y", "pane_in_mode", "pane_current_command", "pane_current_path")
    told = tmux("display-message", "-p", "-t", f"={session}:", "\t".join("#{%s}" % f for f in fields))
    parts = (told or "").rstrip("\n").split("\t")
    if len(parts) != len(fields) or not parts[0].isdigit():
        return None
    pid, history, limit, cursor, mode, program, folder = parts
    return {
        "history": int(history), "limit": int(limit), "line": int(history) + int(cursor), "scrolled": mode != "0",
        "program": program[:40], "folder": folder[:300], "prompt": at_prompt(pid, program),
    }


def control(message):
    """One step in a session for Claude Code (D103). Each is quick: Hangar does the waiting."""
    session, do = message.get("session"), message.get("do")
    if not isinstance(session, str) or not 0 < len(session) <= 31 or any(c not in SESSION_NAME for c in session):
        raise Refused("That session name is not allowed.")
    now = look(session)
    if do == "open":
        if now:
            return {"made": False, "program": now["program"], "prompt": now["prompt"], "folder": now["folder"]}
        folder = os.path.expanduser(str(message.get("folder") or "~").replace("~", user_env()["HOME"], 1))
        if not os.path.isdir(folder):
            raise Refused("There is no such folder on this computer.")
        if tmux("new-session", "-d", "-s", session, "-x", "160", "-y", "50", "-c", folder) is None:
            raise Refused("The session could not be started.")
        return {"made": True, "program": "", "prompt": False, "folder": folder[:300]}
    if not now:
        raise Refused(f"There is no session called {session} on this computer.")
    pane = f"={session}:"
    if do == "read":
        lines = max(1, min(int(message.get("lines") or 50), MAX_SCREEN_LINES))
        since = message.get("since")
        # Lines are counted from the top of the history, which only holds while none were dropped.
        counted = isinstance(since, int) and now["history"] < now["limit"] * 0.85 and since <= now["line"]
        start = since - now["history"] if counted else now["line"] - now["history"] + 1 - lines
        text = tmux("capture-pane", "-p", "-J", "-t", pane, "-S", str(start))
        if text is None:
            raise Refused("The screen could not be read.")
        # -J puts wrapped lines back together, and pads every line with spaces.
        rows = [row.rstrip() for row in text.rstrip().split("\n")]
        newest = "\n".join(rows[-lines:])[-MAX_SCREEN_CHARS:]
        return {"text": newest, "program": now["program"], "prompt": now["prompt"], "folder": now["folder"]}
    if do not in ("run", "keys"):
        raise Refused("This computer does not know how to do that.")
    text, keys = str(message.get("text") or ""), message.get("keys") or []
    if len(text) > MAX_TYPED or not isinstance(keys, list) or len(keys) > 20 or any(k not in KEYS for k in keys):
        raise Refused("That cannot be typed.")
    if do == "run":
        if not now["prompt"]:
            raise Refused(f"{session} is busy with {now['program']}, so nothing was typed.")
        if not text.strip() or "\n" in text or "\r" in text:
            raise Refused("Give one command, on one line.")
        keys = ["Enter"]
    if now["scrolled"]:
        tmux("send-keys", "-t", pane, "-X", "cancel")
    # -l types the text as it is, so a word like Enter in it is not taken for the key.
    if text and tmux("send-keys", "-t", pane, "-l", "--", text) is None:
        raise Refused("It could not be typed.")
    if keys and tmux("send-keys", "-t", pane, *keys) is None:
        raise Refused("The keys could not be pressed.")
    return {"line": now["line"]}


def kept_command(entry):
    """The kept program, run by a login shell so it finds what ~/.profile adds to PATH."""
    shell = user_env()["SHELL"]
    note = f"[Hangar] {entry['name']} stopped. Hangar starts it again shortly."
    # On a line of its own, so a command may end in & or a comment.
    script = f"{entry['command']}\necho; echo {shlex.quote(note)}; sleep 15"
    return f"{shlex.quote(shell)} -lc {shlex.quote(script)}"


class Keeper:
    """Keeps the programs Hangar lists running, each in its own tmux session."""

    def __init__(self):
        self.entries = []
        self.status = {}

    def set(self, entries):
        self.entries = [e for e in entries if isinstance(e, dict) and e.get("name") and e.get("command")]

    def stop(self, names):
        """Ends programs that were being kept, for when the terminal is switched off."""
        for name in names:
            if isinstance(name, str) and name and all(c in SESSION_NAME for c in name):
                tmux("kill-session", "-t", "=" + name)
                self.status.pop(name, None)

    def tick(self, now=None, running=None):
        now = time.monotonic() if now is None else now
        names = {s["name"] for s in (list_sessions() if running is None else running)}
        for entry in self.entries:
            name = entry["name"]
            state = self.status.setdefault(
                name, {"state": "starting", "restarts": 0, "startedAt": None, "since": None, "quick": 0, "wait": 0}
            )
            if name in names:
                if state["state"] != "failing" or now - (state["since"] or now) > QUICK_SECONDS:
                    state["state"] = "running"
                continue
            if state["since"] is not None:
                state["quick"] = state["quick"] + 1 if now - state["since"] < QUICK_SECONDS else 0
                if state["quick"] >= QUICK_TIMES:
                    state["state"], state["wait"], state["quick"] = "failing", now + FAILING_WAIT, 0
            if now < state["wait"]:
                continue
            folder = os.path.expanduser(entry.get("folder") or "~")
            if not os.path.isdir(folder):
                state["state"] = "failing"
                continue
            started = tmux("new-session", "-d", "-s", name, "-c", folder, kept_command(entry))
            if started is None:
                state["state"] = "failing"
                continue
            if state["since"] is not None:
                state["restarts"] += 1
            state["since"] = now
            state["startedAt"] = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
            if state["state"] != "failing":
                state["state"] = "starting"

    def report(self):
        return [
            {"name": e["name"], **{k: self.status[e["name"]][k] for k in ("state", "restarts", "startedAt")}}
            for e in self.entries
            if e["name"] in self.status
        ]


class Agent:
    def __init__(self, link):
        self.link = link
        self.channels = {}
        self.keeper = Keeper()
        self.next_keep = 0.0

    def report(self):
        self.link.send_json(
            {
                "type": "sessions",
                "sessions": list_sessions(),
                "kept": self.keeper.report(),
                "features": FEATURES,
            }
        )

    def receive_file(self, channel, message):
        """A pasted file, in pieces. Each answer lets the browser send more; the last has the path."""
        number = message.get("id")
        answer = {"type": "file", "channel": channel.number, "id": number}
        upload = None
        try:
            if message.get("type") == "file-start":
                upload = channel.uploads[number] = Upload(str(message["name"]), int(message["size"]))
            else:
                upload = channel.uploads.get(number)
                if upload is None:
                    return
                if upload.write(base64.b64decode(message["data"], validate=True)):
                    del channel.uploads[number]
                    answer["path"] = upload.path
            answer["received"] = upload.received
        except (OSError, KeyError, ValueError, TypeError, binascii.Error) as error:
            if channel.uploads.pop(number, None):
                upload.cancel()
            # An OSError's own words, like "No space left on device", without the path.
            words = (error.strerror if isinstance(error, OSError) else None) or str(error)
            answer["error"] = words[:100]
        self.link.send_json(answer)

    def handle(self, binary, payload):
        if binary:
            if len(payload) >= 2:
                channel = self.channels.get(struct.unpack(">H", payload[:2])[0])
                if channel:
                    try:
                        channel.write(payload[2:])
                    except OSError:
                        self.end(channel)
            return
        try:
            message = json.loads(payload)
        except ValueError:
            return
        if not isinstance(message, dict):
            return
        kind = message.get("type")
        number = message.get("channel")
        channel = self.channels.get(number)
        if kind == "kept":
            self.keeper.set(message.get("kept") or [])
            self.keeper.stop(message.get("stop") or [])
            self.next_keep = 0.0
        elif kind == "open" and isinstance(number, int) and number not in self.channels:
            session = str(message.get("session") or "main")
            if any(c not in SESSION_NAME for c in session) or len(session) > 31:
                self.link.send_json({"type": "closed", "channel": number, "reason": "That session name is not allowed."})
                return
            try:
                self.channels[number] = Channel(number, session, int(message["cols"]), int(message["rows"]))
                # A new session shows up as a tab at once, not at the next report.
                self.next_keep = min(self.next_keep, time.monotonic() + 0.5)
            except (OSError, KeyError, ValueError, TypeError, struct.error) as error:
                self.link.send_json({"type": "closed", "channel": number, "reason": f"Could not start: {error}"[:100]})
        elif kind == "resize" and channel:
            try:
                set_size(channel.fd, int(message["cols"]), int(message["rows"]))
            except (OSError, KeyError, ValueError, TypeError, struct.error):
                pass
        elif kind == "scroll" and channel and isinstance(message.get("lines"), int):
            channel.scroll(message["lines"])
        elif kind == "history" and channel and isinstance(message.get("lines"), int):
            answer = {"type": "history", "channel": number}
            answer.update(history(channel.session, message["lines"]))
            self.link.send_json(answer)
        elif kind in ("file-start", "file-data") and channel:
            self.receive_file(channel, message)
        elif kind == "close" and channel:
            del self.channels[number]
            channel.close()
        elif kind == "pause" and channel:
            channel.paused = True
        elif kind == "resume" and channel:
            channel.paused = False
        elif kind == "control":
            answer = {"type": "control", "id": message.get("id")}
            try:
                answer.update(control(message))
            except Refused as error:
                answer["error"] = str(error)
            except (TypeError, ValueError):
                answer["error"] = "This computer could not read that."
            self.link.send_json(answer)
            if answer.get("made"):
                self.next_keep = min(self.next_keep, time.monotonic() + 0.5)
        elif kind == "end":
            session = str(message.get("session") or "")
            if session and all(c in SESSION_NAME for c in session):
                tmux("kill-session", "-t", "=" + session)
                self.report()

    def end(self, channel, reason="The session ended."):
        if self.channels.pop(channel.number, None) is not None:
            channel.close()
            self.link.send_json({"type": "closed", "channel": channel.number, "reason": reason})

    def reap(self):
        while True:
            try:
                pid, _ = os.waitpid(-1, os.WNOHANG)
            except ChildProcessError:
                return
            if not pid:
                return

    def run(self):
        while True:
            now = time.monotonic()
            if now >= self.next_keep:
                self.keeper.tick()
                self.report()
                self.next_keep = now + KEEP_EVERY
            if now - self.link.heard > SILENT_SECONDS:
                raise Closed()
            readers = [self.link] + [c.fd for c in self.channels.values() if not c.paused]
            ready, _, _ = select.select(readers, [], [], max(0.1, self.next_keep - now))
            for source in ready:
                if source is self.link:
                    for binary, payload in self.link.read():
                        self.handle(binary, payload)
                    continue
                channel = next((c for c in self.channels.values() if c.fd == source), None)
                if not channel:
                    continue
                try:
                    data = os.read(channel.fd, 65536)
                except OSError:
                    data = b""
                if data:
                    self.link.send(2, struct.pack(">H", channel.number) + data)
                else:
                    self.end(channel)
                    self.report()
            self.reap()

    def close(self):
        for channel in list(self.channels.values()):
            channel.close()
        self.channels.clear()
        self.link.close()


def main():
    url = os.environ["HANGAR_URL"].rstrip("/")
    key = os.environ["HANGAR_KEY"]
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
    wait = 1
    while True:
        agent = None
        try:
            agent = Agent(Link.connect(url, key))
            print("Connected to Hangar.", flush=True)
            wait = 1
            agent.run()
        except (OSError, ConnectionError, Closed) as error:
            print("Not connected to Hangar:", error or "closed", flush=True)
        finally:
            if agent:
                agent.close()
        time.sleep(wait)
        wait = min(wait * 2, 30)


if __name__ == "__main__":
    main()
