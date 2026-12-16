"""Run with: python3 -I installer/charter/charter_test.py"""
import json
import os
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import charter  # noqa: E402

NOW = datetime(2026, 12, 16, 12, 0, tzinfo=timezone.utc)


def file(age, **change):
    seen = {"at": (NOW - timedelta(seconds=age)).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "idleSeconds": 700, "locked": False, "fullScreen": False, "signedInAt": None, **change}
    handle, path = tempfile.mkstemp()
    with os.fdopen(handle, "w") as f:
        json.dump(seen, f)
    return path


class Activity(unittest.TestCase):
    def read(self, path, signed_in=True):
        return charter.activity(path, NOW, wsl=True, signed_in=lambda: signed_in)

    def test_fresh_file_is_believed(self):
        self.assertEqual(self.read(file(2))["idleSeconds"], 700)

    def test_stale_file_with_someone_signed_in_counts_as_in_use(self):
        seen = self.read(file(60))
        self.assertIsNone(seen["idleSeconds"])
        self.assertTrue(charter.present(seen))

    def test_nobody_signed_in_is_free(self):
        seen = self.read("/no/such/file", signed_in=False)
        self.assertFalse(seen["signedIn"])
        self.assertFalse(charter.present(seen))


class Health(unittest.TestCase):
    def setUp(self):
        handle, self.uptime = tempfile.mkstemp()
        with os.fdopen(handle, "w") as f:
            f.write("3600.5 100.0\n")

    def test_reports_when_linux_and_windows_started(self):
        handle, boot = tempfile.mkstemp()
        with os.fdopen(handle, "w", encoding="utf-8-sig") as f:
            json.dump({"windowsStartedAt": "2026-12-16T08:00:00Z", "keeper": True}, f)
        seen = charter.health(now=NOW.timestamp(), wsl=True, boot=boot, uptime=self.uptime)
        self.assertEqual(seen["linuxStartedAt"], "2026-12-16T10:59:59Z")
        self.assertEqual(seen["windowsStartedAt"], "2026-12-16T08:00:00Z")
        self.assertTrue(seen["startsWithWindows"])
        self.assertEqual([s["name"] for s in seen["services"]], list(charter.SERVICES))

    def test_no_keeper_means_wsl_does_not_start_with_windows(self):
        seen = charter.health(now=NOW.timestamp(), wsl=True, boot="/no/such/file", uptime=self.uptime)
        self.assertFalse(seen["startsWithWindows"])
        self.assertIsNone(seen["windowsStartedAt"])

    def test_plain_linux_has_no_windows_answers(self):
        seen = charter.health(now=NOW.timestamp(), wsl=False, uptime=self.uptime)
        self.assertIsNone(seen["startsWithWindows"])


class CleanJobs(unittest.TestCase):
    def test_deletes_only_folders_of_jobs_that_are_gone(self):
        kept, gone = "00000000-0000-4000-8000-000000000001", "00000000-0000-4000-8000-000000000002"
        with tempfile.TemporaryDirectory() as root:
            for name in (kept, gone, "something-else"):
                os.makedirs(os.path.join(root, name, "sub"))
            charter.clean_jobs(None, root)
            self.assertEqual(len(os.listdir(root)), 3)
            charter.clean_jobs([kept], root)
            self.assertEqual(sorted(os.listdir(root)), [kept, "something-else"])


if __name__ == "__main__":
    unittest.main()
