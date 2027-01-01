"""Credential-free contracts for the Pi-only skill-creator trigger pilot."""

import importlib.util
import io
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

MODULE = Path(__file__).resolve().parents[1] / "run_pi_skill_creator.py"
spec = importlib.util.spec_from_file_location("pi_skill_creator_pilot", MODULE)
pilot = importlib.util.module_from_spec(spec)
spec.loader.exec_module(pilot)


class PiSkillCreatorPilotTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.project = Path(self.temp.name).resolve()
        self.candidate = self.project / ".agents/skills/candidate/SKILL.md"
        self.candidate.parent.mkdir(parents=True)
        self.candidate.write_text("candidate")

    def events(self, path=None, failed=False):
        return [
            {"type": "tool_execution_start", "toolCallId": "one", "toolName": "read",
             "args": {"path": path or str(self.candidate)}},
            {"type": "tool_execution_end", "toolCallId": "one", "toolName": "read", "isError": failed},
            {"type": "message_end", "message": {"role": "assistant", "model": pilot.MODEL,
                                                 "provider": "omlx", "stopReason": "stop"}},
            {"type": "agent_settled", "aborted": False},
        ]

    def test_exact_completed_candidate_and_valid_negative(self):
        events = self.events()
        self.assertEqual(pilot.classify(events, self.candidate, self.project)[0], "triggered")
        self.assertEqual(pilot.classify(events[2:], self.candidate, self.project)[0], "not_triggered")
        wrong = self.project / ".agents/skills/other/SKILL.md"
        wrong.parent.mkdir(parents=True)
        wrong.write_text("other")
        self.assertEqual(pilot.classify(self.events(str(wrong)), self.candidate, self.project)[0], "not_triggered")

    def test_incomplete_failed_or_untrusted_evidence_is_an_error(self):
        complete = self.events()
        traces = [
            complete[:-1],
            complete[1:],
            self.events(failed=True),
            self.events("/Users/example/private"),
            [{"type": "auto_retry_start"}, *complete],
            [{"type": "tool_execution_start", "toolCallId": "x", "toolName": "bash", "args": {}}, *complete],
            [{"type": "tool_execution_start", "toolCallId": "x", "toolName": "find", "args": {}}, *complete],
        ]
        for trace in traces:
            with self.subTest(trace=trace):
                self.assertEqual(pilot.classify(trace, self.candidate, self.project)[0], "error")
        wrong_model = self.events()
        wrong_model[2]["message"]["model"] = "other"
        self.assertEqual(pilot.classify(wrong_model, self.candidate, self.project)[0], "error")

    def test_unknown_or_modified_policy_is_rejected(self):
        policy = json.loads(pilot.POLICY.read_text())
        policy["triggerSetSha256"] = "0" * 64
        file = self.project / "policy.json"
        file.write_text(json.dumps(policy))
        with patch.object(pilot, "POLICY", file), self.assertRaisesRegex(ValueError, "repin"):
            pilot.load_policy()

    def test_candidate_and_trigger_changes_need_a_new_policy_review(self):
        # Pins here are test data, never updates to the execution policy.
        policy = json.loads(pilot.POLICY.read_text())
        skill = self.project / "skill"
        inputs = {"SKILL.md", "evals/trigger-evals.json"}
        inputs.update(fixture["source"] for case in policy["cases"] for fixture in case["files"])
        for relative in inputs:
            target = skill / relative
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes((pilot.SKILL / relative).read_bytes())
        policy["skillSha256"] = pilot.sha(skill / "SKILL.md")
        policy["triggerSetSha256"] = pilot.sha(skill / "evals/trigger-evals.json")
        policy_path = self.project / "policy.json"
        policy_path.write_text(json.dumps(policy))
        with patch.object(pilot, "POLICY", policy_path), patch.object(pilot, "SKILL", skill):
            self.assertEqual(pilot.load_policy()[0], policy)
            for relative in ("SKILL.md", "evals/trigger-evals.json"):
                target = skill / relative
                original = target.read_bytes()
                target.write_bytes(original + b"\n")
                with self.subTest(relative=relative), self.assertRaisesRegex(ValueError, "repin"):
                    pilot.load_policy()
                target.write_bytes(original)

    def test_scope_and_explicit_budget_are_enforced_before_execution(self):
        profile = pilot.sandbox_profile(self.project, self.project / "project", self.project / "package", 8000)
        self.assertIn('(deny network*)', profile)
        self.assertIn('localhost:8000', profile)
        with self.assertRaisesRegex(ValueError, "port 8000"):
            pilot.sandbox_profile(self.project, self.project / "project", self.project / "package", 8001)
        with patch("sys.argv", ["run_pi_skill_creator.py", "--workspace", str(self.project / "out"),
                                "--work-root", str(self.project)]), \
                patch.object(pilot, "execute_case") as execute:
            with self.assertRaisesRegex(ValueError, "approval"):
                pilot.main()
            execute.assert_not_called()

    def test_idle_server_check_disables_proxies_and_redirects(self):
        response = io.BytesIO(json.dumps({"active_models": {
            "total_active_requests": 0, "total_waiting_requests": 0,
        }}).encode())
        with patch.dict(os.environ, {"HTTP_PROXY": "http://proxy.invalid:3128", "NO_PROXY": ""}), \
                patch.object(pilot.urllib.request, "build_opener") as build:
            build.return_value.open.return_value.__enter__.return_value = response
            pilot.require_idle_server("local-test-key")
        handlers = build.call_args.args
        self.assertIsInstance(handlers[0], pilot.urllib.request.ProxyHandler)
        self.assertEqual(handlers[0].proxies, {})
        self.assertIsInstance(handlers[1], pilot.RejectRedirects)
        request = pilot.urllib.request.Request("http://127.0.0.1:8000/admin/api/stats",
                                               headers={"Authorization": "Bearer local-test-key"})
        self.assertIsNone(handlers[1].redirect_request(request, None, 302, "Found", {}, "http://other.invalid/"))

    def test_interrupt_after_prompt_claim_counts_the_started_invocation(self):
        home = self.project / "home"
        (home / ".omlx").mkdir(parents=True)
        (home / ".omlx/settings.json").write_text(json.dumps({
            "server": {"port": 8000}, "auth": {"api_key": "dummy"},
        }))
        work = self.project / "work"
        work.mkdir()
        output = self.project / "output"
        policy = {"cases": [{"index": index} for index in (0, 1, 4, 5)]}

        def interrupted(case, item, description, bundle, key, artifacts, work_base, preflight, on_start=None):
            artifact = artifacts / "case-0"
            artifact.mkdir()
            result = {"index": 0, "status": "not_run"}
            on_start(result)
            checkpoint = json.loads((artifacts / "summary.json").read_text())
            self.assertEqual(checkpoint["invocations_started"], 1)
            self.assertEqual(checkpoint["unstarted"], [1, 4, 5])
            pilot.record_invocation_start(artifact, result)
            (artifact / "result.json").write_text(json.dumps(result))
            raise KeyboardInterrupt()

        argv = ["pilot", "--workspace", str(output), "--work-root", str(work), "--approved", "--max-calls", "4"]
        with (
            patch.object(sys, "argv", argv),
            patch.object(Path, "home", return_value=home),
            patch.object(pilot, "load_policy", return_value=(policy, [{}] * 6, "description")),
            patch.object(pilot, "pi_bundle", return_value=Path("/unused")),
            patch.object(pilot, "require_idle_server"),
            patch.object(pilot, "execute_case", side_effect=interrupted),
            self.assertRaises(KeyboardInterrupt),
        ):
            pilot.main()
        summary = json.loads((output / "summary.json").read_text())
        self.assertEqual(summary["invocations_started"], 1)
        self.assertEqual(summary["unstarted"], [1, 4, 5])
        self.assertTrue(summary["results"][0]["invocation_started"])
        self.assertEqual(summary["results"][0]["status"], "error")

    def test_started_marker_is_conservatively_recovered_without_a_result(self):
        artifact = self.project / "case-0"
        artifact.mkdir()
        result = {"index": 0}
        pilot.record_invocation_start(artifact, result)
        recovered = pilot.recover_results(self.project, [{"index": 0}], [])
        self.assertEqual(recovered[0]["status"], "error")
        self.assertTrue(recovered[0]["invocation_started"])
        already_recorded = [{"index": 0, "status": "error"}]
        self.assertTrue(pilot.recover_results(self.project, [{"index": 0}], already_recorded)[0]["invocation_started"])

    def test_resume_only_admits_the_three_previously_unstarted_cases(self):
        # Resume validation consumes policy metadata, not the live candidate.
        policy = json.loads(pilot.POLICY.read_text())
        report = self.project / "prior.json"
        prior = {"harness": "pi", "model": pilot.MODEL, "invocations_started": 1,
                 "unstarted": [1, 4, 5], "results": [{"index": 0, "status": "error", "invocation_started": True}]}
        report.write_text(json.dumps(prior))
        self.assertEqual([case["index"] for case in pilot.remaining_cases(policy, report)], [1, 4, 5])
        for field, value in (("unstarted", [0, 1, 4, 5]), ("invocations_started", 2), ("model", "other")):
            with self.subTest(field=field):
                report.write_text(json.dumps({**prior, field: value}))
                with self.assertRaisesRegex(ValueError, "prior report"):
                    pilot.remaining_cases(policy, report)

    def test_resume_claim_cannot_be_reused(self):
        report = self.project / "prior.json"
        report.write_text("{}")
        pilot.claim_remaining(report, self.project / "new-report")
        with self.assertRaises(FileExistsError):
            pilot.claim_remaining(report, self.project / "other-report")

    def test_policy_violations_stop_while_the_stream_is_active(self):
        good = {"type": "tool_execution_start", "toolName": "read", "args": {"path": str(self.candidate)}}
        pilot.reject_unsafe_event(good, self.project)
        for event in (
            {"type": "tool_execution_start", "toolName": "read", "args": {"path": "/Users/example/private"}},
            {"type": "tool_execution_start", "toolName": "find", "args": {}},
            {"type": "tool_execution_end", "isError": True},
        ):
            with self.subTest(event=event), self.assertRaises(RuntimeError):
                pilot.reject_unsafe_event(event, self.project)

    def test_pilot_rejects_pi_path_aliases_and_outside_reads(self):
        with tempfile.NamedTemporaryFile(mode="w", prefix="pi-pilot-outside-", delete=False) as file:
            file.write("outside")
            outside = Path(file.name).resolve()
        self.addCleanup(outside.unlink, missing_ok=True)
        for path in (
            outside.as_uri(), self.candidate.as_uri(), "@" + str(outside), "~/secret",
            ".\u00a0/secret", str(outside),
        ):
            event = {"type": "tool_execution_start", "toolName": "read", "toolCallId": "one", "args": {"path": path}}
            with self.subTest(path=path):
                with self.assertRaises(RuntimeError):
                    pilot.reject_unsafe_event(event, self.project)
                self.assertEqual(pilot.classify([event], self.candidate, self.project)[0], "error")

    def test_pilot_fails_closed_for_nonexistent_and_symlink_escape_paths(self):
        with tempfile.NamedTemporaryFile(mode="w", prefix="pi-pilot-outside-", delete=False) as file:
            file.write("outside")
            outside = Path(file.name).resolve()
        self.addCleanup(outside.unlink, missing_ok=True)
        link = self.project / "outside-link"
        link.symlink_to(outside)
        for path in ("missing", str(link)):
            with self.subTest(path=path), self.assertRaises(RuntimeError):
                pilot.pilot_tool_path(path, self.project, "read")
        self.assertEqual(pilot.pilot_tool_path(None, self.project, "ls"), self.project)


if __name__ == "__main__":
    unittest.main()
