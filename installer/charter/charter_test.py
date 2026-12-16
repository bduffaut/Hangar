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


if __name__ == "__main__":
    unittest.main()
