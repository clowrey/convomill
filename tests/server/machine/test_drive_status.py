"""drive_status: what the STATUS page says about the servo drives, with a fake HAL reader."""
from __future__ import annotations

import sys
import unittest
from pathlib import Path


sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
import drive_status as ds  # noqa: E402


class FakeReader:
    """The reader interface: .mode and .get(pin name); a pin that is not there reads None."""
    mode = "ok"

    def __init__(self, pins=None):
        self.pins = dict(pins or {})

    def get(self, name):
        return self.pins.get(name)


class Clock:
    def __init__(self):
        self.t = 100.0

    def __call__(self):
        return self.t


def healthy(**over):
    """Three drives in OP and enabled, the pin names of ethercat-conf.xml and the HAL file."""
    pins = {"lcec.0.link-up": True, "lcec.0.all-op": True, "lcec.0.slaves-responding": 3,
            "estop-or.in-00": False, "estop-or.in-01": False, "estop-or.or": False}
    for ax, joint, drive, cia, inp in ds.AXES:
        pins.update({
            f"lcec.0.{drive}.slave-online": True, f"lcec.0.{drive}.slave-oper": True,
            f"lcec.0.{drive}.error-code": 0, f"lcec.0.{drive}.actual-torque-pct": 12.5,
            f"lcec.0.{drive}.following-error": 250, f"lcec.0.{drive}.actual-velocity-rpm": 0.0,
            f"lcec.0.{drive}.neg-limit": False, f"lcec.0.{drive}.pos-limit": False,
            f"{cia}.state": 4, f"{cia}.enabled": True, f"{cia}.fault": False,
            f"{cia}.warning": False, f"{cia}.scale": 1000000.0, f"estop-or.{inp}": False,
            f"joint.{joint}.amp-enable-out": True, f"joint.{joint}.f-error": 0.0002,
            f"joint.{joint}.f-error-lim": 0.02,
        })
    pins.update(over)
    return FakeReader(pins)


_ETHERCAT = folders.REPO / "linuxcnc/convomill-ethercat"


@unittest.skipUnless((folders.REPO / "linuxcnc/convomill-ethercat/ethercat-conf.xml").exists(), "no EtherCAT configuration in this repository")
class PinNamesTests(unittest.TestCase):
    """The names this module reads exist in the machine configuration."""
    ETHERCAT = _ETHERCAT

    def test_drive_pins_are_in_the_lcec_xml(self):
        xml = (self.ETHERCAT / "ethercat-conf.xml").read_text(encoding="utf-8")
        for _ax, _joint, drive, _cia, _inp in ds.AXES:
            self.assertIn(f'name="{drive}"', xml)
        for pin in ("error-code", "actual-torque-pct", "following-error", "actual-velocity-rpm",
                    "neg-limit", "pos-limit"):
            self.assertIn(f'halPin="{pin}"', xml)

    def test_cia_instances_and_estop_inputs_are_in_the_hal_file(self):
        hal = (self.ETHERCAT / "convomill-ethercat.hal").read_text(encoding="utf-8")
        self.assertIn("names=cia-x,cia-y,cia-z", hal)
        self.assertRegex(hal, r"net estop-ext-fault\s+=> estop-or.in-00")
        self.assertRegex(hal, r"net bus-not-op\s+bus-not-op.out\s+=> estop-or.in-01")
        for ax, joint, _drive, cia, inp in ds.AXES:
            self.assertRegex(hal, rf"{cia}.fault\s+=> joint.{joint}.amp-fault-in estop-or.{inp}")
            self.assertRegex(hal, rf"joint.{joint}.amp-enable-out\s+=> {cia}.enable")
            self.assertIn(f"setp {cia}.scale [JOINT_{joint}]SCALE", hal)

    def test_cia_pins_are_in_the_component(self):
        comp = (self.ETHERCAT.parent / "components" / "cia402_csp.comp").read_text(encoding="utf-8")
        for pin in ("enabled", "fault", "warning", "state", "scale"):
            self.assertRegex(comp, rf"pin (in|out)\s+\w+\s+{pin}\b")


class AlarmTableTests(unittest.TestCase):
    def test_codes_with_one_alarm_give_the_al_number(self):
        for code, al, word in ((0x5441, "AL013", "Emergency stop"), (0x5443, "AL014", "Negative limit"),
                               (0x5442, "AL015", "Positive limit"), (0x8611, "AL009", "Position"),
                               (0x3120, "AL003", "Undervoltage"), (0x8120, "AL185", "Bus hardware")):
            d = ds.describe_code(code)
            self.assertEqual(d["al"], al)
            self.assertIn(word, d["text"])
            self.assertEqual(d["hex"], f"{code:04X}h")

    def test_shared_codes_never_name_one_alarm(self):
        d = ds.describe_code(0x7305)          # AL011, AL060, AL061 and 41 more
        self.assertEqual(d["al"], "")
        self.assertIn("AL011", d["candidates"])
        self.assertIn("AL060", d["candidates"])
        self.assertIn("AL061", d["candidates"])
        self.assertIn("drive display", d["text"])
        self.assertEqual(ds.describe_code(0x8130)["text"], "AL170 or AL180 Bus communication timeout")
        self.assertEqual(ds.describe_code(0x6200)["al"], "")
        self.assertIn("AL3E3", ds.describe_code(0x6200)["candidates"])

    def test_no_code_and_unknown_code(self):
        self.assertIsNone(ds.describe_code(0))
        self.assertIsNone(ds.describe_code(None))
        self.assertIn("not in the B3 manual", ds.describe_code(0x1234)["text"])


class ReaderTests(unittest.TestCase):
    def test_mock_machine_says_no_drives_demo(self):
        class MockBackend:
            pass
        d = ds.for_backend(MockBackend())
        self.assertEqual((d["mode"], d["note"]), ("demo", "no drives (demo)"))

    def test_real_backend_without_a_hal_component_says_hal_not_attached(self):
        class LinuxCNCBackend:
            _hal = None
        d = ds.for_backend(LinuxCNCBackend())
        self.assertEqual(d["mode"], "detached")
        self.assertIn("HAL not attached", d["note"])

    def test_a_hal_module_that_raises_reads_as_missing_pins(self):
        class Hal:
            def get_value(self, name):
                raise RuntimeError("Cannot call before creating component")
        r = ds.HalReader(Hal())
        self.assertIsNone(r.get("lcec.0.all-op"))
        self.assertEqual(ds.DriveStatus().snapshot(r)["mode"], "absent")   # card hidden, no crash

    def test_hal_without_lcec_hides_the_card(self):
        d = ds.DriveStatus().snapshot(FakeReader({"joint.0.f-error": 0.0}))
        self.assertEqual(d["mode"], "absent")


class SnapshotTests(unittest.TestCase):
    def test_healthy_drives(self):
        d = ds.DriveStatus().snapshot(healthy(), estop=False, homed=(True, False, True))
        self.assertEqual(d["mode"], "ok")
        self.assertEqual(d["bus"], {"link_up": True, "all_op": True, "slaves_responding": 3, "expected": 3})
        x, y, _z = d["axes"]
        self.assertEqual((x["axis"], x["state_name"], x["enabled"], x["online"], x["op"]),
                         ("X", "OPERATION ENABLED", True, True, True))
        self.assertIsNone(x["error"])
        self.assertEqual(x["torque_pct"], 12.5)
        self.assertAlmostEqual(x["ferr_drive"], 0.00025)     # 250 units / 1000000 per inch
        self.assertEqual((x["ferr"], x["ferr_lim"]), (0.0002, 0.02))
        self.assertEqual((x["homed"], y["homed"]), (True, False))
        self.assertEqual(d["estop_cause"], "")

    def test_torque_peak_is_held_and_restarts_at_power_on(self):
        t = ds.DriveStatus()
        r = healthy()
        t.sample(r)
        r.pins["lcec.0.drive-y.actual-torque-pct"] = -87.0
        t.sample(r)
        r.pins["lcec.0.drive-y.actual-torque-pct"] = 5.0
        y = t.snapshot(r)["axes"][1]
        self.assertEqual((y["torque_pct"], y["torque_peak_pct"]), (5.0, 87.0))
        for j in range(3):
            r.pins[f"joint.{j}.amp-enable-out"] = False
        t.sample(r)
        self.assertEqual(t.snapshot(r)["axes"][1]["torque_peak_pct"], 87.0)   # kept after power off
        for j in range(3):
            r.pins[f"joint.{j}.amp-enable-out"] = True
        self.assertEqual(t.snapshot(r)["axes"][1]["torque_peak_pct"], 5.0)    # new POWER on

    def test_bus_not_in_op_is_the_estop_cause(self):
        r = healthy(**{"lcec.0.all-op": False, "lcec.0.slaves-responding": 2, "estop-or.in-01": True,
                       "lcec.0.drive-z.slave-online": False, "lcec.0.drive-z.slave-oper": False})
        d = ds.DriveStatus().snapshot(r, estop=True)
        self.assertEqual(d["estop_cause"], "EtherCAT bus not in OP: 2 of 3 drives answering (not operational: Z)")

    def test_no_link(self):
        r = healthy(**{"lcec.0.all-op": False, "lcec.0.link-up": False, "lcec.0.slaves-responding": 0})
        self.assertIn("no link", ds.DriveStatus().snapshot(r, estop=True)["estop_cause"])

    def test_drive_in_fault_names_the_drive_and_the_alarm(self):
        r = healthy(**{"cia-y.state": 7, "cia-y.enabled": False, "cia-y.fault": True,
                       "estop-or.in-03": True, "lcec.0.drive-y.error-code": 0x8611})
        d = ds.DriveStatus().snapshot(r, estop=True)
        self.assertIn("Drive Y in fault: AL009 Excessive deviation of Position command (603Fh = 8611h)",
                      d["estop_cause"])
        self.assertEqual(d["axes"][1]["error"]["al"], "AL009")
        self.assertEqual(len(d["estop_lines"]), 1)

    def test_drive_fault_without_code_says_read_the_display(self):
        r = healthy(**{"cia-x.state": 7, "cia-x.fault": True})
        self.assertIn("Drive X in fault: no error code: read the AL number on the drive display",
                      ds.DriveStatus().snapshot(r, estop=True)["estop_cause"])

    def test_external_estop(self):
        d = ds.DriveStatus().snapshot(healthy(**{"estop-or.in-00": True}), estop=True)
        self.assertEqual(d["estop_cause"], "External E-stop input is on (estop-ext-fault)")

    def test_latched_with_nothing_active(self):
        d = ds.DriveStatus().snapshot(healthy(), estop=True)
        self.assertIn("No fault input is active", d["estop_cause"])

    def test_power_fails_because_a_drive_refuses_to_enable(self):
        """POWER: the joints ask for enable, Z stays in Switch on disabled with the emergency
        stop code, cia402_csp gives up after 2 s and the request drops. The one-cycle fault
        pulse is long gone when the page asks; the page must still name Z and AL013."""
        clock = Clock()
        t = ds.DriveStatus(clock=clock)
        r = healthy()
        for j in range(3):
            r.pins[f"joint.{j}.amp-enable-out"] = False
        for cia in ("cia-x", "cia-y", "cia-z"):
            r.pins.update({f"{cia}.state": 1, f"{cia}.enabled": False})
        t.sample(r)
        # POWER: X and Y enable, Z does not
        for j in range(3):
            r.pins[f"joint.{j}.amp-enable-out"] = True
        r.pins.update({"cia-x.state": 4, "cia-x.enabled": True, "cia-y.state": 4, "cia-y.enabled": True,
                       "lcec.0.drive-z.error-code": 0x5441})
        for _ in range(21):
            clock.t += 0.1
            t.sample(r)
        self.assertEqual(t.snapshot(r, estop=False)["estop_cause"], "")
        # the timeout: motion drops every enable, X and Y go back to Ready to switch on
        for j in range(3):
            r.pins[f"joint.{j}.amp-enable-out"] = False
        r.pins.update({"cia-x.state": 2, "cia-x.enabled": False, "cia-y.state": 2, "cia-y.enabled": False})
        clock.t += 0.1
        d = t.snapshot(r, estop=True)
        self.assertEqual(d["estop_lines"], [
            "Drive Z did not enable at the last POWER (stayed in SWITCH ON DISABLED): "
            "AL013 Emergency stop (603Fh = 5441h)"])
        self.assertEqual(d["axes"][2]["last_power"]["kind"], "did_not_enable")
        self.assertIsNone(d["axes"][0]["last_power"])
        # the next POWER forgets it
        for j in range(3):
            r.pins[f"joint.{j}.amp-enable-out"] = True
        r.pins.update({"lcec.0.drive-z.error-code": 0, "cia-z.state": 4, "cia-z.enabled": True})
        self.assertIsNone(t.snapshot(r)["axes"][2]["last_power"])

    def test_a_quick_power_off_is_not_a_refusal(self):
        clock = Clock()
        t = ds.DriveStatus(clock=clock)
        r = healthy()
        t.sample(r)
        for j in range(3):
            r.pins[f"joint.{j}.amp-enable-out"] = False
        clock.t += 5
        d = t.snapshot(r, estop=True)
        self.assertTrue(all(a["last_power"] is None for a in d["axes"]))


if __name__ == "__main__":
    unittest.main()
