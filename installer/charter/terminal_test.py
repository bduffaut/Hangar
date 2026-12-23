"""Run with: python3 -I installer/charter/terminal_test.py"""
import base64
import hashlib
import json
import os
import shutil
import socket
import struct
import sys
import tempfile
import threading
import time
import unittest
import zlib
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import terminal  # noqa: E402


class Frames(unittest.TestCase):
    def test_round_trip_at_every_length_form(self):
        for size in (0, 5, 125, 126, 300, 65535, 70000):
            payload = os.urandom(size)
            for mask in (True, False):
                fin, opcode, back, rest = terminal.decode(terminal.encode(2, payload, mask) + b"x")
                self.assertTrue(fin)
                self.assertEqual(opcode, 2)
                self.assertEqual(back, payload)
                self.assertEqual(rest, b"x")

    def test_partial_frame_waits_for_more(self):
        whole = terminal.encode(1, b"hello there")
        self.assertIsNone(terminal.decode(whole[:5]))

    def test_oversized_frame_is_refused(self):
        head = bytes([0x82, 127]) + struct.pack(">Q", terminal.MAX_MESSAGE + 1)
        with self.assertRaises(ConnectionError):
            terminal.decode(head)


class Keeper(unittest.TestCase):
    def setUp(self):
        self.started = []
        patcher = mock.patch.object(terminal, "tmux", side_effect=lambda *a: self.started.append(a) or "")
        patcher.start()
        self.addCleanup(patcher.stop)
        self.keeper = terminal.Keeper()
        self.keeper.set([{"name": "claude", "folder": "~", "command": "claude remote-control"}, {"bad": 1}])

    def test_ends_what_it_is_told_to_stop(self):
        self.keeper.set([])
        self.keeper.stop(["claude", "bad name;", 7])
        self.assertEqual(self.started, [("kill-session", "-t", "=claude")])

    def test_starts_what_is_missing_and_leaves_what_runs(self):
        self.keeper.tick(now=0, running=[])
        self.assertEqual(len(self.started), 1)
        self.assertEqual(self.started[0][:4], ("new-session", "-d", "-s", "claude"))
        self.keeper.tick(now=10, running=[{"name": "claude"}])
        self.assertEqual(len(self.started), 1)
        self.assertEqual(self.keeper.report()[0]["state"], "running")

    def test_restarts_and_counts(self):
        self.keeper.tick(now=0, running=[])
        self.keeper.tick(now=500, running=[])
        self.assertEqual(self.keeper.report()[0]["restarts"], 1)

    def test_a_program_that_keeps_dying_backs_off(self):
        for now in (0, 10, 20, 30):
            self.keeper.tick(now=now, running=[])
        report = self.keeper.report()[0]
        self.assertEqual(report["state"], "failing")
        count = len(self.started)
        self.keeper.tick(now=40, running=[])
        self.assertEqual(len(self.started), count)
        self.keeper.tick(now=40 + terminal.FAILING_WAIT, running=[])
        self.assertEqual(len(self.started), count + 1)

    def test_missing_folder_is_failing(self):
        self.keeper.set([{"name": "x", "folder": "/no/such/folder", "command": "true"}])
        self.keeper.tick(now=0, running=[])
        self.assertEqual(self.started, [])
        self.assertEqual(self.keeper.report()[0]["state"], "failing")

    def test_command_runs_in_a_login_shell_and_pauses_after(self):
        line = terminal.kept_command({"name": "claude", "command": "claude remote-control"})
        self.assertIn("-lc", line)
        self.assertIn("sleep 15", line)


class Files(unittest.TestCase):
    def setUp(self):
        made = tempfile.TemporaryDirectory()
        self.addCleanup(made.cleanup)
        self.folder = os.path.join(made.name, "files")

    def test_a_file_appears_only_when_whole_and_private(self):
        upload = terminal.Upload("shot.png", 6, self.folder)
        self.assertFalse(upload.write(b"abc"))
        self.assertFalse(os.path.exists(upload.path))
        self.assertTrue(upload.write(b"def"))
        with open(upload.path, "rb") as f:
            self.assertEqual(f.read(), b"abcdef")
        self.assertEqual(os.stat(upload.path).st_mode & 0o777, 0o600)
        self.assertEqual(os.stat(self.folder).st_mode & 0o777, 0o700)
        self.assertEqual(os.listdir(self.folder), [os.path.basename(upload.path)])

    def test_a_name_cannot_leave_the_folder_or_need_quoting(self):
        for name in ("../../etc/passwd", "a b$(rm -rf ~).png", "..", "-rf", "x" * 500 + ".png", "\n;ls", "é.png"):
            upload = terminal.Upload(name, 1, self.folder)
            self.addCleanup(upload.cancel)
            self.assertEqual(os.path.dirname(upload.path), self.folder)
            self.assertRegex(os.path.basename(upload.path), r"^[0-9]{8}-[0-9]{6}-[0-9a-f]{4}-[A-Za-z0-9_][A-Za-z0-9._-]*$")
            self.assertEqual(upload.path.endswith(".png"), name.endswith(".png"))

    def test_too_much_is_refused(self):
        with self.assertRaises(ValueError):
            terminal.Upload("a", terminal.MAX_FILE + 1, self.folder)
        upload = terminal.Upload("a", 2, self.folder)
        with self.assertRaises(ValueError):
            upload.write(b"abc")
        upload.cancel()
        self.assertEqual(os.listdir(self.folder), [])

    def test_old_files_go(self):
        upload = terminal.Upload("a", 1, self.folder)
        upload.write(b"a")
        terminal.clean_files(self.folder)
        self.assertEqual(len(os.listdir(self.folder)), 1)
        terminal.clean_files(self.folder, now=time.time() + (terminal.FILE_DAYS + 1) * 86400)
        self.assertEqual(os.listdir(self.folder), [])


class Sessions(unittest.TestCase):
    def test_says_what_runs_but_not_a_bare_shell(self):
        listed = "main\t1\t1700000000\tclaude\nshell-2\t0\t1700000000\t-bash\nold\t0\t1700000000\n"
        with mock.patch.object(terminal, "tmux", return_value=listed):
            self.assertEqual([s["running"] for s in terminal.list_sessions()], ["claude", None, None])


@unittest.skipUnless(shutil.which("tmux"), "needs tmux")
class Control(unittest.TestCase):
    """The steps Claude Code takes in a session, in a real tmux of the test's own."""

    def setUp(self):
        self.home = tempfile.mkdtemp()
        env = {**terminal.user_env(), "HOME": self.home, "TMUX_TMPDIR": self.home, "SHELL": "/bin/bash"}
        patcher = mock.patch.object(terminal, "user_env", return_value=env)
        patcher.start()
        self.addCleanup(shutil.rmtree, self.home, True)
        self.addCleanup(patcher.stop)
        self.addCleanup(terminal.tmux, "kill-server")

    def do(self, do, **more):
        return terminal.control({"do": do, "session": "work", **more})

    def until(self, ready, seconds=10, **more):
        end = time.monotonic() + seconds
        while time.monotonic() < end:
            seen = self.do("read", **more)
            if ready(seen):
                return seen
            time.sleep(0.05)
        raise AssertionError(f"never happened: {seen}")

    def refused(self, *args, **more):
        with self.assertRaises(terminal.Refused) as caught:
            self.do(*args, **more)
        return str(caught.exception)

    def open(self):
        self.assertTrue(self.do("open")["made"])
        self.until(lambda s: s["prompt"] and s["text"].strip())

    def test_runs_a_command_and_reads_only_what_it_printed(self):
        self.open()
        self.assertFalse(self.do("open")["made"])
        self.do("run", text="echo earlier")
        self.until(lambda s: s["prompt"] and s["text"].count("earlier") >= 2)
        line = self.do("run", text="seq 1 200; echo Enter")["line"]
        seen = self.until(lambda s: s["prompt"] and "\n200\nEnter" in s["text"], since=line, lines=1000)
        self.assertNotIn("earlier", seen["text"])
        self.assertIn("\n1\n2\n", seen["text"])
        self.assertEqual(self.do("read", lines=3)["text"].count("\n"), 2)

    def test_never_types_a_command_into_a_program(self):
        self.open()
        self.do("run", text="cat")
        self.until(lambda s: s["program"] == "cat")
        self.assertIn("busy with cat", self.refused("run", text="rm -rf x"))
        self.do("keys", text="hello", keys=["Enter"])
        self.until(lambda s: s["text"].count("hello") == 2)
        self.do("keys", keys=["C-c"])
        self.until(lambda s: s["prompt"])

    def test_a_script_and_a_kept_program_are_not_a_prompt(self):
        self.open()
        with open(os.path.join(self.home, "slow.sh"), "w") as file:
            file.write("read x\n")
        self.do("run", text="bash ~/slow.sh")
        self.until(lambda s: not s["prompt"])
        time.sleep(0.3)
        self.assertIn("busy", self.refused("run", text="ls"))
        terminal.tmux("new-session", "-d", "-s", "kept", terminal.kept_command({"name": "kept", "command": "read x"}))
        time.sleep(0.5)
        self.assertFalse(terminal.look("kept")["prompt"])

    def test_hands_over_the_history_with_its_colors(self):
        self.open()
        self.do("run", text="seq 1 300; printf '\\033[31mred\\033[0m\\n'")
        self.until(lambda s: s["prompt"] and "red" in s["text"].split("\n"))
        answer = terminal.history("work", 5000)
        self.assertFalse(answer["own"])
        text = zlib.decompress(base64.b64decode(answer["data"])).decode()
        self.assertIn("\n1\n2\n3\n", text)
        self.assertIn("\x1b[31mred", text)
        self.assertEqual(terminal.history("work", 0), {"own": False})
        with mock.patch.object(terminal, "MAX_HISTORY_BYTES", len(answer["data"]) - 1):
            less = zlib.decompress(base64.b64decode(terminal.history("work", 5000)["data"])).decode()
            self.assertTrue(text.endswith(less[-200:]))

    def test_leaves_scrolling_to_a_full_screen_program(self):
        self.open()
        self.do("run", text="printf '\\033[?1049h'; sleep 30")
        self.until(lambda s: s["program"] == "sleep")
        self.assertEqual(terminal.history("work", 5000), {"own": True})
        self.assertEqual(terminal.history("nothing", 5000), {"own": True})

    def test_refuses_what_it_should(self):
        self.assertIn("no session", self.refused("read"))
        self.assertIn("folder", self.refused("open", folder="/not/there"))
        self.open()
        self.assertIn("one line", self.refused("run", text="ls\nrm x"))
        self.assertIn("cannot be typed", self.refused("keys", keys=["F1; kill-server"]))
        self.assertIn("not know", self.refused("erase"))
        for name in ("a:b", "", "x" * 40, None, "=work"):
            with self.assertRaises(terminal.Refused):
                terminal.control({"do": "read", "session": name})


class FakeHangar:
    """The server end of the link, enough for one agent."""

    def __init__(self):
        self.listener = socket.socket()
        self.listener.bind(("127.0.0.1", 0))
        self.listener.listen(1)
        self.url = "http://127.0.0.1:%d" % self.listener.getsockname()[1]
        self.headers = {}
        self.conn = None
        self.buffer = b""
        threading.Thread(target=self.accept, daemon=True).start()

    def accept(self):
        conn, _ = self.listener.accept()
        request = b""
        while b"\r\n\r\n" not in request:
            request += conn.recv(4096)
        for line in request.decode().split("\r\n")[1:]:
            if ":" in line:
                name, value = line.split(":", 1)
                self.headers[name.lower()] = value.strip()
        accept = base64.b64encode(
            hashlib.sha1((self.headers["sec-websocket-key"] + terminal.GUID).encode()).digest()
        ).decode()
        conn.sendall(
            ("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
             f"Sec-WebSocket-Accept: {accept}\r\n\r\n").encode()
        )
        conn.settimeout(10)
        self.conn = conn

    def close(self):
        if self.conn:
            self.conn.close()
        self.listener.close()

    def send(self, opcode, payload):
        self.conn.sendall(terminal.encode(opcode, payload, mask=False))

    def send_json(self, message):
        self.send(1, json.dumps(message).encode())

    def receive(self, want, seconds=10):
        """Messages until want(binary, payload) is true; returns that one."""
        end = time.monotonic() + seconds
        while time.monotonic() < end:
            frame = terminal.decode(self.buffer)
            if frame:
                _, opcode, payload, self.buffer = frame
                if opcode in (1, 2) and want(opcode == 2, payload):
                    return payload
                continue
            self.buffer += self.conn.recv(65536)
        raise AssertionError("nothing matching arrived")


class EndToEnd(unittest.TestCase):
    def test_a_terminal_carries_keys_and_output(self):
        hangar = FakeHangar()
        self.addCleanup(hangar.close)
        env = {"TERMINAL_COMMAND": "cat", "PATH": os.environ.get("PATH", "/usr/bin:/bin")}
        with mock.patch.dict(os.environ, env), mock.patch.object(terminal, "list_sessions", return_value=[]):
            link = terminal.Link.connect(hangar.url, "secret-key")
            agent = terminal.Agent(link)
            thread = threading.Thread(target=self.run_agent, args=(agent,), daemon=True)
            thread.start()
            for _ in range(100):
                if hangar.conn:
                    break
                time.sleep(0.05)
            self.assertEqual(hangar.headers["authorization"], "Bearer secret-key")
            hangar.receive(lambda binary, p: not binary and json.loads(p)["type"] == "sessions")
            hangar.send_json({"type": "open", "channel": 3, "session": "main", "cols": 100, "rows": 30})
            hangar.send(2, struct.pack(">H", 3) + b"hello hangar\n")
            out = hangar.receive(lambda binary, p: binary and b"hello hangar" in p)
            self.assertEqual(struct.unpack(">H", out[:2])[0], 3)
            hangar.send_json({"type": "close", "channel": 3})
            hangar.send(8, struct.pack(">H", 1000))
            thread.join(5)
            self.assertFalse(thread.is_alive())
            agent.close()

    def test_a_bad_session_name_is_refused(self):
        hangar = FakeHangar()
        self.addCleanup(hangar.close)
        with mock.patch.object(terminal, "list_sessions", return_value=[]):
            link = terminal.Link.connect(hangar.url, "k")
            agent = terminal.Agent(link)
            for _ in range(100):
                if hangar.conn:
                    break
                time.sleep(0.05)
            agent.handle(False, json.dumps({"type": "open", "channel": 1, "session": "$(rm)", "cols": 80, "rows": 24}).encode())
            closed = hangar.receive(lambda binary, p: not binary and json.loads(p)["type"] == "closed")
            self.assertIn("not allowed", json.loads(closed)["reason"])
            self.assertEqual(agent.channels, {})
            agent.close()

    @staticmethod
    def run_agent(agent):
        try:
            agent.run()
        except terminal.Closed:
            pass


if __name__ == "__main__":
    unittest.main()
