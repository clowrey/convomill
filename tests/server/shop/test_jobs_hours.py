"""The hours of a day in the shop (jobs_hours.py)."""
from __future__ import annotations

import datetime
import sys
import unittest
from pathlib import Path


sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)

from jobs_hours import NONE, read_hours, work_until  # noqa: E402


def at(day: int, hour: int, minute: int = 0) -> float:
    return datetime.datetime(2026, 12, day, hour, minute, tzinfo=datetime.timezone.utc).timestamp()       # (the 23rd is a Wednesday)


class HoursTests(unittest.TestCase):
    def hours(self, **more) -> dict:
        got, wrong = read_hours({"from": 480, "to": 1020, "breaks": [[720, 750]], **more})
        self.assertEqual(wrong, "")
        return got

    def test_what_can_be_used_of_it(self):
        self.assertEqual(read_hours(None), (NONE, ""))
        self.assertEqual(self.hours(breaks=[[900, 915], [720, 750], [740, 760]])["breaks"], [[720, 760], [900, 915]])
        for bad in ({"from": 480}, {"from": "8", "to": 1020}, {"from": 480, "to": 480}, {"breaks": [[750, 720]]}, {"breaks": ["noon"]}, {"vises": 0}):
            self.assertTrue(read_hours(bad)[1], bad)
        self.assertEqual(read_hours({"from": 480, "breaks": [[1, 2]], "alone": 1})[0], {**NONE, "breaks": [[1, 2]]})
        self.assertIsNot(read_hours({})[0]["breaks"], NONE["breaks"])

    def test_the_minutes_of_work_until_a_time(self):
        h = self.hours()
        self.assertEqual(work_until(h, at(23, 9), at(23, 11)), 120)
        self.assertEqual(work_until(h, at(23, 11), at(23, 13)), 90)              # the break
        self.assertEqual(work_until(h, at(23, 12, 10), at(23, 13)), 30)
        self.assertEqual(work_until(h, at(23, 16), at(24, 9)), 120)              # the night
        self.assertEqual(work_until(h, at(23, 18), at(24, 9)), 60)
        self.assertEqual(work_until(h, at(23, 11), at(23, 10)), -60)
        self.assertEqual(work_until(NONE, at(23, 16), at(24, 9)), 17 * 60)
        self.assertEqual(work_until(self.hours(zone=60), at(23, 15), at(23, 20)), 60)        # it is 16:00 there

    def test_the_weekend(self):
        self.assertEqual(work_until(self.hours(), at(25, 16), at(28, 9)), 120)               # Friday to Monday
        self.assertEqual(work_until(self.hours(weekend=True), at(25, 16), at(28, 9)), 120 + 2 * 510)
        self.assertEqual(work_until(self.hours(), at(26, 9), at(26, 11)), 120)               # somebody is there on a Saturday

    def test_a_shift_that_goes_past_midnight(self):
        h, _ = read_hours({"from": 22 * 60, "to": 6 * 60, "breaks": [[120, 150]]})
        self.assertEqual(work_until(h, at(23, 23), at(24, 7)), 7 * 60 - 30)
        self.assertEqual(work_until(h, at(24, 1), at(24, 3)), 90)


if __name__ == "__main__":
    unittest.main()
