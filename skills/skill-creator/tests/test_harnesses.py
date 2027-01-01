"""Model-free regression tests for portable harness adapters."""

import itertools
import json
import os
import shlex
import shutil
import subprocess
import sys
import tempfile
import unittest
from contextlib import nullcontext
from pathlib import Path
from unittest.mock import patch

SKILL = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SKILL))

from scripts import (
    harnesses,
    improve_description,
    quick_validate,
    run_eval,
    run_harness_eval,
    run_loop,
)


class HarnessAdapterTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="skill-harness-test-")
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name).resolve()
        self.skill = self.root / "sample"
        self.skill.mkdir()
        (self.skill / "SKILL.md").write_text(
            "---\nname: sample\ndescription: A sample workflow.\n---\n"
        )
        self.project = self.root / "project"
        self.project.mkdir()
        (self.project / "seed.txt").write_text("Seed context")
        self.log = self.root / "agents-calls.jsonl"
        env = patch.dict(os.environ, {
            "PATH": str(self.root) + os.pathsep + os.environ.get("PATH", ""),
            "SKILL_CREATOR_AGENTS_LOG": str(self.log),
        })
        env.start()
        self.addCleanup(env.stop)

    def install_fake(self, harness):
        executable = self.root / harness
        executable.write_text(f"#!{sys.executable}\n" + r"""
import json
import os
import pathlib
import sys

root = pathlib.Path.cwd()
harness = pathlib.Path(sys.argv[0]).name
prompt = sys.argv[-1]
skill_roots = (
    '.agents/skills', '.github/skills', '.opencode/skills', '.opencode/skill',
    '.pi/skills', '.codex/skills', '.claude/skills',
)
native_skills = {}
for relative in skill_roots:
    native_skills[relative] = sorted(
        path.name for path in (root / relative).glob('*') if (path / 'SKILL.md').is_file()
    )
skill_dirs = sorted(
    (path for path in (root / ('.github/skills' if harness == 'copilot' else '.agents/skills')).glob('*')
     if (path / 'SKILL.md').is_file()),
    key=lambda path: path.name,
)
with open(os.environ['SKILL_CREATOR_AGENTS_LOG'], 'a') as log:
    log.write(json.dumps({
        'harness': harness,
        'root': str(root),
        'args': sys.argv[1:],
        'skills': [path.name for path in skill_dirs],
        'skill_paths': [str(path) for path in skill_dirs],
        'native_skills': native_skills,
        'prompt': prompt,
        'dirty': (root / 'changed.txt').exists(),
        'seed': (root / 'seed.txt').exists(),
    }) + '\n')
(root / 'changed.txt').write_text('Agent mutation')
if harness == 'codex' and prompt.startswith('Execute this evaluation task'):
    output_line = next(line for line in prompt.splitlines() if line.startswith('Save all artifacts'))
    output_dir = pathlib.Path(output_line.split('under: ', 1)[1])
    assert output_dir.is_relative_to(root)
    output_dir.mkdir(parents=True, exist_ok=True)
    (output_dir / 'agent-output.txt').write_text('Agent output')
    for path in (output_dir.parent / 'inputs').rglob('SKILL.md'):
        path.write_text('mutated input')
candidate = skill_dirs[0].name if skill_dirs else None
if candidate and prompt != 'negative':
    if harness == 'codex':
        print(json.dumps({'type': 'item.completed', 'item': {
            'type': 'command_execution',
            'command': 'cat .agents/skills/' + candidate + '/SKILL.md',
            'exitCode': 0,
            'cwd': str(root),
        }}))
    elif harness == 'copilot':
        print(json.dumps({'type': 'tool.execution_start', 'data': {
            'toolName': 'skill', 'toolCallId': 'skill-1', 'arguments': {'skill': candidate},
        }}))
        print(json.dumps({'type': 'tool.execution_complete', 'data': {
            'toolCallId': 'skill-1', 'success': True,
        }}))
    elif harness == 'pi':
        print(json.dumps({'type': 'tool_execution_start', 'toolCallId': 'skill-1',
                          'toolName': 'skill', 'args': {'skill': candidate}}))
        print(json.dumps({'type': 'tool_execution_end', 'toolCallId': 'skill-1',
                          'toolName': 'skill', 'isError': False, 'result': {'content': []}}))
    else:
        print(json.dumps({'type': 'tool_use', 'part': {
            'tool': 'skill',
            'state': {'status': 'completed', 'input': {'id': candidate}},
        }}))
if harness == 'codex':
    print(json.dumps({'type': 'item.completed', 'item': {
        'type': 'agent_message', 'text': 'Done',
    }}))
elif harness == 'pi':
    print(json.dumps({'type': 'message_end', 'message': {
        'role': 'assistant', 'stopReason': 'stop', 'content': [{'type': 'text', 'text': 'Done'}],
    }}))
    print(json.dumps({'type': 'agent_settled', 'aborted': False}))
else:
    print(json.dumps({'type': 'text', 'part': {'text': 'Done'}}))
""")
        executable.chmod(0o755)

    def calls(self):
        if not self.log.exists():
            return []
        return [json.loads(line) for line in self.log.read_text().splitlines()]

    def test_auto_prefers_the_current_harness_and_agents_are_project_markers(self):
        for current in ("opencode", "pi", "codex"):
            with self.subTest(current=current), \
                    patch.object(harnesses, "detect_current_harness", return_value=current), \
                    patch.object(harnesses, "command_exists", return_value=True):
                self.assertEqual(harnesses.choose_harness("auto"), [current])
        with (
            patch.object(harnesses, "detect_current_harness", return_value=None),
            patch.object(harnesses, "available_harnesses", return_value=["copilot", "codex"]),
            self.assertRaisesRegex(RuntimeError, "Select one explicitly"),
        ):
            harnesses.choose_harness("auto")
        nested = self.project / "nested"
        nested.mkdir()
        (self.project / ".agents").mkdir()
        self.assertEqual(harnesses.find_project_root(nested), self.project)

    def test_auto_never_replaces_a_missing_current_host_with_copilot(self):
        for current in ("opencode", "pi", "codex"):
            with self.subTest(current=current), \
                    patch.object(harnesses, "detect_current_harness", return_value=current), \
                    patch.object(harnesses, "command_exists", side_effect=lambda command: command == "copilot"), \
                    patch.object(harnesses, "run_command") as run:
                with self.assertRaisesRegex(RuntimeError, f"not found on PATH: {current}"):
                    harnesses.choose_harness("auto")
                run.assert_not_called()

    def test_provider_credentials_and_install_locations_are_not_host_markers(self):
        provider_env = {"COPILOT_GITHUB_TOKEN": "test-token", "COPILOT_HOME": "/config/copilot", "CODEX_HOME": "/config/codex"}
        with patch.dict(os.environ, provider_env, clear=True):
            self.assertIsNone(harnesses.detect_current_harness())
            with (
                patch.object(harnesses, "available_harnesses", return_value=["opencode", "pi", "copilot"]),
                self.assertRaisesRegex(RuntimeError, "Select one explicitly"),
            ):
                harnesses.choose_harness("auto")
        for marker, host in (("OPENCODE_SESSION_ID", "opencode"), ("PI_CODING_AGENT", "pi"), ("CODEX_SANDBOX", "codex")):
            with self.subTest(host=host), patch.dict(os.environ, {**provider_env, marker: "test-session"}, clear=True):
                self.assertEqual(harnesses.detect_current_harness(), host)
        self.assertEqual(harnesses.opencode_command("query", model="github-copilot/gpt-6-luna")[0], "opencode")
        self.assertEqual(harnesses.pi_command("query", model="github-copilot/gpt-6-luna")[0], "pi")

    def test_skill_only_helpers_run_from_an_unrelated_directory(self):
        installed = self.root / "user home/.agents/skills/skill-creator"
        shutil.copytree(SKILL, installed, ignore=shutil.ignore_patterns("tests", "__pycache__"))
        self.assertFalse((installed / "plugin.json").exists())
        self.assertFalse((installed.parent / "tools").exists())
        env = {key: value for key, value in os.environ.items() if key != "PYTHONPATH"}
        env["PYTHONDONTWRITEBYTECODE"] = "1"
        for harness in ("opencode", "pi", "codex"):
            with self.subTest(harness=harness):
                self.install_fake(harness)
                workspace = self.root / f"installed-{harness}-workspace"
                suite = self.root / f"{harness}-evals.json"
                suite.write_text(json.dumps({"skill_name": "sample", "evals": [{
                    "id": 1, "prompt": "Do the task", "files": [], "expectations": ["Produces an answer"],
                }]}))
                result = subprocess.run([
                    sys.executable, str(installed / "scripts/run_harness_eval.py"),
                    "--skill-path", str(self.skill), "--evals", str(suite),
                    "--workspace", str(workspace), "--harness", harness,
                    "--no-baseline", "--num-workers", "1", "--timeout", "5",
                ], cwd=self.project, env=env, capture_output=True, text=True, timeout=15, check=False)
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertEqual(self.calls()[-1]["harness"], harness)
                self.assertTrue(list(workspace.rglob("eval_metadata.json")))
                for label in ("Aggregate: ", "Review: "):
                    line = next(line for line in result.stdout.splitlines() if label in line)
                    command = shlex.split(line.split(label, 1)[1])
                    self.assertTrue(Path(command[1]).is_relative_to(installed))
                    followup = subprocess.run(
                        command, cwd=self.project, env=env, capture_output=True, text=True, timeout=10, check=False,
                    )
                    self.assertEqual(followup.returncode, 0, followup.stderr)
                self.assertTrue(list(workspace.rglob("review.html")))
        self.assertTrue(all(call["harness"] != "copilot" for call in self.calls()))

    def test_removed_claude_harness_cannot_be_selected_or_discovered(self):
        for name in ("claude", "claude-code", "cluade"):
            with self.subTest(name=name), self.assertRaisesRegex(ValueError, "Unknown harness"):
                harnesses.choose_harness(name)
        with patch.dict(os.environ, {"CLAUDECODE": "1"}, clear=True), \
                patch.object(harnesses, "command_exists", side_effect=lambda command: command == "claude"):
            self.assertIsNone(harnesses.detect_current_harness())
            self.assertEqual(harnesses.available_harnesses(), [])
            for selection in ("auto", "all"):
                with self.subTest(selection=selection), self.assertRaisesRegex(RuntimeError, "No supported"):
                    harnesses.choose_harness(selection)
        with patch.dict(os.environ, {"CLAUDE_CODE": "1"}, clear=True), \
                patch.object(harnesses, "command_exists", side_effect=lambda command: command in {"claude", "pi"}):
            self.assertEqual(harnesses.choose_harness("auto"), ["pi"])
            self.assertEqual(harnesses.choose_harness("all"), ["pi"])

    def test_removed_claude_harness_never_launches_an_agent(self):
        result = {"query": "yes", "should_trigger": True, "pass": False,
                  "triggers": 0, "runs": 1, "harness": "claude"}
        report = {"harness": "claude", "results": [result],
                  "summary": {"total": 1, "passed": 0, "failed": 1}}
        run_dir = self.root / "removed-harness-run"
        with patch.object(run_eval, "run_command") as trigger_run, \
                patch.object(run_harness_eval, "run_command") as task_run, \
                patch.object(improve_description, "_call_agent") as agent:
            with self.assertRaisesRegex(ValueError, "Unsupported harness"):
                run_eval.run_single_query("query", self.skill, "sample", "description", 5, self.project, "claude")
            with self.assertRaisesRegex(ValueError, "Unsupported harness"):
                run_harness_eval.run_one("claude", {"prompt": "query"}, "with_skill", self.skill,
                                         self.project, run_dir, None, 5)
            with self.assertRaisesRegex(ValueError, "Unknown harness"):
                run_eval.run_eval([{"query": "query", "should_trigger": True}], "sample", self.skill,
                                  "description", 1, 5, self.project, harness="claude")
            with self.assertRaisesRegex(ValueError, "Unknown harness"):
                improve_description.improve_description("sample", "content", "old", report, [], harness="auto")
            trigger_run.assert_not_called()
            task_run.assert_not_called()
            agent.assert_not_called()
        self.assertFalse(run_dir.exists())

    def test_removed_harness_loop_cli_fails_before_opening_a_report(self):
        args = ["run_loop.py", "--eval-set", "unused.json", "--skill-path", str(self.skill),
                "--harness", "claude"]
        with patch.object(sys, "argv", args), patch.object(run_loop.webbrowser, "open") as browser:
            with self.assertRaisesRegex(ValueError, "Unknown harness"):
                run_loop.main()
            browser.assert_not_called()

    def test_harness_commands_make_eval_trust_and_codex_visibility_explicit(self):
        self.assertIn("--approve", harnesses.pi_command("query", approve_project=True))
        self.assertNotIn("--approve", harnesses.pi_command("query"))
        codex_args = harnesses.codex_command("query")
        config_index = codex_args.index("--config")
        self.assertEqual(codex_args[config_index + 1], "features.omit_skill_descriptions=false")

    def test_seed_skill_discovery_dirs_are_excluded_from_isolated_copies(self):
        for relative in harnesses.SEED_SKILL_ROOTS:
            skill = self.project / relative / "seed"
            skill.mkdir(parents=True)
            (skill / "SKILL.md").write_text("seed")
        with harnesses.resolve_eval_root(self.project) as root:
            self.assertTrue((root / "seed.txt").is_file())
            for relative in harnesses.SEED_SKILL_ROOTS:
                self.assertFalse((root / relative).exists(), relative)
        for relative in harnesses.SEED_SKILL_ROOTS:
            self.assertTrue((self.project / relative / "seed/SKILL.md").is_file())

    def test_baseline_task_runs_do_not_discover_seeded_native_skills(self):
        for relative in harnesses.SEED_SKILL_ROOTS:
            skill = self.project / relative / "seed"
            skill.mkdir(parents=True)
            (skill / "SKILL.md").write_text("seed")
        for harness in ("copilot", "pi", "codex", "opencode"):
            with self.subTest(harness=harness):
                self.install_fake(harness)
                self.log.write_text("")
                run_harness_eval.run_one(
                    harness, {"prompt": "Do the task"}, "without_skill", self.skill,
                    self.project, self.root / f"baseline-{harness}", None, 5,
                )
                call = self.calls()[-1]
                self.assertTrue(all(not names for names in call["native_skills"].values()))

    def test_copilot_staging_wrapper_retains_github_layout(self):
        with harnesses.staged_copilot_skill(self.skill, self.project) as (name, staged):
            self.assertEqual(name, "sample")
            self.assertEqual(staged.parent, self.project / ".github/skills")
            self.assertTrue((staged / "SKILL.md").is_file())
        self.assertFalse((self.project / ".github/skills/sample").exists())
        self.assertTrue((self.skill / "SKILL.md").is_file())

    def test_staging_rejects_traversal_and_preserves_existing_directories(self):
        victim = self.root / "victim"
        victim.mkdir()
        sentinel = victim / "sentinel.txt"
        sentinel.write_text("keep")
        for name in ("../../../victim", str(victim), "invalid/name", r"..\victim"):
            with self.subTest(name=name):
                (self.skill / "SKILL.md").write_text(f"---\nname: {name}\ndescription: test\n---\n")
                with (
                    self.assertRaisesRegex(ValueError, "Invalid skill name"),
                    harnesses.staged_skill("codex", self.skill, self.project),
                ):
                    pass
                self.assertEqual(sentinel.read_text(), "keep")
        (self.skill / "SKILL.md").write_text("---\nname: sample\ndescription: test\n---\n")
        with (
            self.assertRaisesRegex(ValueError, "Invalid skill name"),
            harnesses.staged_skill("codex", self.skill, self.project, unique_name="../../victim"),
        ):
            pass
        self.assertEqual(sentinel.read_text(), "keep")

    def test_staging_does_not_follow_an_external_skill_root(self):
        outside = self.root / "outside"
        outside.mkdir()
        (self.project / ".agents").symlink_to(outside, target_is_directory=True)
        with (
            self.assertRaisesRegex(ValueError, "escapes"),
            harnesses.staged_skill("codex", self.skill, self.project),
        ):
            pass
        self.assertFalse((outside / "skills").exists())

    def test_staging_collision_and_replaced_directory_preserve_existing_files(self):
        existing = self.project / ".agents/skills/sample"
        existing.mkdir(parents=True)
        (existing / "sentinel.txt").write_text("original")
        with harnesses.staged_skill("codex", self.skill, self.project) as (name, staged):
            self.assertNotEqual(name, "sample")
            staged.rename(staged.with_name("moved"))
            staged.mkdir()
            (staged / "sentinel.txt").write_text("replacement")
        self.assertEqual((existing / "sentinel.txt").read_text(), "original")
        self.assertEqual((staged / "sentinel.txt").read_text(), "replacement")

    def test_unique_candidate_names_stay_portable_at_the_length_limit(self):
        name = "a" * 64
        (self.skill / "SKILL.md").write_text(f"---\nname: {name}\ndescription: test\n---\n")
        unique = harnesses.unique_skill_name(name)
        self.assertLessEqual(len(unique), 64)
        self.assertNotEqual(unique, name)
        with harnesses.staged_skill("codex", self.skill, self.project, unique_name=unique, description="test") as (_, staged):
            self.assertTrue(quick_validate.validate_skill(staged)[0])
        (self.skill / "SKILL.md").write_text("---\nname: Git Release\ndescription: test\n---\n")
        with harnesses.staged_skill("opencode", self.skill, self.project) as (display_name, staged):
            self.assertEqual(display_name, "Git Release")
            self.assertTrue((staged / "SKILL.md").is_file())
        self.assertRegex(harnesses.unique_skill_name("Git Release"), r"^git-release-skill-[0-9a-f]{8}$")

    def test_opencode_rejects_ancestor_skill_sources_before_launch(self):
        ancestor = self.root / ".opencode/skills/original"
        ancestor.mkdir(parents=True)
        (ancestor / "SKILL.md").write_text("existing")
        nested = self.root / "scratch/project"
        nested.mkdir(parents=True)
        with self.assertRaisesRegex(RuntimeError, "ancestor skill source"):
            harnesses.ensure_harness_discovery_isolation("opencode", nested)
        harnesses.ensure_harness_discovery_isolation("pi", nested)
        with patch.object(run_eval, "resolve_eval_root", return_value=nullcontext(nested)), \
                patch.object(run_eval, "run_command") as command:
            with self.assertRaisesRegex(RuntimeError, "ancestor skill source"):
                run_eval.run_single_query("query", self.skill, "sample", "test", 5, nested, "opencode")
            command.assert_not_called()
        with patch.object(run_harness_eval, "resolve_eval_root", return_value=nullcontext(nested)), \
                patch.object(run_harness_eval, "run_command") as command:
            with self.assertRaisesRegex(RuntimeError, "ancestor skill source"):
                run_harness_eval.run_one("opencode", {"prompt": "test"}, "without_skill", self.skill,
                                         nested, self.root / "ancestor-run", None, 5)
            command.assert_not_called()

    def test_codex_and_opencode_trigger_evals_use_agents_staging(self):
        for harness in ("codex", "opencode"):
            with self.subTest(harness=harness):
                self.install_fake(harness)
                self.log.write_text("")
                report = run_eval.run_eval(
                    [
                        {"query": "positive", "should_trigger": True},
                        {"query": "negative", "should_trigger": False},
                    ],
                    "sample", self.skill, "A candidate description", 1, 5, self.project,
                    harness=harness,
                )
                self.assertEqual(report["summary"]["passed"], 2)
                calls = self.calls()
                self.assertEqual(len(calls), 2)
                for call in calls:
                    self.assertEqual(call["harness"], harness)
                    self.assertEqual(len(call["skills"]), 1)
                    self.assertTrue(all(".agents/skills" in path for path in call["skill_paths"]))
                    self.assertFalse(call["dirty"])
                    self.assertTrue(call["seed"])
                self.assertFalse((self.project / "changed.txt").exists())

    def test_pi_trigger_eval_uses_native_discovery_with_explicit_disposable_trust(self):
        self.install_fake("pi")
        report = run_eval.run_eval(
            [{"query": "positive", "should_trigger": True}],
            "sample", self.skill, "A candidate description", 1, 5, self.project,
            harness="pi",
        )
        self.assertEqual(report["summary"]["passed"], 1)
        call = self.calls()[-1]
        self.assertEqual(len(call["skills"]), 1)
        self.assertIn("--approve", call["args"])
        self.assertIn(".agents/skills", call["skill_paths"][0])
        self.assertNotIn("--skill", call["args"])

    def test_task_prompts_use_staged_relative_paths_not_original_skill(self):
        for harness in ("codex", "opencode"):
            with self.subTest(harness=harness):
                self.install_fake(harness)
                self.log.write_text("")
                run_dir = self.root / f"{harness}-task"
                result = run_harness_eval.run_one(
                    harness, {"prompt": "Do the task"}, "with_skill", self.skill,
                    self.project, run_dir, None, 5,
                )
                self.assertEqual(result["exit_code"], 0)
                call = self.calls()[-1]
                self.assertEqual(len(call["skills"]), 1)
                self.assertIn(".agents/skills/", call["prompt"])
                self.assertNotIn(str(self.skill), call["prompt"])
                self.assertFalse(call["dirty"])
                self.assertTrue(call["seed"])
                self.assertFalse((self.project / "changed.txt").exists())

    def test_codex_task_io_is_staged_inside_workspace_and_copied_back(self):
        self.install_fake("codex")
        run_dir = self.root / "codex-io"
        result = run_harness_eval.run_one(
            "codex", {"prompt": "Do the task", "files": ["SKILL.md"]},
            "with_skill", self.skill, self.project, run_dir, None, 5,
        )
        self.assertEqual(result["exit_code"], 0)
        self.assertEqual((run_dir / "outputs/agent-output.txt").read_text(), "Agent output")
        self.assertEqual((run_dir / "inputs/0/SKILL.md").read_text(), (self.skill / "SKILL.md").read_text())
        prompt = self.calls()[-1]["prompt"]
        self.assertRegex(prompt, r"skill-eval-run-[^/]+/outputs")
        self.assertRegex(prompt, r"skill-eval-run-[^/]+/inputs/0/SKILL.md")
        self.assertNotIn(str(run_dir), prompt)

    @unittest.skipUnless(hasattr(os, "O_NOFOLLOW") and os.open in os.supports_dir_fd and os.scandir in os.supports_fd,
                         "Requires no-follow directory descriptor support")
    def test_codex_output_copy_rejects_symlinks_at_every_level(self):
        secret = self.root / "secret.txt"
        secret.write_text("private test content")
        outside = self.root / "outside-output"
        outside.mkdir()
        (outside / "data.txt").write_text("private directory")
        for variant in ("file", "nested", "root", "parent"):
            with self.subTest(variant=variant):
                agent_run = self.project / f"agent-{variant}"
                agent_run.mkdir()
                source = agent_run / "outputs"
                if variant == "root":
                    source.symlink_to(outside, target_is_directory=True)
                else:
                    source.mkdir()
                    if variant == "file":
                        (source / "linked.txt").symlink_to(secret)
                    elif variant == "nested":
                        (source / "linked-dir").symlink_to(outside, target_is_directory=True)
                    else:
                        agent_run.rename(self.project / "moved-parent")
                        agent_run.symlink_to(outside, target_is_directory=True)
                destination = self.root / f"copied-{variant}"
                destination.mkdir()
                with self.assertRaises((ValueError, OSError)):
                    run_harness_eval.copy_workspace_outputs(self.project, agent_run, destination)
                self.assertEqual(list(destination.rglob("*")), [])
                self.assertEqual(secret.read_text(), "private test content")

    @unittest.skipUnless(hasattr(os, "O_NOFOLLOW") and os.open in os.supports_dir_fd and os.scandir in os.supports_fd,
                         "Requires no-follow directory descriptor support")
    def test_codex_output_copy_rejects_a_symlink_swapped_during_copy(self):
        agent_run = self.project / "agent-race"
        source = agent_run / "outputs"
        source.mkdir(parents=True)
        candidate = source / "result.txt"
        candidate.write_text("ordinary")
        secret = self.root / "secret.txt"
        secret.write_text("private")
        destination = self.root / "copied"
        destination.mkdir()
        original_open = os.open

        def swap_before_open(path, flags, *args, **kwargs):
            if path == "result.txt" and kwargs.get("dir_fd") is not None:
                candidate.unlink()
                candidate.symlink_to(secret)
            return original_open(path, flags, *args, **kwargs)

        with (
            patch.object(run_harness_eval.os, "open", side_effect=swap_before_open) as mocked_open,
            patch.object(run_harness_eval.os, "supports_dir_fd", {mocked_open}),
            self.assertRaises(OSError),
        ):
            run_harness_eval.copy_workspace_outputs(self.project, agent_run, destination)
        self.assertEqual(list(destination.iterdir()), [])
        self.assertEqual(secret.read_text(), "private")

    @unittest.skipUnless(hasattr(os, "O_NOFOLLOW") and os.open in os.supports_dir_fd and os.scandir in os.supports_fd,
                         "Requires no-follow directory descriptor support")
    def test_codex_output_copy_rejects_hardlinks_to_other_files(self):
        agent_run = self.project / "agent-hardlink"
        source = agent_run / "outputs"
        source.mkdir(parents=True)
        secret = self.root / "secret.txt"
        secret.write_text("private")
        os.link(secret, source / "linked.txt")
        destination = self.root / "copied"
        destination.mkdir()
        with self.assertRaisesRegex(ValueError, "Unsupported Codex artifact"):
            run_harness_eval.copy_workspace_outputs(self.project, agent_run, destination)
        self.assertEqual(list(destination.iterdir()), [])

    def test_codex_output_copy_fails_closed_without_descriptor_support(self):
        destination = self.root / "copied"
        destination.mkdir()
        with (
            patch.object(run_harness_eval.os, "supports_fd", set()),
            self.assertRaisesRegex(RuntimeError, "no-follow directory descriptor support"),
        ):
            run_harness_eval.copy_workspace_outputs(self.project, self.project / "agent", destination)
        self.assertEqual(list(destination.iterdir()), [])
        run_dir = self.root / "unsupported-codex-run"
        with patch.object(run_harness_eval.os, "supports_fd", set()), \
                patch.object(run_harness_eval, "run_command") as command:
            with self.assertRaisesRegex(RuntimeError, "no-follow directory descriptor support"):
                run_harness_eval.run_one("codex", {"prompt": "test"}, "without_skill", self.skill,
                                         self.project, run_dir, None, 5)
            command.assert_not_called()
        self.assertFalse(run_dir.exists())

    def test_codex_evidence_requires_an_exact_successful_candidate_read(self):
        candidate = self.project / ".agents/skills/candidate/SKILL.md"
        candidate.parent.mkdir(parents=True)
        candidate.write_text("candidate")
        root = self.project

        def event(command, exit_code=0):
            return json.dumps({"type": "item.completed", "item": {
                "type": "command_execution", "command": command,
                "exit_code": exit_code, "status": "completed" if exit_code == 0 else "failed",
                "cwd": str(root),
            }})

        exact = "cat .agents/skills/candidate/SKILL.md"
        self.assertTrue(harnesses.triggered_from_output(
            "codex", event(exact), "candidate", candidate.parent,
        ))
        self.assertTrue(harnesses.triggered_from_output(
            "codex", event(f"/bin/zsh -lc 'cat {exact[4:]}'"), "candidate", candidate.parent,
        ))
        self.assertFalse(harnesses.triggered_from_output(
            "codex", event("cat .agents/skills/other/SKILL.md"), "candidate", candidate.parent,
        ))
        self.assertFalse(harnesses.triggered_from_output(
            "codex", event(exact, exit_code=1), "candidate", candidate.parent,
        ))
        self.assertFalse(harnesses.triggered_from_output(
            "codex", event(f"{exact}; echo extra"), "candidate", candidate.parent,
        ))
        self.assertFalse(harnesses.triggered_from_output(
            "codex", json.dumps({"type": "item.completed", "item": {
                "type": "agent_message", "text": "I loaded candidate",
            }}), "candidate", candidate.parent,
        ))

    def test_codex_relative_candidate_paths_use_the_event_working_directory(self):
        candidate = self.project / ".agents/skills/candidate/SKILL.md"
        candidate.parent.mkdir(parents=True)
        candidate.write_text("candidate")
        nested = self.project / "nested"
        nested.mkdir()
        other = nested / ".agents/skills/candidate/SKILL.md"
        other.parent.mkdir(parents=True)
        other.write_text("different")

        def event(command, cwd):
            return json.dumps({"type": "item.completed", "item": {
                "type": "command_execution", "command": command, "cwd": cwd,
                "status": "completed", "exit_code": 0,
            }})

        for cwd in (str(nested), "nested"):
            with self.subTest(cwd=cwd):
                self.assertTrue(harnesses.triggered_from_output(
                    "codex", event("cat ../.agents/skills/candidate/SKILL.md", cwd), "candidate", candidate.parent,
                ))
                self.assertFalse(harnesses.triggered_from_output(
                    "codex", event("cat .agents/skills/candidate/SKILL.md", cwd), "candidate", candidate.parent,
                ))
        self.assertFalse(harnesses.triggered_from_output(
            "codex", event("cat .agents/skills/candidate/SKILL.md", []), "candidate", candidate.parent,
        ))
        self.assertFalse(harnesses.triggered_from_output(
            "codex", event("cat .agents/skills/candidate/SKILL.md", None), "candidate", candidate.parent,
        ))
        self.assertFalse(harnesses.triggered_from_output(
            "codex", event("cat .agents/skills/candidate/SKILL.md", "nested\0invalid"), "candidate", candidate.parent,
        ))
        no_cwd = json.dumps({"type": "item.completed", "item": {
            "type": "command_execution", "command": "cat .agents/skills/candidate/SKILL.md",
            "status": "completed", "exit_code": 0,
        }})
        self.assertTrue(harnesses.triggered_from_output("codex", no_cwd, "candidate", candidate.parent))

    def test_opencode_evidence_uses_the_exact_path_derived_id(self):
        candidate = self.project / ".agents/skills/candidate/SKILL.md"
        candidate.parent.mkdir(parents=True)
        candidate.write_text("candidate")

        def event(skill_id, status="completed"):
            return json.dumps({"type": "tool_use", "part": {
                "tool": "skill",
                "state": {"status": status, "input": {"id": skill_id}},
            }})

        self.assertTrue(harnesses.triggered_from_output(
            "opencode", event("candidate"), "candidate", candidate.parent,
        ))
        self.assertFalse(harnesses.triggered_from_output(
            "opencode", event("candidate-other"), "candidate", candidate.parent,
        ))
        self.assertFalse(harnesses.triggered_from_output(
            "opencode", event("candidate", status="error"), "candidate", candidate.parent,
        ))
        missing_status = json.dumps({"type": "tool_use", "part": {
            "tool": "skill", "state": {"input": {"id": "candidate"}},
        }})
        self.assertFalse(harnesses.triggered_from_output(
            "opencode", missing_status, "candidate", candidate.parent,
        ))
        with (
            patch.object(run_eval, "resolve_eval_root", return_value=nullcontext(self.project)),
            patch.object(run_eval, "staged_skill", return_value=nullcontext(("candidate", candidate.parent))),
            patch.object(run_eval, "run_command", return_value=(0, missing_status, "", 0.1)),
            self.assertRaisesRegex(RuntimeError, "incomplete or failed"),
        ):
            run_eval.run_single_query("negative", self.skill, "sample", "test", 5, self.project, "opencode")
        for state in ({"status": "running"}, {"status": "error"}, {"status": "completed", "metadata": {"exit": 1}}):
            with self.subTest(state=state), self.assertRaises(RuntimeError):
                harnesses.validate_opencode_trace(json.dumps({"type": "tool_use", "part": {"tool": "read", "state": state}}))
        self.assertEqual(harnesses.extract_final_text(
            "opencode", json.dumps({"type": "text", "part": {"text": "Done"}}),
        ), "Done")

    def test_copilot_evidence_requires_a_successful_exact_completion(self):
        candidate = self.project / ".github/skills/candidate/SKILL.md"
        candidate.parent.mkdir(parents=True)
        candidate.write_text("candidate")

        def event(typ, **data):
            return json.dumps({"type": typ, "data": data})

        start = event("tool.execution_start", toolName="skill", toolCallId="s", arguments={"skill": "candidate"})
        complete = event("tool.execution_complete", toolCallId="s", success=True)
        request = event("assistant.message", toolRequests=[{
            "toolCallId": "s", "name": "skill", "arguments": {"skill": "candidate"},
        }])
        self.assertTrue(harnesses.triggered_from_output(
            "copilot", start + "\n" + complete, "candidate", candidate.parent,
        ))
        self.assertTrue(harnesses.triggered_from_output(
            "copilot", request + "\n" + complete, "candidate", candidate.parent,
        ))
        traces = {
            "request-only": request,
            "start-only": start,
            "source-only": event("user.message", source="skill-candidate"),
            "failed": start + "\n" + event("tool.execution_complete", toolCallId="s", success=False),
            "wrong-candidate": event(
                "tool.execution_start", toolName="skill", toolCallId="s", arguments={"skill": "other"},
            ) + "\n" + complete,
            "unmatched-completion": complete,
        }
        for label, trace in traces.items():
            with self.subTest(label=label):
                self.assertFalse(harnesses.triggered_from_output(
                    "copilot", trace, "candidate", candidate.parent,
                ))
        read_start = event(
            "tool.execution_start", toolName="view", toolCallId="r",
            arguments={"path": ".github/skills/candidate/SKILL.md"},
        )
        self.assertTrue(harnesses.triggered_from_output(
            "copilot", read_start + "\n" + event("tool.execution_complete", toolCallId="r", success=True),
            "candidate", candidate.parent,
        ))

    def test_pi_native_tool_events_require_the_exact_candidate(self):
        candidate = self.project / ".agents/skills/candidate/SKILL.md"
        candidate.parent.mkdir(parents=True)
        candidate.write_text("candidate")
        start = json.dumps({"type": "tool_execution_start", "toolCallId": "read-1", "toolName": "read", "args": {
            "path": ".agents/skills/candidate/SKILL.md",
        }})
        end = json.dumps({"type": "tool_execution_end", "toolCallId": "read-1", "toolName": "read", "isError": False})
        self.assertTrue(harnesses.triggered_from_output(
            "pi", start + "\n" + end, "candidate", candidate.parent,
        ))
        wrong = json.dumps({"type": "tool_execution_end", "toolName": "read", "isError": False,
                            "args": {"path": ".agents/skills/other/SKILL.md"}})
        self.assertFalse(harnesses.triggered_from_output(
            "pi", wrong, "candidate", candidate.parent,
        ))
        failed = json.dumps({"type": "tool_execution_end", "toolName": "read", "isError": True,
                             "args": {"path": ".agents/skills/candidate/SKILL.md"}})
        self.assertFalse(harnesses.triggered_from_output(
            "pi", failed, "candidate", candidate.parent,
        ))
        incomplete = {
            "start-only": start,
            "end-only": end,
            "missing-success": start + "\n" + json.dumps({
                "type": "tool_execution_end", "toolCallId": "read-1", "toolName": "read",
            }),
            "assistant-request": json.dumps({"type": "message_end", "message": {
                "role": "assistant", "content": [{
                    "type": "toolCall", "name": "read",
                    "arguments": {"path": ".agents/skills/candidate/SKILL.md"},
                }],
            }}),
            "failed-legacy-result": json.dumps({
                "name": "read", "arguments": {"path": ".agents/skills/candidate/SKILL.md"},
                "result": {"content": []}, "isError": True,
            }),
        }
        for label, trace in incomplete.items():
            with self.subTest(label=label):
                self.assertFalse(harnesses.triggered_from_output(
                    "pi", trace, "candidate", candidate.parent,
                ))

    def test_pi_candidate_reads_accept_file_urls_without_changing_codex_paths(self):
        candidate = self.project / ".agents/skills/space # %/SKILL.md"
        candidate.parent.mkdir(parents=True)
        candidate.write_text("candidate")
        uri = candidate.as_uri()
        for path in (uri, uri + " ", uri.replace("file:///", "file://localhost/")):
            start = json.dumps({"type": "tool_execution_start", "toolCallId": "read", "toolName": "read", "args": {"path": path}})
            end = json.dumps({"type": "tool_execution_end", "toolCallId": "read", "toolName": "read", "isError": False})
            with self.subTest(path=path):
                self.assertTrue(harnesses.triggered_from_output("pi", start + "\n" + end, "candidate", candidate.parent))
        self.assertTrue(harnesses._pi_path_matches("@" + uri, candidate, self.project))
        self.assertFalse(harnesses._pi_path_matches("file://foreign-host/private/SKILL.md", candidate, self.project))
        self.assertFalse(harnesses._pi_path_matches("file:///bad%2fpath", candidate, self.project))
        self.assertFalse(harnesses._pi_path_matches("file:///bad%00path", candidate, self.project))
        self.assertFalse(harnesses._pi_path_matches("file:///bad%zz", candidate, self.project))
        self.assertFalse(harnesses._path_matches(uri, candidate, self.project))

    def test_pi_file_url_drive_authority_and_whatwg_space_normalization(self):
        self.assertEqual(harnesses._pi_file_url("file://C:/project/SKILL.md ", windows=True),
                         "C:\\project\\SKILL.md")
        self.assertEqual(harnesses._pi_file_url("file://C:/project/SKILL.md%20", windows=True),
                         "C:\\project\\SKILL.md ")
        self.assertEqual(harnesses._pi_file_url("file://C:/project/SKILL.md ", windows=False),
                         "/C:/project/SKILL.md")
        for uri in ("file:///C|/project/SKILL.md", "file://localhost/C|/project/SKILL.md"):
            with self.subTest(uri=uri):
                self.assertEqual(harnesses._pi_file_url(uri, windows=True), "C:\\project\\SKILL.md")
                self.assertEqual(harnesses._pi_file_url(uri, windows=False), "/C:/project/SKILL.md")
        self.assertEqual(harnesses._pi_file_url("file:///C%7C/project/SKILL.md", windows=False),
                         "/C|/project/SKILL.md")
        with self.assertRaises(ValueError):
            harnesses._pi_file_url("file:///C%7C/project/SKILL.md", windows=True)

    def test_pi_file_urls_normalize_dot_segments_before_decoding(self):
        examples = {
            "file://C:/../tmp/x": "/C:/tmp/x",
            "file:///C:/../../tmp/x": "/C:/tmp/x",
            "file://localhost/C|/a/../../tmp/x": "/C:/tmp/x",
            "file:///C:/%2e%2e/tmp/x": "/C:/tmp/x",
            "file:///C:/a/%2e./tmp/x": "/C:/tmp/x",
            "file:///%43%3A/../tmp/x": "/tmp/x",
            "file:///C%3a/../tmp/x": "/tmp/x",
            "file:///C:/a//../tmp/x": "/C:/a/tmp/x",
            "file:///folder/../C|/x": "/C:/x",
            "file:///other/../tmp/x": "/tmp/x",
        }
        for uri, expected in examples.items():
            with self.subTest(uri=uri):
                self.assertEqual(harnesses._pi_file_url(uri, windows=False), expected)
        if os.name != "nt":
            candidate = self.project / ".agents/skills/candidate/SKILL.md"
            candidate.parent.mkdir(parents=True)
            candidate.write_text("candidate")
            uri = "file://C:/.." + candidate.as_posix()
            self.assertFalse(harnesses._pi_path_matches(uri, candidate, self.project))

    def test_pi_file_url_paths_match_node_for_drive_and_dot_segments(self):
        node = shutil.which("node")
        if not node:
            self.skipTest("Node is unavailable")
        version = subprocess.run([node, "-p", "process.versions.node"], capture_output=True, text=True, check=True)
        if int(version.stdout.split(".")[0]) < 22:
            self.skipTest("Requires Node 22 for explicit Windows and POSIX URL semantics")
        segments = ("C:", "C|", "%43%3A", "folder", ".", "..", "%2e.", "")
        urls = [f"file://{host}/" + "/".join(path) + "/x"
                for host in ("", "localhost", "C:", "server")
                for path in itertools.product(segments, repeat=3)]
        script = '''
import { fileURLToPath } from "node:url";
let input = "";
for await (const chunk of process.stdin) input += chunk;
const results = [];
for (const url of JSON.parse(input)) {
  for (const windows of [false, true]) {
    try { results.push({ url, windows, value: fileURLToPath(url, { windows }) }); }
    catch { results.push({ url, windows, error: true }); }
  }
}
console.log(JSON.stringify(results));
'''
        oracle = subprocess.run([node, "--input-type=module", "-e", script], input=json.dumps(urls),
                                capture_output=True, text=True, check=True)
        for item in json.loads(oracle.stdout):
            with self.subTest(url=item["url"], windows=item["windows"]):
                if item.get("error"):
                    with self.assertRaises((ValueError, UnicodeError)):
                        harnesses._pi_file_url(item["url"], windows=item["windows"])
                else:
                    self.assertEqual(harnesses._pi_file_url(item["url"], windows=item["windows"]), item["value"])

    def test_pi_read_paths_collapse_dot_components_before_probing(self):
        candidate = self.project / ".agents/skills/candidate/SKILL.md"
        candidate.parent.mkdir(parents=True)
        candidate.write_text("candidate")
        for prefix in ("seed.txt", "linked-dir"):
            if prefix == "linked-dir":
                (self.project / prefix).symlink_to(self.skill, target_is_directory=True)
            spelling = f"{prefix}/../.agents/skills/candidate/SKILL.md"
            with self.subTest(spelling=spelling):
                self.assertEqual(harnesses._pi_read_path(spelling, self.project, legacy=True), candidate)
                self.assertEqual(harnesses._pi_read_path(spelling, self.project, legacy=False), candidate)
                self.assertTrue(harnesses._pi_path_matches(spelling, candidate, self.project))

    def test_pi_unicode_space_reads_are_not_misattributed_across_versions(self):
        literal = self.project / ".agents/skills/space\u00a0name/SKILL.md"
        normalized = self.project / ".agents/skills/space name/SKILL.md"
        for candidate in (literal, normalized):
            candidate.parent.mkdir(parents=True)
            candidate.write_text("candidate")
        spelling = str(literal)
        self.assertEqual(harnesses._pi_read_path(spelling, self.project, legacy=False), literal)
        self.assertEqual(harnesses._pi_read_path(spelling, self.project, legacy=True), normalized)
        for candidate in (literal, normalized):
            with self.subTest(candidate=candidate), self.assertRaisesRegex(RuntimeError, "ambiguous"):
                harnesses._pi_path_matches(spelling, candidate, self.project)
        start = json.dumps({"type": "tool_execution_start", "toolCallId": "read", "toolName": "read", "args": {"path": spelling}})
        end = json.dumps({"type": "tool_execution_end", "toolCallId": "read", "toolName": "read", "isError": False})
        with self.assertRaisesRegex(RuntimeError, "ambiguous"):
            harnesses.triggered_from_output("pi", start + "\n" + end, "candidate", literal.parent)
        normalized.unlink()
        self.assertTrue(harnesses.triggered_from_output("pi", start + "\n" + end, "candidate", literal.parent))

    def test_jsonl_parser_preserves_unicode_line_separators_in_events(self):
        candidate = self.project / ".agents/skills/candidate/SKILL.md"
        candidate.parent.mkdir(parents=True)
        candidate.write_text("candidate")
        for separator in ("\u0085", "\u2028", "\u2029"):
            start = {"type": "tool_execution_start", "toolCallId": "one", "toolName": "read",
                     "args": {"path": str(candidate)}}
            end = {"type": "tool_execution_end", "toolCallId": "one", "toolName": "read", "isError": False,
                   "result": {"content": [{"type": "text", "text": f"one{separator}two"}]}}
            final = {"type": "message_end", "message": {"role": "assistant", "stopReason": "stop",
                     "content": [{"type": "text", "text": f"one{separator}two"}]}}
            trace = "\n".join(json.dumps(item, ensure_ascii=False) for item in (start, end, final))
            with self.subTest(separator=repr(separator)):
                self.assertTrue(harnesses.triggered_from_output("pi", trace, "candidate", candidate.parent))
                self.assertEqual(harnesses.extract_final_text("pi", trace), f"one{separator}two")

    def test_pi_zero_exit_errors_and_incomplete_traces_abort_trigger_eval(self):
        candidate = self.project / ".agents/skills/candidate"
        traces = [
            {"type": "message_end", "message": {"role": "assistant", "stopReason": "error", "errorMessage": "provider failed"}},
            {"type": "message_end", "message": {"role": "assistant", "stopReason": "aborted"}},
            {"type": "message_end", "message": {"role": "assistant", "stopReason": "length"}},
            {"type": "message_end", "message": {"role": "assistant", "stopReason": "toolUse"}},
        ]
        for event in traces:
            stdout = json.dumps(event) + "\n" + json.dumps({"type": "agent_settled", "aborted": False})
            with (
                self.subTest(event=event),
                patch.object(run_eval, "resolve_eval_root", return_value=nullcontext(self.project)),
                patch.object(run_eval, "staged_skill", return_value=nullcontext(("candidate", candidate))),
                patch.object(run_eval, "run_command", return_value=(0, stdout, "", 0.1)),
                self.assertRaises(RuntimeError),
            ):
                run_eval.run_single_query("negative", self.skill, "sample", "test", 5, self.project, "pi")
        with self.assertRaises(RuntimeError):
            harnesses.validate_pi_trace('{"type":"agent_settled","aborted":false}\n')
        with self.assertRaises(RuntimeError):
            harnesses.validate_pi_trace('{"type":')
        successful_read = [
            {"type": "tool_execution_start", "toolCallId": "one", "toolName": "read",
             "args": {"path": str(candidate / "SKILL.md")}},
            {"type": "tool_execution_end", "toolCallId": "one", "toolName": "read", "isError": False},
            {"type": "message_end", "message": {"role": "assistant", "stopReason": "length"}},
            {"type": "agent_settled", "aborted": False},
        ]
        stdout = "\n".join(json.dumps(item) for item in successful_read)
        with (
            patch.object(run_eval, "choose_harness", return_value=["pi"]),
            patch.object(run_eval, "resolve_eval_root", return_value=nullcontext(self.project)),
            patch.object(run_eval, "staged_skill", return_value=nullcontext(("candidate", candidate))),
            patch.object(run_eval, "run_command", return_value=(0, stdout, "", 0.1)),
            self.assertRaisesRegex(RuntimeError, "truncated"),
        ):
            run_eval.run_eval([{"query": "negative", "should_trigger": False}],
                              "sample", self.skill, "test", 1, 5, self.project, harness="pi")

    def test_pi_zero_exit_error_is_recorded_as_a_failed_task(self):
        stdout = json.dumps({"type": "message_end", "message": {"role": "assistant", "stopReason": "error"}})
        with patch.object(run_harness_eval, "resolve_eval_root", return_value=nullcontext(self.project)), \
                patch.object(run_harness_eval, "run_command", return_value=(0, stdout, "", 0.1)):
            result = run_harness_eval.run_one("pi", {"prompt": "test"}, "without_skill", self.skill,
                                              self.project, self.root / "pi-error", None, 5)
        self.assertEqual(result["exit_code"], 1)
        self.assertIn("Pi reported", (self.root / "pi-error/transcript.md").read_text())
        with (
            patch.object(improve_description, "choose_harness", return_value=["pi"]),
            patch.object(improve_description, "run_command", return_value=(0, stdout, "", 0.1)),
            self.assertRaisesRegex(RuntimeError, "Pi reported"),
        ):
            improve_description._call_agent("improve", None, harness="pi")

    def test_optimizer_rejects_mixed_or_mismatched_reports_before_agent_call(self):
        result = {
            "query": "yes", "should_trigger": True, "pass": False,
            "triggers": 0, "runs": 1, "harness": "codex",
        }
        report = {
            "harness": "codex", "results": [result],
            "summary": {"total": 1, "passed": 0, "failed": 1},
        }
        mixed = {
            "harness": "all", "results": [result, {**result, "harness": "opencode"}],
            "summary": {"total": 2, "passed": 0, "failed": 2},
        }
        with patch.object(improve_description, "choose_harness", return_value=["opencode"]), \
                patch.object(improve_description, "_call_agent") as agent:
            with self.assertRaises(ValueError):
                improve_description.improve_description(
                    "sample", "content", "old", mixed, [], harness="codex",
                )
            with self.assertRaisesRegex(ValueError, "same harness"):
                improve_description.improve_description(
                    "sample", "content", "old", report, [], harness="opencode",
                )
            with self.assertRaisesRegex(ValueError, "consistent harness"):
                improve_description.improve_description(
                    "sample", "content", "old", report,
                    [{"results": [{**result, "harness": "opencode"}]}], harness="auto",
                )
            legacy = {"results": [{k: v for k, v in result.items() if k != "harness"}],
                      "summary": report["summary"]}
            with self.assertRaisesRegex(ValueError, "identify one harness"):
                improve_description.improve_description(
                    "sample", "content", "old", legacy, [], harness="auto",
                )
            with self.assertRaisesRegex(ValueError, "one harness"):
                improve_description.improve_description(
                    "sample", "content", "old", report, [], harness="all",
                )
            agent.assert_not_called()

    def test_optimizer_auto_uses_the_eval_report_harness(self):
        result = {
            "query": "yes", "should_trigger": True, "pass": False,
            "triggers": 0, "runs": 1, "harness": "codex",
        }
        report = {
            "harness": "codex", "results": [result],
            "summary": {"total": 1, "passed": 0, "failed": 1},
        }
        with patch.object(improve_description, "choose_harness", return_value=["codex"]) as choose, \
                patch.object(improve_description, "_call_agent", return_value="<new_description>new</new_description>") as agent:
            description = improve_description.improve_description(
                "sample", "content", "old", report, [], harness="auto",
            )
        self.assertEqual(description, "new")
        choose.assert_called_once_with("codex", trigger_only=False)
        self.assertEqual(agent.call_args.kwargs["harness"], "codex")

    def test_optimizer_rejects_multi_harness_improvement_before_execution(self):
        eval_set = [{"query": "yes", "should_trigger": True}]
        with (
            patch.object(run_loop, "choose_harness", return_value=["codex", "opencode"]),
            self.assertRaisesRegex(ValueError, "one harness"),
        ):
            run_loop.run_loop(
                eval_set, self.skill, None, 1, 5, 1, 1, 0.5, 0, None, "all", False,
            )
        self.assertFalse(self.log.exists())


if __name__ == "__main__":
    unittest.main()
