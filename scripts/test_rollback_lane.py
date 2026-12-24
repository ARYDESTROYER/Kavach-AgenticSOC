"""Offline tests of the N to N-1 rollback lane (``scripts/rollback_lane.py``).

The lane itself boots real backends on PostgreSQL; these tests pin the parts that can
drift without a database: the pin file, the log markers the lane judges a boot by (they
must stay the backend's own wording), the scratch-database URL and the requests it
sends. Run with ``python -m unittest scripts.test_rollback_lane -v`` from the
repository root.
"""

from __future__ import annotations

import json
import sys
import tempfile
import unittest
from contextlib import redirect_stderr
from io import StringIO
from pathlib import Path

from scripts import rollback_lane as lane

ROOT = Path(__file__).resolve().parent.parent


class PinTests(unittest.TestCase):
    def test_the_pinned_previous_release_is_a_full_commit_id(self) -> None:
        pin = lane.load_pin()
        self.assertRegex(pin.previous_release, r"^[0-9a-f]{40}$")
        self.assertIsInstance(pin.forward_contract, bool)

    def test_a_malformed_pin_is_refused(self) -> None:
        for content in (
            {"previous_release": "45a4c31", "forward_contract": False},
            {"previous_release": "g" * 40},
            {"previous_release": "a" * 40, "forward_contract": "yes"},
            ["not", "an", "object"],
        ):
            with tempfile.TemporaryDirectory() as tmp:
                path = Path(tmp) / "pin.json"
                path.write_text(json.dumps(content), encoding="utf-8")
                with self.assertRaises(ValueError):
                    lane.load_pin(path)

    def test_forward_contract_defaults_to_false(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "pin.json"
            path.write_text(json.dumps({"previous_release": "a" * 40}), encoding="utf-8")
            self.assertFalse(lane.load_pin(path).forward_contract)


class MarkerTests(unittest.TestCase):
    """The lane fails a boot on these lines, so they must be the backend's words."""

    def test_the_markers_are_the_backends_own_log_lines(self) -> None:
        state = (ROOT / "backend" / "app" / "state.py").read_text(encoding="utf-8")
        rag = (ROOT / "backend" / "app" / "tools" / "rag.py").read_text(encoding="utf-8")
        for marker in lane.SAFE_STOP_MARKERS:
            self.assertIn(marker, state)
        for marker in lane.REFUSAL_MARKERS:
            self.assertIn(marker, rag)
        self.assertIn(lane.SEEDED_MARKER, rag)

    def test_scan_log_counts_each_kind_of_line(self) -> None:
        text = "\n".join([
            "INFO tlsoc.tools.rag :: RAG seeded with 62 chunk(s)",
            "ERROR tlsoc.tools.rag :: RAG projection REFUSED (retention_floor) - kept",
            "ERROR tlsoc.state :: Jobs factory-fence status unavailable; entering safe-stop: x",
            "WARNING tlsoc.state :: AppState started in factory-reset recovery safe-stop (owner=y)",
            "INFO unrelated",
        ])
        self.assertEqual(lane.scan_log(text), {"safe_stop": 2, "refused": 1, "seeded": 1})
        self.assertEqual(lane.scan_log(""), {"safe_stop": 0, "refused": 0, "seeded": 0})


class ScenarioTests(unittest.TestCase):
    """The default run gates this build's own forward contract, whatever the pin."""

    @staticmethod
    def _args(**overrides: object) -> "lane.argparse.Namespace":
        values: dict[str, object] = {
            "database_url": "postgresql+asyncpg://u:p@127.0.0.1/x",
            "work_dir": None,
            "previous_python": None,
            "keep_database": False,
            "previous_release": None,
            "previous_backend": None,
            "forward_contract": False,
            "pinned_only": False,
        }
        values.update(overrides)
        return lane.argparse.Namespace(**values)

    def test_the_default_run_adds_a_self_forward_scenario_on_future_data(self) -> None:
        pin = lane.Pin(previous_release="a" * 40, forward_contract=False)
        plan = lane.plan_scenarios(self._args(work_dir="/w"), pin)
        self.assertEqual([name for name, _args, _pin in plan], ["pinned", "self-forward"])
        (_, pinned_args, pinned_pin), (_, self_args, self_pin) = plan
        self.assertIsNone(pinned_args.previous_backend)
        self.assertEqual(pinned_pin, pin)
        self.assertEqual(Path(self_args.previous_backend), lane.BACKEND)
        self.assertTrue(self_pin.forward_contract)
        self.assertNotEqual(pinned_args.work_dir, self_args.work_dir)

    def test_a_rehearsal_or_pinned_only_runs_one_scenario(self) -> None:
        pin = lane.Pin(previous_release="a" * 40, forward_contract=False)
        for overrides, name in (
            ({"previous_backend": "backend"}, "rehearsal"),
            ({"previous_release": "b" * 40}, "rehearsal"),
            ({"pinned_only": True}, "pinned"),
        ):
            plan = lane.plan_scenarios(self._args(**overrides), pin)
            self.assertEqual([entry[0] for entry in plan], [name])


class RequestTests(unittest.TestCase):
    def test_the_scratch_url_names_the_scratch_database_and_keeps_credentials(self) -> None:
        try:
            url = lane.scratch_url(
                "postgresql+asyncpg://tlsoc:secret@127.0.0.1:5432/tlsoc", "tlsoc_rollback_lane_x"
            )
        except ImportError:  # pragma: no cover - SQLAlchemy is a backend dependency
            self.skipTest("SQLAlchemy is not installed")
        self.assertEqual(url, "postgresql+asyncpg://tlsoc:secret@127.0.0.1:5432/tlsoc_rollback_lane_x")

    def test_the_audit_export_body_is_one_the_backend_accepts(self) -> None:
        body = lane.audit_export_body("rollback-lane-key", now=0)
        self.assertEqual(body["kind"], "audit_export")
        self.assertGreaterEqual(len(body["idempotency_key"]), 8)
        self.assertEqual(body["params"]["to"], "1970-01-01T00:00:00Z")
        sys.path.insert(0, str(ROOT / "backend"))
        try:
            from app.api.routes_jobs import AuditExportParams, JobSubmit
        except ImportError:  # pragma: no cover - the backend's dependencies are absent
            self.skipTest("the backend's dependencies are not installed")
        finally:
            sys.path.remove(str(ROOT / "backend"))
        submit = JobSubmit.model_validate(body)
        AuditExportParams.model_validate(submit.params)

    def test_the_lane_needs_a_postgresql_url(self) -> None:
        with redirect_stderr(StringIO()), self.assertRaises(SystemExit) as raised:
            lane.main(["--database-url", "sqlite+aiosqlite:///x.db"])
        self.assertEqual(raised.exception.code, 2)


class _Backend:
    """The backend on ``sys.path`` for one import block."""

    def __enter__(self) -> None:
        sys.path.insert(0, str(ROOT / "backend"))

    def __exit__(self, *exc: object) -> None:
        sys.path.remove(str(ROOT / "backend"))


class _FakeBoot:
    """A booted backend's HTTP surface, answered from a table (no process, no database)."""

    def __init__(self, label: str, responses: dict) -> None:
        self.label = label
        self.responses = responses
        self.calls: list[tuple] = []

    def get(self, path: str):
        self.calls.append(("GET", path))
        return self.responses[("GET", path)]

    def put(self, path: str, body: object):
        self.calls.append(("PUT", path, body))
        return self.responses[("PUT", path)]

    def post(self, path: str, body: object):
        self.calls.append(("POST", path, body))
        return self.responses[("POST", path)]

    def get_bytes(self, path: str):
        self.calls.append(("GET_BYTES", path))
        return self.responses[("GET_BYTES", path)]

    def log(self) -> str:
        return ""


def _reviewed_case(*, marker: bool = True, event: bool = True, comment: bool = False) -> dict:
    """The review case as N serves it after the review (and after N-1's full save)."""
    doc = lane.review_case_doc("2026-11-23T12:00:00+00:00")
    grade = {"ts": "2026-11-23T12:05:00+00:00", "analyst": "default", "assessment": "agree"}
    if marker:
        grade.update({"origin": lane.REVIEW_EVENT, "review_id": lane.REVIEW_ID})
    doc["feedback"] = [grade]
    if event:
        doc["history"] = list(doc["history"]) + [{
            "ts": grade["ts"], "event": lane.REVIEW_EVENT, "review_id": lane.REVIEW_ID,
            "feedback_ts": grade["ts"], "analyst": "default", "agrees": True,
        }]
    doc["comments"] = (
        [{"author": "rollback-lane", "body": "Saved again by the previous release."}] if comment else []
    )
    return doc


def inspect_source(obj: object) -> str:
    import inspect

    return inspect.getsource(obj)


def _bare_lane() -> "lane.Lane":
    """A Lane without its set-up (no work directory, no database)."""
    instance = lane.Lane.__new__(lane.Lane)
    instance.results = []
    instance.boots = []
    instance.screenshot_id = ""
    instance.feedback_baseline = -1
    instance.round16 = {}
    instance.round17 = {}
    instance.round19 = {}
    return instance


class Round15PlantTests(unittest.TestCase):
    """SPEC §3.7: the review grade and the screenshot survive a rollback round trip."""

    def test_the_screenshot_plant_is_a_png_the_backend_accepts(self) -> None:
        data = lane.tiny_png()
        self.assertTrue(data.startswith(lane.PNG_SIGNATURE))
        try:
            with _Backend():
                from app.api.routes_case_files import CaseFileUploadBody
                from app.engine.case_images import validate_image
        except ImportError:  # pragma: no cover - the backend's dependencies are absent
            self.skipTest("the backend's dependencies are not installed")
        image = validate_image(data, declared="image/png")
        self.assertEqual((image.kind, image.width, image.height), ("png", 2, 2))
        body = CaseFileUploadBody.model_validate(lane.screenshot_body())
        self.assertEqual(body.content_type, "image/png")
        self.assertEqual(body.caption, lane.SCREENSHOT_CAPTION)

    def test_the_review_plant_is_an_agent_close_the_review_endpoint_accepts(self) -> None:
        try:
            with _Backend():
                from app.api.routes_auto_close_review import ReviewBody
                from app.constants import TERMINAL_CASE_STATUSES
                from app.engine.auto_close_review import classification_agrees, first_decision_is_agent_close
                from app.models import Case
        except ImportError:  # pragma: no cover
            self.skipTest("the backend's dependencies are not installed")
        case = Case.model_validate(lane.review_case_doc("2026-11-23T12:00:00+00:00"))
        self.assertIn(case.status.value, TERMINAL_CASE_STATUSES)
        self.assertTrue(first_decision_is_agent_close(case))
        body = ReviewBody.model_validate(lane.review_body())
        self.assertTrue(classification_agrees(body.classification, "FALSE_POSITIVE"))

    def test_a_save_that_drops_the_grade_marker_keeps_the_grade_excluded(self) -> None:
        """What the lane proves on PostgreSQL, offline: once an older build saved the case
        without the grade's new fields, the history event alone marks the grade."""
        try:
            with _Backend():
                from app.engine.metrics import feedback_stats
                from app.engine.review_origin import is_review_grade
                from app.models import Case
        except ImportError:  # pragma: no cover
            self.skipTest("the backend's dependencies are not installed")
        case = Case.model_validate(_reviewed_case(marker=False, comment=True))
        (grade,) = case.feedback
        self.assertEqual((grade.origin, grade.review_id), ("", ""))
        self.assertTrue(is_review_grade(case, grade))
        self.assertEqual(feedback_stats([case])["feedback_count"], 0)
        # Without the history event as well, the grade would count: the lane catches that.
        unmarked = Case.model_validate(_reviewed_case(marker=False, event=False))
        self.assertEqual(feedback_stats([unmarked])["feedback_count"], 1)

    @staticmethod
    def _responses(case: dict) -> dict:
        base = f"/api/cases/{lane.REVIEW_CASE_ID}"
        return {
            ("GET", "/api/feedback/stats"): (200, {"feedback_count": 0}),
            ("POST", f"{base}/review"): (200, {"sampled": True, "review_id": lane.REVIEW_ID, "agrees": True}),
            ("GET", base): (200, case),
            ("POST", f"{base}/files"): (201, {"file": {"id": "file-1"}, "deduplicated": False}),
            ("GET", f"{base}/files"): (200, {"files": [{"id": "file-1"}]}),
            ("GET_BYTES", f"{base}/files/file-1/content"): (200, "image/png", lane.tiny_png()),
        }

    def test_release_n_records_the_review_then_uploads_the_screenshot(self) -> None:
        instance = _bare_lane()
        planted: list[str] = []

        async def plant() -> None:
            planted.append("case and sample")

        instance._plant_review_case = plant  # type: ignore[method-assign]
        boot = _FakeBoot("release-n", self._responses(_reviewed_case()))
        instance.plant_review_case(boot)  # type: ignore[arg-type]
        self.assertEqual(planted, ["case and sample"])
        posts = [call[1] for call in boot.calls if call[0] == "POST"]
        self.assertEqual(posts, [
            f"/api/cases/{lane.REVIEW_CASE_ID}/review", f"/api/cases/{lane.REVIEW_CASE_ID}/files",
        ])
        self.assertEqual(instance.screenshot_id, "file-1")
        self.assertEqual(instance.feedback_baseline, 0)

    def test_release_n_fails_when_the_review_is_not_the_sampled_one(self) -> None:
        instance = _bare_lane()

        async def plant() -> None:
            return None

        instance._plant_review_case = plant  # type: ignore[method-assign]
        responses = self._responses(_reviewed_case())
        responses[("POST", f"/api/cases/{lane.REVIEW_CASE_ID}/review")] = (200, {"sampled": False, "review_id": None})
        with self.assertRaises(lane.LaneFailure):
            instance.plant_review_case(_FakeBoot("release-n", responses))  # type: ignore[arg-type]

    def test_the_return_checks_fail_when_the_grade_counts_or_the_screenshot_is_gone(self) -> None:
        instance = _bare_lane()
        instance.screenshot_id = "file-1"
        instance.feedback_baseline = 0
        good = self._responses(_reviewed_case(marker=False, comment=True))
        instance.assert_review_grade_excluded(_FakeBoot("release-n-again", good))  # type: ignore[arg-type]
        instance.assert_screenshot_served(_FakeBoot("release-n-again", good))  # type: ignore[arg-type]

        counted = dict(good)
        counted[("GET", "/api/feedback/stats")] = (200, {"feedback_count": 1})
        with self.assertRaises(lane.LaneFailure):
            instance.assert_review_grade_excluded(_FakeBoot("release-n-again", counted))  # type: ignore[arg-type]
        no_event = dict(good)
        no_event[("GET", f"/api/cases/{lane.REVIEW_CASE_ID}")] = (200, _reviewed_case(marker=False, event=False))
        with self.assertRaises(lane.LaneFailure):
            instance.assert_review_grade_excluded(_FakeBoot("release-n-again", no_event))  # type: ignore[arg-type]
        gone = dict(good)
        gone[("GET", f"/api/cases/{lane.REVIEW_CASE_ID}/files")] = (200, {"files": []})
        with self.assertRaises(lane.LaneFailure):
            instance.assert_screenshot_served(_FakeBoot("release-n-again", gone))  # type: ignore[arg-type]
        not_png = dict(good)
        not_png[("GET_BYTES", f"/api/cases/{lane.REVIEW_CASE_ID}/files/file-1/content")] = (
            200, "text/html", b"<html>",
        )
        with self.assertRaises(lane.LaneFailure):
            instance.assert_screenshot_served(_FakeBoot("release-n-again", not_png))  # type: ignore[arg-type]

    def test_the_results_say_which_marker_kept_the_grade_excluded(self) -> None:
        dropped = lane.review_marker_note(_reviewed_case(marker=False))
        kept = lane.review_marker_note(_reviewed_case(marker=True))
        self.assertIn("history event alone", dropped)
        self.assertIn("kept its own marker", kept)
        self.assertNotEqual(dropped, kept)
        self.assertIn("review_marker_note(case)", inspect_source(lane.Lane.phase_return))

    def test_each_phase_carries_its_plant_unconditionally(self) -> None:
        """phase_n plants before it stops, phase_previous makes the full save, and
        phase_return asserts both, whatever the forward contract says (SPEC §3.7)."""
        import inspect

        phase_n = inspect.getsource(lane.Lane.phase_n)
        self.assertLess(phase_n.index("self.plant_review_case(boot)"), phase_n.index("self.stop(boot)"))
        previous = inspect.getsource(lane.Lane.phase_previous)
        self.assertIn('f"/api/cases/{REVIEW_CASE_ID}/comment"', previous)
        self.assertLess(previous.index("/comment"), previous.index("self.stop(boot)"))
        back = inspect.getsource(lane.Lane.phase_return)
        for call in ("self.assert_review_grade_excluded(boot)", "self.assert_screenshot_served(boot)"):
            self.assertLess(back.index(call), back.index("self.stop(boot)"))
        self.assertNotIn("forward_contract", phase_n + previous + back)

    def test_the_review_plant_is_written_through_the_sql_case_repository_and_the_ledger(self) -> None:
        import inspect

        source = inspect.getsource(lane.Lane._plant_review_case)
        self.assertIn("SqlCaseRepository(engine)", source)
        self.assertIn("AutoCloseReviewStore(SqlKVStore(engine)).update(add)", source)


# --------------------------------------------------------------------------- #
# Round 16 (SPEC §3.7): recorded risk inputs, ledger rates, an MFA lockout counter
# and the What's new marker.
# --------------------------------------------------------------------------- #
_NOW_ISO = "2026-11-25T12:00:00+00:00"
_LOCKOUT = {"mfa_failed_count": 10, "mfa_locked_until": "2026-11-25T13:00:00+00:00"}


def _plants() -> dict:
    """The Round 16 plant documents as N builds them (skips without the backend)."""
    from datetime import datetime

    try:
        with _Backend():
            return lane.round16_plant_docs(datetime.fromisoformat(_NOW_ISO))
    except ImportError as exc:  # pragma: no cover - the backend's dependencies are absent
        raise unittest.SkipTest(f"the backend's dependencies are not installed ({exc})") from exc


def _expected(docs: dict) -> dict:
    return {
        "factors": docs["factors"], "inputs": docs["inputs"], "cost": docs["cost"],
        "rates": docs["rates"], "lockout": dict(_LOCKOUT), "marker": lane.whats_new_marker(),
    }


def _risk_case(docs: dict, *, inputs: bool = True, comment: bool = False, **changes: object) -> dict:
    case = json.loads(json.dumps(docs["case"]))
    if not inputs:
        case["risk_breakdown"].pop("inputs", None)
    if comment:
        case["comments"] = [{"author": "rollback-lane", "body": lane.RISK_COMMENT}]
    case.update(changes)
    return case


def _stages(basis: str) -> dict:
    return {"stages": [
        {"id": "input", "state": None},
        {"id": "risk", "state": {"risk_calculation": {"weight_basis": basis}}},
    ]}


def _round16_responses(docs: dict, *, recorded: bool, comment: bool, display_name: str,
                       theme: str = "system") -> dict:
    base = f"/api/cases/{lane.RISK_CASE_ID}"
    usage_row = dict(docs["usage"])
    return {
        ("GET", base): (200, _risk_case(docs, inputs=recorded, comment=comment)),
        ("GET", f"{base}/stages"): (200, _stages("recorded_at_scoring" if recorded else "current_preferences")),
        ("GET", f"{base}/usage"): (200, {"rows": [usage_row], "reconciles": True}),
        ("GET", "/api/users"): (200, {"users": [
            {"username": "someone-else", "display_name": ""},
            {"username": lane.LOCKED_USER, "display_name": display_name},
        ]}),
        ("GET", "/api/prefs/user"): (200, {"theme_mode": theme, "misc": {
            lane.WHATS_NEW_SEEN_KEY: lane.whats_new_marker(), lane.WHATS_NEW_AUTO_KEY: False,
        }}),
        ("PUT", "/api/prefs/user"): (200, {}),
        ("POST", f"{base}/comment"): (200, {"ok": True}),
        ("GET", f"/api/usage/summary?case_id={lane.RISK_CASE_ID}&window_hours=24"): (
            200, {"call_count": 1, "total_cost": round(docs["cost"], 6)},
        ),
        ("PUT", f"/api/users/{lane.LOCKED_USER}"): (200, {"ok": True}),
    }


def _round16_lane(docs: dict, *, stored_user: dict | None, previous: Path | None = None) -> "lane.Lane":
    instance = _bare_lane()
    instance.round16 = _expected(docs)
    instance.previous_backend = previous or lane.BACKEND

    async def stored() -> dict | None:
        return stored_user

    instance._stored_user = stored  # type: ignore[method-assign]
    return instance


def _previous_backend(tmp: str, *source_lines: str) -> Path:
    """A previous release's backend whose ``app/models.py`` holds ``source_lines``."""
    backend = Path(tmp) / "backend"
    (backend / "app").mkdir(parents=True)
    (backend / "app" / "models.py").write_text("\n".join(source_lines) + "\n", encoding="utf-8")
    return backend


class Round16PlantTests(unittest.TestCase):
    """SPEC §3.7: N writes the Round 16 fields, N-1 loads and rewrites them, N reads the
    rewritten case as "not recorded" and the losses are exactly the documented ones."""

    def test_the_risk_plant_records_inputs_that_reproduce_its_score(self) -> None:
        docs = _plants()
        with _Backend():
            from app.engine.risk_explain import factors_from_inputs
            from app.models import Case, RiskInputs
        case = Case.model_validate(docs["case"])
        self.assertIsNotNone(case.risk_breakdown.inputs)
        self.assertEqual(case.risk_score, case.risk_breakdown.total)
        self.assertEqual(docs["inputs"]["event_count"], lane.RISK_EVENTS)
        self.assertEqual(docs["inputs"]["rule_values"], list(lane.RISK_RULES))
        self.assertEqual(docs["inputs"]["reputation_source"], "enrichment")
        # Every factor re-derives from the recorded inputs alone (the explanation's use).
        derived = factors_from_inputs(RiskInputs.model_validate(docs["inputs"]))
        for key in lane.RISK_FACTORS:
            # compute_risk rounds each factor and the total once, to 2 decimals.
            self.assertAlmostEqual(derived[key], docs["factors"][key], delta=0.01, msg=key)
        self.assertGreater(docs["factors"]["total"], 0)

    def test_the_usage_plant_carries_its_rates_and_reconciles_with_the_case(self) -> None:
        docs = _plants()
        with _Backend():
            from app.models import UsageDoc
        row = UsageDoc.model_validate(docs["usage"])
        self.assertEqual(row.case_id, lane.RISK_CASE_ID)
        self.assertEqual(set(docs["rates"]), set(lane.USAGE_RATE_FIELDS))
        self.assertTrue(all(value is not None for value in docs["rates"].values()), docs["rates"])
        self.assertEqual(docs["rates"]["price_basis"], "catalog")
        self.assertGreater(row.cost, 0, "a priced row; a free model would prove nothing")
        rederived = round((
            row.prompt_tokens * row.input_rate_per_million
            + row.completion_tokens * row.output_rate_per_million
        ) / 1e6, 8)
        self.assertEqual(rederived, row.cost)
        self.assertEqual(docs["case"]["token_cost"], row.cost)
        with _Backend():
            from app.constants import CASE_PIPELINE_USAGE_ROLES
            from app.models import USAGE_RATE_FIELDS
        self.assertIn(lane.USAGE_ROLE, CASE_PIPELINE_USAGE_ROLES)
        self.assertEqual(tuple(lane.USAGE_RATE_FIELDS), tuple(USAGE_RATE_FIELDS))

    def test_the_lockout_plant_uses_the_threshold_the_second_factor_route_locks_at(self) -> None:
        routes = (ROOT / "backend" / "app" / "api" / "routes.py").read_text(encoding="utf-8")
        self.assertIn(f"MFA_LOCK_THRESHOLD = {lane.LOCKED_USER_FAILURES}\n", routes)
        source = inspect_source(lane.Lane._plant_round16)
        self.assertIn("accounts.record_mfa_failure(", source)
        self.assertIn("UserStore(SqlKVStore(engine))", source)
        self.assertIn("SqlCaseRepository(engine)", source)
        self.assertIn("SqlUsageRepository(engine).write_strict(", source)

    def test_the_marker_is_the_newest_bundled_update_id(self) -> None:
        latest = json.loads((ROOT / "backend" / "app" / "whats_new_latest.json").read_text(encoding="utf-8"))
        self.assertEqual(lane.whats_new_marker(), latest["latest_update_id"])
        with _Backend():
            from app.models import DISMISSED_INTRO_ID_PATTERN, WHATS_NEW_AUTO_PREF_KEY, WHATS_NEW_SEEN_PREF_KEY
        self.assertEqual((lane.WHATS_NEW_SEEN_KEY, lane.WHATS_NEW_AUTO_KEY), (WHATS_NEW_SEEN_PREF_KEY, WHATS_NEW_AUTO_PREF_KEY))
        self.assertEqual(f"^{lane.UPDATE_ID_PATTERN}$", DISMISSED_INTRO_ID_PATTERN)
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "latest.json"
            for bad in ({"latest_update_id": "Has Spaces"}, {"latest_update_id": ""}, ["x"]):
                path.write_text(json.dumps(bad), encoding="utf-8")
                with self.assertRaises(ValueError):
                    lane.whats_new_marker(path)

    def test_previous_defines_reads_the_previous_models(self) -> None:
        self.assertTrue(lane.previous_defines(lane.BACKEND, lane.DEFINES_RISK_INPUTS))
        self.assertTrue(lane.previous_defines(lane.BACKEND, lane.DEFINES_MFA_LOCKOUT))
        with tempfile.TemporaryDirectory() as tmp:
            older = _previous_backend(tmp, "class RiskBreakdown(BaseModel):", "    total: float = 0.0")
            self.assertFalse(lane.previous_defines(older, lane.DEFINES_RISK_INPUTS))
            self.assertFalse(lane.previous_defines(older, lane.DEFINES_MFA_LOCKOUT))
        with self.assertRaises(lane.LaneFailure):
            lane.previous_defines(Path("/nonexistent/backend"), lane.DEFINES_RISK_INPUTS)

    def test_the_pinned_release_defines_every_round16_field(self) -> None:
        """The pin is v0.2.0, which shipped Round 16, so the pinned scenario takes the keep
        path: the recorded inputs, the rates and the lockout counter survive its save."""
        import subprocess

        pin = lane.load_pin()
        shown = subprocess.run(
            ["git", "-C", str(ROOT), "show", f"{pin.previous_release}:backend/app/models.py"],
            capture_output=True, text=True,
        )
        if shown.returncode != 0:  # pragma: no cover - a shallow clone without the pin
            self.skipTest("the pinned release is not in this clone")
        with tempfile.TemporaryDirectory() as tmp:
            previous = _previous_backend(tmp, shown.stdout)
            self.assertTrue(lane.previous_defines(previous, lane.DEFINES_RISK_INPUTS))
            self.assertTrue(lane.previous_defines(previous, lane.DEFINES_MFA_LOCKOUT))
            self.assertIn("input_rate_per_million", shown.stdout)
            self.assertIn("misc: dict[str, Any]", shown.stdout, "misc is a free dictionary in N-1")

    def test_release_n_serves_every_plant_back(self) -> None:
        docs = _plants()
        stored = {"username": lane.LOCKED_USER, **_LOCKOUT}
        instance = _round16_lane(docs, stored_user=stored)
        good = _round16_responses(docs, recorded=True, comment=False, display_name="")
        boot = _FakeBoot("release-n", good)
        instance.assert_risk_case(boot, recorded=True)  # type: ignore[arg-type]
        instance.assert_usage_rates(boot)  # type: ignore[arg-type]
        instance.assert_locked_user(boot, kept=True, display_name="")  # type: ignore[arg-type]
        instance.assert_marker(boot)  # type: ignore[arg-type]

        base = f"/api/cases/{lane.RISK_CASE_ID}"
        for key, value in (
            (("GET", base), (200, _risk_case(docs, inputs=False))),
            (("GET", f"{base}/stages"), (200, _stages("current_preferences"))),
        ):
            broken = dict(good)
            broken[key] = value
            with self.assertRaises(lane.LaneFailure, msg=str(key)):
                instance.assert_risk_case(_FakeBoot("release-n", broken), recorded=True)  # type: ignore[arg-type]
        unrated = dict(good)
        unrated[("GET", f"{base}/usage")] = (200, {"rows": [{
            k: v for k, v in docs["usage"].items() if k not in lane.USAGE_RATE_FIELDS
        }], "reconciles": True})
        with self.assertRaises(lane.LaneFailure):
            instance.assert_usage_rates(_FakeBoot("release-n", unrated))  # type: ignore[arg-type]
        unlocked = _round16_lane(docs, stored_user={"username": lane.LOCKED_USER, "mfa_failed_count": 0, "mfa_locked_until": ""})
        with self.assertRaises(lane.LaneFailure):
            unlocked.assert_locked_user(_FakeBoot("release-n", good), kept=True, display_name="")  # type: ignore[arg-type]
        no_marker = dict(good)
        no_marker[("GET", "/api/prefs/user")] = (200, {"misc": {}})
        with self.assertRaises(lane.LaneFailure):
            instance.assert_marker(_FakeBoot("release-n", no_marker))  # type: ignore[arg-type]

    def test_release_n_minus_1_reads_each_plant_then_rewrites_them(self) -> None:
        docs = _plants()
        instance = _round16_lane(docs, stored_user=None)
        responses = _round16_responses(docs, recorded=False, comment=False, display_name="")
        boot = _FakeBoot("release-n-1", responses)
        instance.round16_on_previous(boot)  # type: ignore[arg-type]
        writes = [call[:2] for call in boot.calls if call[0] in ("POST", "PUT")]
        self.assertEqual(writes, [
            ("POST", f"/api/cases/{lane.RISK_CASE_ID}/comment"),
            ("PUT", f"/api/users/{lane.LOCKED_USER}"),
            ("PUT", "/api/prefs/user"),
        ])
        bodies = {call[1]: call[2] for call in boot.calls if call[0] in ("POST", "PUT")}
        self.assertEqual(bodies[f"/api/users/{lane.LOCKED_USER}"], {"display_name": lane.LOCKED_USER_DISPLAY_NAME})
        self.assertEqual(bodies["/api/prefs/user"], {"theme_mode": lane.PREVIOUS_THEME})
        self.assertEqual(bodies[f"/api/cases/{lane.RISK_CASE_ID}/comment"]["body"], lane.RISK_COMMENT)

        for key, value in (
            (("GET", f"/api/usage/summary?case_id={lane.RISK_CASE_ID}&window_hours=24"),
             (200, {"call_count": 0, "total_cost": 0.0})),
            (("GET", "/api/users"), (200, {"users": []})),
            (("GET", "/api/prefs/user"), (200, {"misc": {}})),
            (("GET", f"/api/cases/{lane.RISK_CASE_ID}"), (404, {"detail": "Case not found"})),
        ):
            broken = dict(responses)
            broken[key] = value
            with self.assertRaises(lane.LaneFailure, msg=str(key)):
                instance.round16_on_previous(_FakeBoot("release-n-1", broken))  # type: ignore[arg-type]

    def test_release_n_again_reads_the_rewritten_case_as_not_recorded(self) -> None:
        """Against an N-1 that defines none of the fields (the pinned release): the
        inputs are gone, today's weights apply, the score holds; the counter is reset;
        the rates and the marker survive."""
        docs = _plants()
        with tempfile.TemporaryDirectory() as tmp:
            older = _previous_backend(tmp, "class RiskBreakdown(BaseModel):")
            reset = {"username": lane.LOCKED_USER, "mfa_failed_count": 0, "mfa_locked_until": ""}
            instance = _round16_lane(docs, stored_user=reset, previous=older)
            good = _round16_responses(
                docs, recorded=False, comment=True, display_name=lane.LOCKED_USER_DISPLAY_NAME,
                theme=lane.PREVIOUS_THEME,
            )
            lines = instance.assert_round16_return(_FakeBoot("release-n-again", good))  # type: ignore[arg-type]
            self.assertIn("not recorded", lines[0])
            self.assertIn("reset the lockout counter", lines[2])

            base = f"/api/cases/{lane.RISK_CASE_ID}"
            breaks = {
                "inputs survived a rewrite that drops them": (("GET", base), (200, _risk_case(docs, inputs=True, comment=True))),
                "today's weights not used": (("GET", f"{base}/stages"), (200, _stages("recorded_at_scoring"))),
                "the score moved": (("GET", base), (200, _risk_case(docs, inputs=False, comment=True, risk_score=1.0))),
                "N-1's save is missing": (("GET", base), (200, _risk_case(docs, inputs=False))),
                "the rates were lost": (("GET", f"{base}/usage"), (200, {"rows": [{"cost": docs["cost"]}], "reconciles": True})),
                "the marker was lost": (("GET", "/api/prefs/user"), (200, {"theme_mode": "dark", "misc": {}})),
                "N-1's theme is missing": (("GET", "/api/prefs/user"), (200, {"theme_mode": "system", "misc": {
                    lane.WHATS_NEW_SEEN_KEY: lane.whats_new_marker(), lane.WHATS_NEW_AUTO_KEY: False}})),
                "N-1's display name is missing": (("GET", "/api/users"), (200, {"users": [
                    {"username": lane.LOCKED_USER, "display_name": ""}]})),
            }
            for reason, (key, value) in breaks.items():
                broken = dict(good)
                broken[key] = value
                with self.assertRaises(lane.LaneFailure, msg=reason):
                    instance.assert_round16_return(_FakeBoot("release-n-again", broken))  # type: ignore[arg-type]
            kept_counter = _round16_lane(docs, stored_user={"username": lane.LOCKED_USER, **_LOCKOUT}, previous=older)
            with self.assertRaises(lane.LaneFailure, msg="the counter must read reset"):
                kept_counter.assert_round16_return(_FakeBoot("release-n-again", good))  # type: ignore[arg-type]
            gone = _round16_lane(docs, stored_user=None, previous=older)
            with self.assertRaises(lane.LaneFailure, msg="the account must still load"):
                gone.assert_round16_return(_FakeBoot("release-n-again", good))  # type: ignore[arg-type]

    def test_release_n_again_requires_an_n_minus_1_that_defines_a_field_to_keep_it(self) -> None:
        """The self-forward scenario (this checkout as N-1): nothing may be lost."""
        docs = _plants()
        instance = _round16_lane(docs, stored_user={"username": lane.LOCKED_USER, **_LOCKOUT})
        kept = _round16_responses(
            docs, recorded=True, comment=True, display_name=lane.LOCKED_USER_DISPLAY_NAME,
            theme=lane.PREVIOUS_THEME,
        )
        lines = instance.assert_round16_return(_FakeBoot("release-n-again", kept))  # type: ignore[arg-type]
        self.assertIn("kept its recorded inputs", lines[0])
        self.assertIn("survived", lines[2])
        dropped = _round16_responses(
            docs, recorded=False, comment=True, display_name=lane.LOCKED_USER_DISPLAY_NAME,
            theme=lane.PREVIOUS_THEME,
        )
        with self.assertRaises(lane.LaneFailure):
            instance.assert_round16_return(_FakeBoot("release-n-again", dropped))  # type: ignore[arg-type]
        reset = _round16_lane(docs, stored_user={"username": lane.LOCKED_USER, "mfa_failed_count": 0, "mfa_locked_until": ""})
        with self.assertRaises(lane.LaneFailure):
            reset.assert_round16_return(_FakeBoot("release-n-again", kept))  # type: ignore[arg-type]

    def test_each_phase_carries_the_round16_step_unconditionally(self) -> None:
        import inspect

        phase_n = inspect.getsource(lane.Lane.phase_n)
        self.assertLess(phase_n.index("self.plant_round16(boot)"), phase_n.index("self.stop(boot)"))
        self.assertLess(phase_n.index("self.plant_review_case(boot)"), phase_n.index("self.plant_round16(boot)"))
        previous = inspect.getsource(lane.Lane.phase_previous)
        self.assertLess(previous.index("self.round16_on_previous(boot)"), previous.index("self.stop(boot)"))
        back = inspect.getsource(lane.Lane.phase_return)
        self.assertLess(back.index("self.assert_round16_return(boot)"), back.index("self.stop(boot)"))
        self.assertIn("self.results.extend(round16)", back)
        self.assertNotIn("forward_contract", phase_n + previous + back)
        plant = inspect.getsource(lane.Lane.plant_round16)
        for call in ("self.assert_risk_case(boot, recorded=True)", "self.assert_usage_rates(boot)",
                     "self.assert_locked_user(boot, kept=True", "self.assert_marker(boot)"):
            self.assertIn(call, plant)

    def test_the_plant_is_written_through_n_and_the_marker_through_its_route(self) -> None:
        docs = _plants()
        instance = _round16_lane(docs, stored_user={"username": lane.LOCKED_USER, **_LOCKOUT})
        expected = _expected(docs)
        planted: list[str] = []

        async def plant() -> dict:
            planted.append("stores")
            return {key: expected[key] for key in ("factors", "inputs", "cost", "rates", "lockout")}

        instance._plant_round16 = plant  # type: ignore[method-assign]
        boot = _FakeBoot("release-n", _round16_responses(docs, recorded=True, comment=False, display_name=""))
        instance.plant_round16(boot)  # type: ignore[arg-type]
        self.assertEqual(planted, ["stores"])
        puts = [call for call in boot.calls if call[0] == "PUT"]
        self.assertEqual(puts, [("PUT", "/api/prefs/user", {"misc": {
            lane.WHATS_NEW_SEEN_KEY: lane.whats_new_marker(), lane.WHATS_NEW_AUTO_KEY: False,
        }})])
        self.assertEqual(instance.round16["marker"], lane.whats_new_marker())


def _long_definition() -> dict:
    """The Round 17 plant built from this checkout's built-in, as N would build it."""
    with _Backend():
        from app.engine.runbook_model import builtin_runbook

        item = builtin_runbook(lane.LONG_RUNBOOK_BASE)
        assert item is not None
        return lane.long_guidance_definition(item.definition.model_dump(mode="json"))


_LONG = {"version": 1, "content_hash": "sha256:rollback-lane-long", "prompt_chars": 7_819}


def _long_detail(budget: int, *, prompt_chars: int = _LONG["prompt_chars"], **live: object) -> dict:
    return {
        "summary": {"id": lane.LONG_RUNBOOK_ID, "over_guidance_budget": prompt_chars > budget},
        "live": {"version": _LONG["version"], "content_hash": _LONG["content_hash"],
                 "prompt_chars": prompt_chars, **live},
        "prompt_budget": budget,
        "revision": 2,
    }


def _settings(budget: int | None) -> dict:
    runbooks: dict = dict(lane.RUNBOOK_CHOICES)
    if budget is not None:
        runbooks[lane.GUIDANCE_SETTING_KEY] = budget
    return {"prefs": {"runbooks": runbooks}}


def _round17_responses(budget: int) -> dict:
    base = {"live": {"definition": {"id": lane.LONG_RUNBOOK_BASE, "title": "Base", "steps": []}}}
    return {
        ("PUT", "/api/settings"): (200, {"ok": True}),
        ("GET", f"/api/runbooks/{lane.LONG_RUNBOOK_BASE}"): (200, base),
        ("POST", "/api/runbooks"): (201, {"draft": {"version": 1, "content_hash": _LONG["content_hash"]}, "revision": 1}),
        ("POST", f"/api/runbooks/{lane.LONG_RUNBOOK_ID}/publish"): (200, _long_detail(budget)),
        ("GET", "/api/settings"): (200, _settings(budget)),
        ("GET", f"/api/runbooks/{lane.LONG_RUNBOOK_ID}"): (200, _long_detail(budget)),
    }


def _round17_lane(previous: Path | None = None) -> "lane.Lane":
    instance = _bare_lane()
    instance.round17 = dict(_LONG)
    instance.previous_backend = previous or lane.BACKEND
    return instance


def _previous_files(tmp: str, files: dict) -> Path:
    """A previous release's backend holding ``files`` (paths under ``app/``)."""
    backend = Path(tmp) / "backend"
    for name, text in files.items():
        path = backend / "app" / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")
    return backend


class Round17PlantTests(unittest.TestCase):
    """Round 17: N publishes a runbook whose investigator guidance is over the default
    limit under a raised limit; N-1 reads both; N reads the runbook unchanged and the
    limit kept (N-1 defines it or keeps unknown preference keys) or the default."""

    def test_the_long_runbook_is_valid_on_n_and_over_the_default_limit(self) -> None:
        definition = _long_definition()
        with _Backend():
            from app.engine import runbook_catalog as catalog
            from app.engine.runbook_model import prompt_chars, validate_runbook
            from app.models import RunbookDefinition

            parsed = RunbookDefinition.model_validate(definition)
            self.assertEqual(catalog.draft_blocking_issues(parsed, origin="operator"), [])
            self.assertEqual(validate_runbook(parsed, origin="operator", version=1), [])
            chars = prompt_chars(parsed, 1)
        self.assertGreater(chars, lane.GUIDANCE_DEFAULT)
        self.assertLessEqual(chars, lane.GUIDANCE_SETTING)
        self.assertGreater(lane.GUIDANCE_DEFAULT, lane.GUIDANCE_FLOOR)
        self.assertEqual(definition["id"], lane.LONG_RUNBOOK_ID)

    def test_every_field_of_the_long_runbook_is_within_the_previous_field_limits(self) -> None:
        """So N-1 (0.2.0 and the pinned release) reads it as any other runbook."""
        definition = _long_definition()
        steps = definition["steps"]
        self.assertLessEqual(len(steps), lane.PREVIOUS_MAX_STEPS)
        self.assertLessEqual(len(definition["title"]), 120)
        self.assertEqual(len({s["id"] for s in steps}), len(steps))
        for step in steps:
            self.assertLessEqual(len(step["title"]), lane.PREVIOUS_STEP_TITLE_CHARS, step["id"])
            for key in ("focus", "escalate_if", "benign_if"):
                self.assertLessEqual(len(step.get(key) or ""), lane.PREVIOUS_GUIDANCE_FIELD_CHARS, (step["id"], key))
        phases = [s["phase"] for s in steps]
        order = ["triage", "investigate", "contain", "eradicate", "recover", "close"]
        self.assertEqual(phases, sorted(phases, key=order.index), "the added steps keep the phases in order")

    def test_previous_defines_reads_the_named_module_and_the_pinned_release_keeps_unknown_keys(self) -> None:
        import subprocess

        self.assertTrue(lane.previous_defines(lane.BACKEND, lane.DEFINES_GUIDANCE_SETTING, module="config.py"))
        self.assertTrue(lane.previous_keeps_unknown_preferences(lane.BACKEND))
        pin = lane.load_pin()
        shown = subprocess.run(
            ["git", "-C", str(ROOT), "show", f"{pin.previous_release}:backend/app/config.py"],
            capture_output=True, text=True,
        )
        if shown.returncode != 0:  # pragma: no cover - a shallow clone without the pin
            self.skipTest("the pinned release is not in this clone")
        roundtrip = subprocess.run(
            ["git", "-C", str(ROOT), "cat-file", "-e", f"{pin.previous_release}:backend/app/preferences_roundtrip.py"],
            capture_output=True,
        )
        with tempfile.TemporaryDirectory() as tmp:
            files = {"config.py": shown.stdout, "models.py": ""}
            if roundtrip.returncode == 0:
                files["preferences_roundtrip.py"] = ""
            previous = _previous_files(tmp, files)
            self.assertFalse(lane.previous_defines(previous, lane.DEFINES_GUIDANCE_SETTING, module="config.py"))
            self.assertTrue(lane.previous_keeps_unknown_preferences(previous),
                            "the pinned release (v0.2.0) keeps unknown preference keys when it saves")
        with self.assertRaises(lane.LaneFailure):
            lane.previous_defines(Path("/nonexistent/backend"), lane.DEFINES_GUIDANCE_SETTING, module="config.py")

    def test_release_n_raises_the_limit_then_creates_and_publishes_the_runbook(self) -> None:
        instance = _round17_lane()
        instance.round17 = {}
        responses = _round17_responses(lane.GUIDANCE_SETTING)
        boot = _FakeBoot("release-n", responses)
        instance.plant_round17(boot)  # type: ignore[arg-type]
        writes = [call for call in boot.calls if call[0] in ("POST", "PUT")]
        self.assertEqual([call[:2] for call in writes], [
            ("PUT", "/api/settings"),
            ("POST", "/api/runbooks"),
            ("POST", f"/api/runbooks/{lane.LONG_RUNBOOK_ID}/publish"),
        ])
        self.assertEqual(writes[0][2], {"runbooks": {lane.GUIDANCE_SETTING_KEY: lane.GUIDANCE_SETTING}})
        self.assertEqual(writes[1][2]["definition"]["id"], lane.LONG_RUNBOOK_ID)
        self.assertEqual(writes[2][2], {"version": 1, "expected_revision": 1, "content_hash": _LONG["content_hash"]})
        self.assertEqual(instance.round17, _LONG)

        breaks = {
            "the limit was not raised": (("GET", "/api/settings"), (200, _settings(lane.GUIDANCE_DEFAULT))),
            "the runbook is under the default": (
                ("POST", f"/api/runbooks/{lane.LONG_RUNBOOK_ID}/publish"),
                (200, _long_detail(lane.GUIDANCE_SETTING, prompt_chars=lane.GUIDANCE_DEFAULT))),
            "the publish was refused": (
                ("POST", f"/api/runbooks/{lane.LONG_RUNBOOK_ID}/publish"), (409, {"detail": "runbook_conflict"})),
            "the create was refused": (("POST", "/api/runbooks"), (422, {"detail": "runbook_invalid"})),
            "the settings write was refused": (("PUT", "/api/settings"), (422, {"detail": "out of range"})),
            "the runbook is flagged under the raised limit": (
                ("GET", f"/api/runbooks/{lane.LONG_RUNBOOK_ID}"),
                (200, {**_long_detail(lane.GUIDANCE_SETTING), "summary": {"over_guidance_budget": True}})),
            "the runbook choices were lost": (("GET", "/api/settings"), (200, {"prefs": {"runbooks": {
                lane.GUIDANCE_SETTING_KEY: lane.GUIDANCE_SETTING}}})),
        }
        for reason, (key, value) in breaks.items():
            broken = dict(responses)
            broken[key] = value
            with self.assertRaises(lane.LaneFailure, msg=reason):
                _round17_lane().plant_round17(_FakeBoot("release-n", broken))  # type: ignore[arg-type]

    def test_release_n_minus_1_reads_the_runbook_and_the_settings_and_writes_nothing(self) -> None:
        instance = _round17_lane()
        responses = _round17_responses(lane.GUIDANCE_SETTING)
        boot = _FakeBoot("release-n-1", responses)
        instance.round17_on_previous(boot)  # type: ignore[arg-type]
        self.assertEqual(boot.calls, [("GET", f"/api/runbooks/{lane.LONG_RUNBOOK_ID}"), ("GET", "/api/settings")])
        for key, value in (
            (("GET", f"/api/runbooks/{lane.LONG_RUNBOOK_ID}"), (404, {"detail": "runbook_not_found"})),
            (("GET", f"/api/runbooks/{lane.LONG_RUNBOOK_ID}"), (200, {"live": None})),
            (("GET", f"/api/runbooks/{lane.LONG_RUNBOOK_ID}"),
             (200, _long_detail(lane.GUIDANCE_SETTING, content_hash="sha256:other"))),
            (("GET", "/api/settings"), (500, {"detail": "boom"})),
        ):
            broken = dict(responses)
            broken[key] = value
            with self.assertRaises(lane.LaneFailure, msg=str(key)):
                instance.round17_on_previous(_FakeBoot("release-n-1", broken))  # type: ignore[arg-type]

    def test_release_n_again_reads_the_limit_kept_when_n_minus_1_defines_or_keeps_it(self) -> None:
        kept = _round17_responses(lane.GUIDANCE_SETTING)
        dropped = _round17_responses(lane.GUIDANCE_DEFAULT)
        # This checkout as N-1 (the self-forward scenario): the limit must survive.
        lines = _round17_lane().assert_round17_return(_FakeBoot("release-n-again", kept))  # type: ignore[arg-type]
        self.assertIn("survived", lines[0])
        with self.assertRaises(lane.LaneFailure, msg="a defining N-1 must keep the limit"):
            _round17_lane().assert_round17_return(_FakeBoot("release-n-again", dropped))  # type: ignore[arg-type]
        with tempfile.TemporaryDirectory() as tmp:
            # 0.2.0 does not define the limit but keeps unknown preference keys.
            carries = _previous_files(tmp, {"config.py": "class RunbookConfig(BaseModel):\n", "models.py": "",
                                            "preferences_roundtrip.py": ""})
            lines = _round17_lane(carries).assert_round17_return(_FakeBoot("release-n-again", kept))  # type: ignore[arg-type]
            self.assertIn("survived", lines[0])
            with self.assertRaises(lane.LaneFailure):
                _round17_lane(carries).assert_round17_return(_FakeBoot("release-n-again", dropped))  # type: ignore[arg-type]

    def test_release_n_again_reads_the_default_after_an_older_rewrite_and_flags_the_runbook(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            older = _previous_files(tmp, {"config.py": "class RunbookConfig(BaseModel):\n", "models.py": ""})
            dropped = _round17_responses(lane.GUIDANCE_DEFAULT)
            lines = _round17_lane(older).assert_round17_return(_FakeBoot("release-n-again", dropped))  # type: ignore[arg-type]
            self.assertIn("reads the default", lines[0])
            self.assertIn("people only", lines[0])
            detail = dropped[("GET", f"/api/runbooks/{lane.LONG_RUNBOOK_ID}")][1]
            self.assertIs(detail["summary"]["over_guidance_budget"], True)
            with self.assertRaises(lane.LaneFailure, msg="an older N-1 cannot have kept the limit"):
                _round17_lane(older).assert_round17_return(  # type: ignore[arg-type]
                    _FakeBoot("release-n-again", _round17_responses(lane.GUIDANCE_SETTING)))
            unflagged = dict(dropped)
            unflagged[("GET", f"/api/runbooks/{lane.LONG_RUNBOOK_ID}")] = (
                200, {**_long_detail(lane.GUIDANCE_DEFAULT), "summary": {"over_guidance_budget": False}})
            with self.assertRaises(lane.LaneFailure, msg="over the default, the runbook is people only"):
                _round17_lane(older).assert_round17_return(_FakeBoot("release-n-again", unflagged))  # type: ignore[arg-type]
            changed = dict(dropped)
            changed[("GET", f"/api/runbooks/{lane.LONG_RUNBOOK_ID}")] = (
                200, _long_detail(lane.GUIDANCE_DEFAULT, version=2))
            with self.assertRaises(lane.LaneFailure, msg="the live version must be the one N published"):
                _round17_lane(older).assert_round17_return(_FakeBoot("release-n-again", changed))  # type: ignore[arg-type]

    def test_each_phase_carries_the_round17_step_unconditionally(self) -> None:
        import inspect

        phase_n = inspect.getsource(lane.Lane.phase_n)
        self.assertLess(phase_n.index("self.plant_round16(boot)"), phase_n.index("self.plant_round17(boot)"))
        self.assertLess(phase_n.index("self.plant_round17(boot)"), phase_n.index("self.stop(boot)"))
        previous = inspect.getsource(lane.Lane.phase_previous)
        self.assertLess(previous.index("self.round17_on_previous(boot)"), previous.index("self.stop(boot)"))
        back = inspect.getsource(lane.Lane.phase_return)
        self.assertLess(back.index("self.assert_round17_return(boot)"), back.index("self.stop(boot)"))
        self.assertIn("self.results.extend(round17)", back)
        self.assertNotIn("forward_contract", phase_n + previous + back)


# --------------------------------------------------------------------------- #
# Round 19 (REL-D16): the Event activity case fields, events_routing and a stored
# Test connection report.
# --------------------------------------------------------------------------- #
_NOW_MS = 1_765_000_000_000


def _events_case(*, kept: bool = True, comment: bool = False) -> dict:
    """The Event activity case as N serves it: planted (``kept``) or after a rewrite by a
    release that does not define the Round 19 fields (the validator lifts the count)."""
    case = lane.events_case_doc(_NOW_MS)
    if not kept:
        for key in lane.EVENTS_FIELDS:
            case.pop(key, None)
        case.update({"member_count": lane.EVENTS_RETAINED, "member_event_millis": [],
                     "member_floor_millis": 0, "origin_role": None, "routing": None})
    case["comments"] = [{"author": "rollback-lane", "body": lane.EVENTS_COMMENT}] if comment else []
    return case


def _forwarding(*, kept: bool) -> dict:
    return {
        "gate": "unknown",
        "origin_role": lane.EVENTS_ROLE if kept else None,
        "recorded": {"gate": "no_signal", "mode": "signal"} if kept else None,
    }


def _round19_expected() -> dict:
    case = lane.events_case_doc(_NOW_MS)
    report = lane.source_test_report("2026-12-16T00:00:00+00:00")
    stored = {"schema": 1, "source_test_store": "source_tests", "_rev": 1, "source_test_json": "{}"}
    return {"fields": lane.events_fields(case), "keys": list(case["member_event_keys"]),
            "report": report, "stored": stored}


def _round19_responses(*, kept: bool, routing_kept: bool, comment: bool) -> dict:
    expected = _round19_expected()
    base = f"/api/cases/{lane.EVENTS_CASE_ID}"
    routing = dict(lane.EVENTS_ROUTING_CHOICES if routing_kept else lane.EVENTS_ROUTING_DEFAULTS)
    return {
        ("GET", base): (200, _events_case(kept=kept, comment=comment)),
        ("GET", f"{base}/forwarding"): (200, _forwarding(kept=kept)),
        ("POST", f"{base}/comment"): (200, {"ok": True}),
        ("GET", "/api/settings"): (200, {"prefs": {"events_routing": routing}}),
        ("PUT", "/api/settings"): (200, {"ok": True}),
        ("GET", f"/api/sources/{lane.SOURCE_TEST_SOURCE_ID}/test"): (200, expected["report"]),
    }


def _round19_lane(previous: Path | None = None, *, stored: object = None) -> "lane.Lane":
    instance = _bare_lane()
    instance.round19 = _round19_expected()
    instance.previous_backend = previous or lane.BACKEND
    document = instance.round19["stored"] if stored is None else stored

    async def read() -> object:
        return document

    instance._stored_source_test = read  # type: ignore[method-assign]
    return instance


class Round19PlantTests(unittest.TestCase):
    """REL-D16: N writes the Round 19 case fields, ``events_routing`` and a source test
    report; N-1 reads the case and saves it; N reads what each rewrite left."""

    def test_the_pin_is_v0_2_0_with_the_forward_contract(self) -> None:
        pin = lane.load_pin()
        self.assertEqual(pin.previous_release, "57eab67601ea04d8fe21932cca55c2799530f169")
        self.assertTrue(pin.forward_contract)

    def test_the_events_case_counts_more_members_than_it_keeps(self) -> None:
        try:
            with _Backend():
                from app.models import Case
        except ImportError:  # pragma: no cover
            self.skipTest("the backend's dependencies are not installed")
        case = Case.model_validate(lane.events_case_doc(_NOW_MS))
        self.assertEqual(case.member_count, lane.EVENTS_MEMBER_COUNT)
        self.assertEqual(len(case.member_event_keys), lane.EVENTS_RETAINED)
        self.assertGreater(lane.EVENTS_MEMBER_COUNT, lane.EVENTS_RETAINED)
        self.assertEqual(case.origin_role, lane.EVENTS_ROLE)
        self.assertIsNotNone(case.routing)
        self.assertEqual(case.routing.gate, "no_signal")  # type: ignore[union-attr]
        self.assertEqual(len(case.member_event_millis), lane.EVENTS_RETAINED)
        # What a release that does not define the fields leaves: the validator holds the
        # count up to the retained list, and the rest reads absent.
        dropped = {k: v for k, v in lane.events_case_doc(_NOW_MS).items() if k not in lane.EVENTS_FIELDS}
        older = Case.model_validate(dropped)
        self.assertEqual(older.member_count, lane.EVENTS_RETAINED)
        self.assertIsNone(older.origin_role)
        self.assertIsNone(older.routing)

    def test_the_source_test_plant_is_a_report_the_store_accepts(self) -> None:
        try:
            with _Backend():
                from app.models_sources import SourceTestReport
        except ImportError:  # pragma: no cover
            self.skipTest("the backend's dependencies are not installed")
        report = SourceTestReport.model_validate(lane.source_test_report("2026-12-16T00:00:00+00:00"))
        self.assertEqual(report.source_id, lane.SOURCE_TEST_SOURCE_ID)
        self.assertEqual({c.id for c in report.checks}, {"C1", "C16"})

    def test_the_routing_choices_are_ones_the_settings_route_accepts(self) -> None:
        try:
            with _Backend():
                from app.config import EVENTS_ROUTING_INT_BOUNDS, EventsRoutingConfig
        except ImportError:  # pragma: no cover
            self.skipTest("the backend's dependencies are not installed")
        chosen = EventsRoutingConfig.model_validate(lane.EVENTS_ROUTING_CHOICES)
        defaults = EventsRoutingConfig()
        for key, value in lane.EVENTS_ROUTING_DEFAULTS.items():
            self.assertEqual(getattr(defaults, key), value, key)
            self.assertNotEqual(getattr(chosen, key), value, key)
        low, high, _default = EVENTS_ROUTING_INT_BOUNDS["asset_cooldown_hours"]
        self.assertTrue(low <= lane.EVENTS_ROUTING_CHOICES["asset_cooldown_hours"] <= high)

    def test_release_n_serves_every_plant_back(self) -> None:
        good = _round19_responses(kept=True, routing_kept=True, comment=False)
        instance = _round19_lane()
        boot = _FakeBoot("release-n", good)
        instance.assert_events_case(boot, kept=True)  # type: ignore[arg-type]
        instance.assert_events_routing(boot, kept=True)  # type: ignore[arg-type]
        instance.assert_source_test(boot)  # type: ignore[arg-type]
        base = f"/api/cases/{lane.EVENTS_CASE_ID}"
        breaks = {
            "the count fell to the list": (("GET", base), (200, _events_case(kept=False))),
            "the recorded decision is gone": (("GET", f"{base}/forwarding"), (200, _forwarding(kept=False))),
            "the routing choices are gone": (("GET", "/api/settings"), (200, {"prefs": {"events_routing": {}}})),
            "the report reads differently": (
                ("GET", f"/api/sources/{lane.SOURCE_TEST_SOURCE_ID}/test"), (200, {"overall": "ready"})),
        }
        for reason, (key, value) in breaks.items():
            broken = dict(good)
            broken[key] = value
            with self.assertRaises(lane.LaneFailure, msg=reason):
                probe = _FakeBoot("release-n", broken)
                instance.assert_events_case(probe, kept=True)  # type: ignore[arg-type]
                instance.assert_events_routing(probe, kept=True)  # type: ignore[arg-type]
                instance.assert_source_test(probe)  # type: ignore[arg-type]
        changed = _round19_lane(stored={"schema": 1, "_rev": 2})
        with self.assertRaises(lane.LaneFailure, msg="the stored document must be byte-stable"):
            changed.assert_source_test(_FakeBoot("release-n", good))  # type: ignore[arg-type]

    def test_release_n_minus_1_reads_the_case_then_saves_it(self) -> None:
        responses = _round19_responses(kept=True, routing_kept=True, comment=False)
        boot = _FakeBoot("release-n-1", responses)
        _round19_lane().round19_on_previous(boot)  # type: ignore[arg-type]
        writes = [call for call in boot.calls if call[0] in ("POST", "PUT")]
        self.assertEqual([call[:2] for call in writes], [("POST", f"/api/cases/{lane.EVENTS_CASE_ID}/comment")])
        self.assertEqual(writes[0][2]["body"], lane.EVENTS_COMMENT)
        broken = dict(responses)
        broken[("GET", f"/api/cases/{lane.EVENTS_CASE_ID}")] = (404, {"detail": "Case not found"})
        with self.assertRaises(lane.LaneFailure):
            _round19_lane().round19_on_previous(_FakeBoot("release-n-1", broken))  # type: ignore[arg-type]

    def test_release_n_again_after_an_n_minus_1_that_does_not_define_the_fields(self) -> None:
        """v0.2.0 (the pin): the case fields are dropped and the count reads the retained
        list; the routing choices survive because 0.2.0 keeps unknown preference keys."""
        with tempfile.TemporaryDirectory() as tmp:
            v020 = _previous_files(tmp, {"models.py": "class Case(BaseModel):\n", "config.py": "",
                                         "preferences_roundtrip.py": ""})
            good = _round19_responses(kept=False, routing_kept=True, comment=True)
            lines = _round19_lane(v020).assert_round19_return(_FakeBoot("release-n-again", good))  # type: ignore[arg-type]
            self.assertIn("member_count reads the retained list", lines[0])
            self.assertIn("survived", lines[1])
            self.assertIn("unchanged", lines[2])
            base = f"/api/cases/{lane.EVENTS_CASE_ID}"
            breaks = {
                "the fields survived a rewrite that drops them": (("GET", base), (200, _events_case(kept=True, comment=True))),
                "N-1's save is missing": (("GET", base), (200, _events_case(kept=False))),
                "the forwarding read still names a decision": (("GET", f"{base}/forwarding"), (200, _forwarding(kept=True))),
                "the routing choices were lost": (("GET", "/api/settings"), (200, {"prefs": {"events_routing": dict(lane.EVENTS_ROUTING_DEFAULTS)}})),
            }
            for reason, (key, value) in breaks.items():
                broken = dict(good)
                broken[key] = value
                with self.assertRaises(lane.LaneFailure, msg=reason):
                    _round19_lane(v020).assert_round19_return(_FakeBoot("release-n-again", broken))  # type: ignore[arg-type]
            below = _events_case(kept=False, comment=True)
            below["member_count"] = lane.EVENTS_RETAINED - 1
            broken = dict(good)
            broken[("GET", base)] = (200, below)
            with self.assertRaises(lane.LaneFailure, msg="member_count never reads below the list"):
                _round19_lane(v020).assert_round19_return(_FakeBoot("release-n-again", broken))  # type: ignore[arg-type]
            older = _previous_files(tmp + "/older", {"models.py": "", "config.py": ""})
            reset = _round19_responses(kept=False, routing_kept=False, comment=True)
            lines = _round19_lane(older).assert_round19_return(_FakeBoot("release-n-again", reset))  # type: ignore[arg-type]
            self.assertIn("reset events_routing", lines[1])

    def test_release_n_again_requires_a_defining_n_minus_1_to_keep_every_field(self) -> None:
        """The self-forward scenario (this checkout as N-1): nothing may be lost."""
        kept = _round19_responses(kept=True, routing_kept=True, comment=True)
        lines = _round19_lane().assert_round19_return(_FakeBoot("release-n-again", kept))  # type: ignore[arg-type]
        self.assertIn("kept member_count", lines[0])
        dropped = _round19_responses(kept=False, routing_kept=True, comment=True)
        with self.assertRaises(lane.LaneFailure):
            _round19_lane().assert_round19_return(_FakeBoot("release-n-again", dropped))  # type: ignore[arg-type]

    def test_this_checkout_defines_the_round19_fields_and_the_pin_does_not(self) -> None:
        import subprocess

        self.assertTrue(lane.previous_defines(lane.BACKEND, lane.DEFINES_MEMBER_COUNT))
        self.assertTrue(lane.previous_defines(lane.BACKEND, lane.DEFINES_EVENTS_ROUTING, module="config.py"))
        pin = lane.load_pin()
        shown = subprocess.run(
            ["git", "-C", str(ROOT), "show", f"{pin.previous_release}:backend/app/models.py"],
            capture_output=True, text=True,
        )
        if shown.returncode != 0:  # pragma: no cover - a shallow clone without the pin
            self.skipTest("the pinned release is not in this clone")
        self.assertNotIn(lane.DEFINES_MEMBER_COUNT, shown.stdout)

    def test_each_phase_carries_the_round19_step_unconditionally(self) -> None:
        import inspect

        phase_n = inspect.getsource(lane.Lane.phase_n)
        self.assertLess(phase_n.index("self.plant_round17(boot)"), phase_n.index("self.plant_round19(boot)"))
        self.assertLess(phase_n.index("self.plant_round19(boot)"), phase_n.index("self.stop(boot)"))
        previous = inspect.getsource(lane.Lane.phase_previous)
        self.assertLess(previous.index("self.round19_on_previous(boot)"), previous.index("self.stop(boot)"))
        back = inspect.getsource(lane.Lane.phase_return)
        self.assertLess(back.index("self.assert_round19_return(boot)"), back.index("self.stop(boot)"))
        self.assertIn("self.results.extend(round19)", back)
        self.assertNotIn("forward_contract", phase_n + previous + back)
        plant = inspect.getsource(lane.Lane._plant_round19)
        self.assertIn("SqlCaseRepository(engine)", plant)
        self.assertIn("source_test_store_for(SqlKVStore(engine)).put_report(", plant)
        self.assertIn('{"events_routing": dict(EVENTS_ROUTING_CHOICES)}', inspect.getsource(lane.Lane.plant_round19))


def _teams_settings(channel: object) -> dict:
    channels = [] if channel is None else [channel]
    return {"prefs": {"notifications": {"enabled": False, "channels": channels}}}


class Round21KgdPlantTests(unittest.TestCase):
    """KGD-D9: N saves a Teams channel whose free ``config`` names the Adaptive Card
    payload format; N-1 reads it and rewrites the preferences; N reads it back unchanged."""

    def test_the_planted_channel_is_one_the_settings_model_accepts(self) -> None:
        try:
            with _Backend():
                from app.config import NotificationChannelConfig
        except ImportError:  # pragma: no cover
            self.skipTest("the backend's dependencies are not installed")
        channel = NotificationChannelConfig.model_validate(lane.teams_channel())
        self.assertEqual(channel.id, lane.TEAMS_CHANNEL_ID)
        self.assertEqual(channel.type, "teams")
        self.assertEqual(channel.config, {"payload_format": "adaptive_card"})
        # No address in config and no secret: nothing is ever sent by the lane.
        self.assertNotIn("url", channel.config)
        self.assertEqual(channel.configured_secrets, [])

    def test_the_planted_channel_picks_the_adaptive_card(self) -> None:
        try:
            with _Backend():
                from app.notifications.webhook import TeamsChannel
        except ImportError:  # pragma: no cover
            self.skipTest("the backend's dependencies are not installed")
        self.assertEqual(lane.teams_channel()["config"]["payload_format"], lane.TEAMS_PAYLOAD_FORMAT)
        self.assertEqual(lane.TEAMS_PAYLOAD_FORMAT, "adaptive_card")
        self.assertIn('== "adaptive_card"', inspect_source(TeamsChannel.send))

    def test_the_channel_is_read_back_or_the_lane_fails(self) -> None:
        instance = _bare_lane()
        good = {("GET", "/api/settings"): (200, _teams_settings(lane.teams_channel())),
                ("PUT", "/api/settings"): (200, {"ok": True})}
        boot = _FakeBoot("release-n", good)
        instance.plant_round21_kgd(boot)  # type: ignore[arg-type]
        writes = [call for call in boot.calls if call[0] == "PUT"]
        self.assertEqual(writes, [("PUT", "/api/settings", {"notifications": {"channels": [lane.teams_channel()]}})])
        dropped = dict(lane.teams_channel(), config={})
        older = dict(lane.teams_channel(), config={"payload_format": "message_card"})
        for reason, settings in {
            "the channel is missing": _teams_settings(None),
            "the payload format was dropped": _teams_settings(dropped),
            "the payload format changed": _teams_settings(older),
        }.items():
            with self.assertRaises(lane.LaneFailure, msg=reason):
                instance.assert_teams_channel(_FakeBoot("release-n-again", {("GET", "/api/settings"): (200, settings)}))  # type: ignore[arg-type]
        with self.assertRaises(lane.LaneFailure, msg="a refused write fails the lane"):
            instance.plant_round21_kgd(_FakeBoot("release-n", {("PUT", "/api/settings"): (422, {"detail": "x"})}))  # type: ignore[arg-type]

    def test_each_phase_carries_the_round21_kgd_step_unconditionally(self) -> None:
        import inspect

        phase_n = inspect.getsource(lane.Lane.phase_n)
        self.assertLess(phase_n.index("self.plant_round20(boot)"), phase_n.index("self.plant_round21_kgd(boot)"))
        self.assertLess(phase_n.index("self.plant_round21_kgd(boot)"), phase_n.index("self.stop(boot)"))
        previous = inspect.getsource(lane.Lane.phase_previous)
        self.assertLess(previous.index("self.assert_teams_channel(boot)"), previous.index("self.stop(boot)"))
        back = inspect.getsource(lane.Lane.phase_return)
        self.assertLess(back.index("self.assert_teams_channel(boot)"), back.index("self.stop(boot)"))
        self.assertNotIn("forward_contract", phase_n + previous + back)


# --------------------------------------------------------------------------- #
# Round 21 (RBS D-27): selection facts and a pattern rule
# --------------------------------------------------------------------------- #
_SELECTION_NOW = "2026-12-23T08:00:00+00:00"
_SELECTION_BASE = {
    "id": lane.PATTERN_RUNBOOK_BASE,
    "title": "Scanning and reconnaissance",
    "applies_when": {"rule_ids": ["portscan"], "mitre": ["T1046"], "entity_types": ["ip"]},
    "steps": [{"id": "s1", "phase": "triage", "kind": "check", "title": "Read the scan"}],
}


def _selection_case(*, kept: bool = True, comment: bool = False) -> dict:
    """The selection case as a build serves it: planted (``kept``) or after a save by a
    release that does not define the selection facts."""
    case = lane.selection_case_doc(_SELECTION_NOW)
    if not kept:
        case.pop("selection_facts")
    case["comments"] = [{"author": "rollback-lane", "body": lane.SELECTION_COMMENT}] if comment else []
    return case


def _selection_read(*, recorded: bool) -> dict:
    return {
        "case_id": lane.SELECTION_CASE_ID, "facts_recorded": recorded,
        "note": None if recorded else "This case was created before selection facts were recorded.",
    }


def _pattern_detail() -> dict:
    return {"live": {"version": 1, "content_hash": "sha256:pattern",
                     "definition": lane.pattern_runbook_definition(_SELECTION_BASE)}}


def _preview(*, matched: bool) -> dict:
    gets = [{"case_id": lane.SELECTION_CASE_ID}] if matched else []
    return {"considered": 4, "gets_it": gets, "counts": {"gets_it": len(gets)}}


def _round21_responses(*, kept: bool, matched: bool, block_kept: bool, comment: bool) -> dict:
    base = f"/api/cases/{lane.SELECTION_CASE_ID}"
    min_score = lane.SELECTION_MIN_SCORE if block_kept else lane.SELECTION_MIN_SCORE_DEFAULT
    return {
        ("GET", base): (200, _selection_case(kept=kept, comment=comment)),
        ("GET", f"{base}/runbooks/selection"): (200, _selection_read(recorded=kept)),
        ("POST", f"{base}/comment"): (200, {"ok": True}),
        ("GET", f"/api/runbooks/{lane.PATTERN_RUNBOOK_ID}"): (200, _pattern_detail()),
        ("POST", "/api/runbooks/match-preview"): (200, _preview(matched=matched)),
        ("GET", "/api/settings"): (200, {"prefs": {"runbooks": {"selection": {"mode": "rules", "min_score": min_score}}}}),
        ("PUT", "/api/settings"): (200, {"ok": True}),
    }


def _round21_lane(previous: Path | None = None) -> "lane.Lane":
    instance = _bare_lane()
    instance.round21 = {
        "facts": lane.selection_fields(lane.selection_case_doc(_SELECTION_NOW)),
        "version": 1, "content_hash": "sha256:pattern",
    }
    instance.previous_backend = previous or lane.BACKEND
    return instance


class Round21RbsPlantTests(unittest.TestCase):
    """RBS D-27: N writes a case's selection facts, publishes a runbook with a ``pattern:``
    rule and changes ``runbooks.selection``; N-1 saves the case, reads the runbook and compares
    the pattern as a literal; N reads what each left."""

    def test_the_selection_case_carries_facts_the_model_keeps(self) -> None:
        try:
            with _Backend():
                from app.models import Case
        except ImportError:  # pragma: no cover
            self.skipTest("the backend's dependencies are not installed")
        case = Case.model_validate(lane.selection_case_doc(_SELECTION_NOW))
        self.assertIsNotNone(case.selection_facts)
        self.assertEqual(case.selection_facts.rule_names, [lane.SELECTION_RULE_NAME])  # type: ignore[union-attr]
        self.assertEqual(case.selection_facts.source_techniques, [lane.SELECTION_TECHNIQUE])  # type: ignore[union-attr]
        self.assertTrue(case.selection_facts.recorded_at)  # type: ignore[union-attr]
        self.assertEqual(
            lane.selection_fields(case.model_dump(mode="json")),
            lane.selection_fields(lane.selection_case_doc(_SELECTION_NOW)),
        )
        # What a release that does not define the facts leaves: none ("not recorded").
        older = {k: v for k, v in lane.selection_case_doc(_SELECTION_NOW).items() if k != "selection_facts"}
        self.assertIsNone(Case.model_validate(older).selection_facts)
        self.assertIsNone(lane.selection_fields(older))

    def test_the_pattern_matches_the_case_rule_and_no_other_planted_rule(self) -> None:
        try:
            with _Backend():
                from app.engine.runbook_match import glob_match
        except ImportError:  # pragma: no cover
            self.skipTest("the backend's dependencies are not installed")
        glob = lane.PATTERN_RULE.split(":", 1)[1]
        self.assertTrue(lane.PATTERN_RULE.startswith("pattern:"))
        self.assertTrue(glob_match(glob, lane.SELECTION_RULE))
        # A literal comparison (a build without the matcher) never equals the case's rule.
        self.assertNotEqual(lane.PATTERN_RULE, lane.SELECTION_RULE)
        others = ["rollback-lane-rule", *lane.RISK_RULES, "rollback-lane-event-rule"]
        self.assertFalse([rule for rule in others if glob_match(glob, rule)])

    def test_the_pattern_runbook_is_valid_on_n_and_within_0_2_0_limits(self) -> None:
        try:
            with _Backend():
                from app.engine import runbook_catalog as catalog
                from app.engine.runbook_model import builtin_runbook, validate_runbook
                from app.models import RunbookDefinition

                base = builtin_runbook(lane.PATTERN_RUNBOOK_BASE)
                self.assertIsNotNone(base)
                raw = lane.pattern_runbook_definition(base.definition.model_dump(mode="json"))  # type: ignore[union-attr]
                definition = RunbookDefinition.model_validate(raw)
                self.assertEqual(catalog.draft_blocking_issues(definition, origin="operator"), [])
                self.assertEqual(validate_runbook(definition, origin="operator", version=1), [])
        except ImportError:  # pragma: no cover
            self.skipTest("the backend's dependencies are not installed")
        self.assertEqual(definition.id, lane.PATTERN_RUNBOOK_ID)
        self.assertEqual(definition.applies_when.rule_ids, [lane.PATTERN_RULE])
        self.assertFalse(definition.applies_when.always)
        self.assertEqual(definition.applies_when.mitre, [])
        # 0.2.0 took a rule id of 1 to 256 characters.
        self.assertTrue(1 <= len(lane.PATTERN_RULE) <= 256)
        # The base is copied, never changed.
        self.assertEqual(base.definition.id, lane.PATTERN_RUNBOOK_BASE)  # type: ignore[union-attr]

    def test_the_selection_choice_is_one_the_settings_route_accepts(self) -> None:
        try:
            with _Backend():
                from app.api.runbook_selection_settings import reject_out_of_range_runbook_selection
                from app.config import RunbookSelectionConfig
        except ImportError:  # pragma: no cover
            self.skipTest("the backend's dependencies are not installed")
        reject_out_of_range_runbook_selection({"min_score": lane.SELECTION_MIN_SCORE})
        self.assertEqual(RunbookSelectionConfig().min_score, lane.SELECTION_MIN_SCORE_DEFAULT)
        self.assertEqual(RunbookSelectionConfig().mode, "rules")
        self.assertNotEqual(lane.SELECTION_MIN_SCORE, lane.SELECTION_MIN_SCORE_DEFAULT)

    def test_release_n_serves_every_plant_back(self) -> None:
        good = _round21_responses(kept=True, matched=True, block_kept=True, comment=False)
        instance = _round21_lane()
        boot = _FakeBoot("release-n", good)
        instance.assert_selection_case(boot, kept=True)  # type: ignore[arg-type]
        instance.assert_pattern_runbook(boot, matches=True)  # type: ignore[arg-type]
        instance.assert_selection_block(boot, kept=True)  # type: ignore[arg-type]
        self.assertIn(("POST", "/api/runbooks/match-preview", {"id": lane.PATTERN_RUNBOOK_ID}), boot.calls)
        base = f"/api/cases/{lane.SELECTION_CASE_ID}"
        wrong_rule = dict(_pattern_detail())
        wrong_rule["live"] = dict(wrong_rule["live"], definition=dict(
            wrong_rule["live"]["definition"], applies_when={"rule_ids": [lane.SELECTION_RULE]}))
        breaks = {
            "the facts are gone": (("GET", base), (200, _selection_case(kept=False))),
            "the read says not recorded": (("GET", f"{base}/runbooks/selection"), (200, _selection_read(recorded=False))),
            "the pattern was rewritten": (("GET", f"/api/runbooks/{lane.PATTERN_RUNBOOK_ID}"), (200, wrong_rule)),
            "the pattern did not match": (("POST", "/api/runbooks/match-preview"), (200, _preview(matched=False))),
            "the selection choice is gone": (
                ("GET", "/api/settings"),
                (200, {"prefs": {"runbooks": {"selection": {"mode": "rules", "min_score": lane.SELECTION_MIN_SCORE_DEFAULT}}}})),
        }
        for reason, (key, value) in breaks.items():
            broken = dict(good)
            broken[key] = value
            with self.assertRaises(lane.LaneFailure, msg=reason):
                probe = _FakeBoot("release-n", broken)
                instance.assert_selection_case(probe, kept=True)  # type: ignore[arg-type]
                instance.assert_pattern_runbook(probe, matches=True)  # type: ignore[arg-type]
                instance.assert_selection_block(probe, kept=True)  # type: ignore[arg-type]

    def test_the_plant_writes_through_n_and_records_the_live_version(self) -> None:
        responses = _round21_responses(kept=True, matched=True, block_kept=True, comment=False)
        responses[("GET", f"/api/runbooks/{lane.PATTERN_RUNBOOK_BASE}")] = (200, {"live": {"definition": _SELECTION_BASE}})
        responses[("POST", "/api/runbooks")] = (201, {"revision": 3, "draft": {"version": 1, "content_hash": "sha256:pattern"}})
        responses[("POST", f"/api/runbooks/{lane.PATTERN_RUNBOOK_ID}/publish")] = (
            200, {"live": {"version": 1, "content_hash": "sha256:pattern"}})
        instance = _round21_lane()

        async def plant() -> dict:
            return {"facts": lane.selection_fields(lane.selection_case_doc(_SELECTION_NOW))}

        instance._plant_round21_rbs = plant  # type: ignore[method-assign]
        boot = _FakeBoot("release-n", responses)
        instance.plant_round21_rbs(boot)  # type: ignore[arg-type]
        writes = [call for call in boot.calls if call[0] in ("POST", "PUT") and call[1] != "/api/runbooks/match-preview"]
        self.assertEqual(writes[0], ("PUT", "/api/settings", {"runbooks": {"selection": {"min_score": lane.SELECTION_MIN_SCORE}}}))
        self.assertEqual(writes[1][:2], ("POST", "/api/runbooks"))
        self.assertEqual(writes[1][2]["definition"]["applies_when"], {"rule_ids": [lane.PATTERN_RULE]})
        self.assertEqual(writes[2], ("POST", f"/api/runbooks/{lane.PATTERN_RUNBOOK_ID}/publish",
                                     {"version": 1, "expected_revision": 3, "content_hash": "sha256:pattern"}))
        self.assertEqual((instance.round21["version"], instance.round21["content_hash"]), (1, "sha256:pattern"))
        refused = dict(responses)
        refused[("POST", "/api/runbooks")] = (422, {"detail": "invalid"})
        with self.assertRaises(lane.LaneFailure, msg="a refused create fails the lane"):
            instance.plant_round21_rbs(_FakeBoot("release-n", refused))  # type: ignore[arg-type]

    def test_release_n_minus_1_saves_the_case_and_compares_the_pattern_as_a_literal(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            v020 = _previous_files(tmp, {"models.py": "class Case(BaseModel):\n",
                                         "engine/runbook_match.py": "def match(facts, catalog):\n"})
            responses = _round21_responses(kept=True, matched=False, block_kept=True, comment=False)
            boot = _FakeBoot("release-n-1", responses)
            _round21_lane(v020).round21_rbs_on_previous(boot)  # type: ignore[arg-type]
            writes = [call for call in boot.calls if call[0] in ("POST", "PUT") and call[1] != "/api/runbooks/match-preview"]
            self.assertEqual([call[:2] for call in writes], [("POST", f"/api/cases/{lane.SELECTION_CASE_ID}/comment")])
            self.assertEqual(writes[0][2]["body"], lane.SELECTION_COMMENT)
            # The selection read is N's route: N-1 is never asked for it.
            self.assertNotIn(("GET", f"/api/cases/{lane.SELECTION_CASE_ID}/runbooks/selection"), boot.calls)
            matched = dict(responses)
            matched[("POST", "/api/runbooks/match-preview")] = (200, _preview(matched=True))
            with self.assertRaises(lane.LaneFailure, msg="a build without the matcher must not give the case the runbook"):
                _round21_lane(v020).round21_rbs_on_previous(_FakeBoot("release-n-1", matched))  # type: ignore[arg-type]
        # This checkout as N-1 (the self-forward scenario) has the matcher: the case gets it.
        forward = _round21_responses(kept=True, matched=True, block_kept=True, comment=False)
        _round21_lane().round21_rbs_on_previous(_FakeBoot("release-n-1", forward))  # type: ignore[arg-type]
        with self.assertRaises(lane.LaneFailure):
            literal = _round21_responses(kept=True, matched=False, block_kept=True, comment=False)
            _round21_lane().round21_rbs_on_previous(_FakeBoot("release-n-1", literal))  # type: ignore[arg-type]

    def test_release_n_again_after_an_n_minus_1_that_does_not_define_the_facts(self) -> None:
        """v0.2.0 (the pin): the facts are dropped and the selection read says not recorded;
        the pattern matches again on N; the block survives (0.2.0 keeps unknown keys)."""
        with tempfile.TemporaryDirectory() as tmp:
            v020 = _previous_files(tmp, {"models.py": "class Case(BaseModel):\n", "config.py": "",
                                         "preferences_roundtrip.py": "",
                                         "engine/runbook_match.py": "def match(facts, catalog):\n"})
            good = _round21_responses(kept=False, matched=True, block_kept=True, comment=True)
            lines = _round21_lane(v020).assert_round21_rbs_return(_FakeBoot("release-n-again", good))  # type: ignore[arg-type]
            self.assertIn("dropped the case's selection facts", lines[0])
            self.assertIn("compared it as a literal", lines[1])
            self.assertIn("kept the operator's min_score", lines[2])
            base = f"/api/cases/{lane.SELECTION_CASE_ID}"
            breaks = {
                "the facts survived a save that drops them": (("GET", base), (200, _selection_case(kept=True, comment=True))),
                "N-1's save is missing": (("GET", base), (200, _selection_case(kept=False))),
                "the read still says recorded": (("GET", f"{base}/runbooks/selection"), (200, _selection_read(recorded=True))),
                "N no longer matches the pattern": (("POST", "/api/runbooks/match-preview"), (200, _preview(matched=False))),
            }
            for reason, (key, value) in breaks.items():
                broken = dict(good)
                broken[key] = value
                with self.assertRaises(lane.LaneFailure, msg=reason):
                    _round21_lane(v020).assert_round21_rbs_return(_FakeBoot("release-n-again", broken))  # type: ignore[arg-type]
            older = _previous_files(tmp + "/older", {"models.py": "", "config.py": ""})
            reset = _round21_responses(kept=False, matched=True, block_kept=False, comment=True)
            lines = _round21_lane(older).assert_round21_rbs_return(_FakeBoot("release-n-again", reset))  # type: ignore[arg-type]
            self.assertIn("reset runbooks.selection", lines[2])

    def test_release_n_again_requires_a_defining_n_minus_1_to_keep_the_facts(self) -> None:
        """The self-forward scenario (this checkout as N-1): nothing may be lost."""
        kept = _round21_responses(kept=True, matched=True, block_kept=True, comment=True)
        lines = _round21_lane().assert_round21_rbs_return(_FakeBoot("release-n-again", kept))  # type: ignore[arg-type]
        self.assertIn("kept its recorded facts", lines[0])
        self.assertNotIn("literal", lines[1])
        dropped = _round21_responses(kept=False, matched=True, block_kept=True, comment=True)
        with self.assertRaises(lane.LaneFailure):
            _round21_lane().assert_round21_rbs_return(_FakeBoot("release-n-again", dropped))  # type: ignore[arg-type]

    def test_this_checkout_defines_the_round21_fields_and_the_pin_does_not(self) -> None:
        import subprocess

        self.assertTrue(lane.previous_defines(lane.BACKEND, lane.DEFINES_SELECTION_FACTS))
        self.assertTrue(lane.previous_defines(lane.BACKEND, lane.DEFINES_RUNBOOK_SELECTION, module="config.py"))
        self.assertTrue(lane.previous_matches_patterns(lane.BACKEND))
        with tempfile.TemporaryDirectory() as tmp:
            # A release before Round 14's runbooks has no matcher module at all: a literal.
            self.assertFalse(lane.previous_matches_patterns(_previous_files(tmp, {"models.py": ""})))
        pin = lane.load_pin()
        for module, token in (("models.py", lane.DEFINES_SELECTION_FACTS),
                              (lane.PATTERN_MATCHER_MODULE, lane.DEFINES_PATTERN_RULES)):
            shown = subprocess.run(
                ["git", "-C", str(ROOT), "show", f"{pin.previous_release}:backend/app/{module}"],
                capture_output=True, text=True,
            )
            if shown.returncode != 0:  # pragma: no cover - a shallow clone without the pin
                self.skipTest("the pinned release is not in this clone")
            self.assertNotIn(token, shown.stdout, module)

    def test_each_phase_carries_the_round21_rbs_step_unconditionally(self) -> None:
        import inspect

        phase_n = inspect.getsource(lane.Lane.phase_n)
        self.assertLess(phase_n.index("self.plant_round21_kgd(boot)"), phase_n.index("self.plant_round21_rbs(boot)"))
        self.assertLess(phase_n.index("self.plant_round21_rbs(boot)"), phase_n.index("self.stop(boot)"))
        previous = inspect.getsource(lane.Lane.phase_previous)
        self.assertLess(previous.index("self.round21_rbs_on_previous(boot)"), previous.index("self.stop(boot)"))
        back = inspect.getsource(lane.Lane.phase_return)
        self.assertLess(back.index("self.assert_round21_rbs_return(boot)"), back.index("self.stop(boot)"))
        self.assertIn("self.results.extend(round21)", back)
        self.assertNotIn("forward_contract", phase_n + previous + back)
        plant = inspect.getsource(lane.Lane._plant_round21_rbs)
        self.assertIn("SqlCaseRepository(engine)", plant)
        self.assertIn("repository.publishes_case_events = False", plant)


if __name__ == "__main__":
    unittest.main()
