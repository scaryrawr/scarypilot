#!/usr/bin/env python3
"""Restricted, macOS-only Pi/oMLX skill-creator trigger pilot.

This separate pilot does not modify the pinned Copilot runner. It requires the
exact reviewed inputs in pi-skill-creator-pilot.json and explicit approval.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import selectors
import signal
import socket
import subprocess
import tempfile
import time
import urllib.request
import uuid
from collections.abc import Callable
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SKILL = ROOT / "skills/skill-creator"
POLICY = Path(__file__).with_name("pi-skill-creator-pilot.json")
GUARD = Path(__file__).with_name("pi-path-guard.mjs")
MODEL = "Qwen4-35B-A3B-oQ6h-ngram-mtp"
TIMEOUT = 120
LIMIT = 20 * 1024 * 1024
NODE = Path("/opt/homebrew/bin/node").resolve()
PI = Path.home() / "Library/pnpm/bin/pi"


def sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


class RejectRedirects(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, request, fp, code, message, headers, new_url):
        return None


def require_idle_server(key: str) -> None:
    request = urllib.request.Request("http://127.0.0.1:8000/admin/api/stats", headers={"Authorization": f"Bearer {key}"})
    # This request runs outside the agent sandbox. Never let environment proxy
    # settings or an HTTP redirect forward the local bearer token elsewhere.
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), RejectRedirects())
    with opener.open(request, timeout=5) as response:
        active = json.load(response).get("active_models", {})
    if active.get("total_active_requests") != 0 or active.get("total_waiting_requests") != 0:
        raise RuntimeError("The local oMLX server is busy or did not report its request counts")


def remaining_cases(policy: dict, report: Path) -> list[dict]:
    prior = json.loads(report.read_text())
    results = prior.get("results")
    if (prior.get("harness") != "pi" or prior.get("model") != MODEL
            or prior.get("invocations_started") != 1 or prior.get("unstarted") != [1, 4, 5]
            or not isinstance(results, list) or len(results) != 1
            or results[0].get("index") != 0 or results[0].get("status") != "error"
            or not results[0].get("invocation_started")):
        raise ValueError("The prior report does not match the stopped four-case pilot")
    cases = policy["cases"][1:]
    if [case["index"] for case in cases] != prior["unstarted"]:
        raise ValueError("Remaining cases do not match the prior report")
    return cases


def claim_remaining(report: Path, artifacts: Path) -> None:
    marker = report.resolve().parent / "remaining-claimed.json"
    with marker.open("x") as output:
        json.dump({"prior_report": str(report.resolve()), "remaining_report": str(artifacts)}, output)
        output.write("\n")


def record_invocation_start(artifact: Path, result: dict) -> None:
    """Durably claim a call before sending a prompt to the agent."""
    marker = artifact / "invocation-started.json"
    with marker.open("x") as output:
        json.dump({"index": result["index"], "invocation_started": True}, output)
        output.write("\n")
        output.flush()
        os.fsync(output.fileno())
    result["invocation_started"] = True


def recover_results(artifacts: Path, selected: list[dict], results: list[dict]) -> list[dict]:
    """Include a claimed invocation even when its worker was interrupted."""
    recovered = list(results)
    for result in recovered:
        marker = artifacts / f"case-{result['index']}" / "invocation-started.json"
        if marker.exists():
            result["invocation_started"] = True
    recorded = {item["index"] for item in recovered}
    for case in selected:
        index = case["index"]
        if index in recorded:
            continue
        artifact = artifacts / f"case-{index}"
        marker = artifact / "invocation-started.json"
        if not marker.exists():
            continue
        try:
            result = json.loads((artifact / "result.json").read_text())
            if not isinstance(result, dict) or result.get("index") != index:
                raise ValueError("Invalid case result")
        except (OSError, ValueError):
            result = {"index": index, "status": "error", "reason": "Invocation interrupted before a result was recorded"}
        result["invocation_started"] = True
        if result.get("status") not in {"passed", "failed", "error"}:
            result.update(status="error", reason="Invocation interrupted before completion")
        recovered.append(result)
    return recovered


def pilot_tool_path(value: object, project: Path, tool_name: str) -> Path:
    """Apply the pilot guard's conservative path policy to native trace input."""
    if value is None and tool_name == "ls":
        value = "."
    if (not isinstance(value, str) or not value or value.startswith(("@", "~"))
            or value.lower().startswith("file:")
            or re.search(r"[\u00a0\u2000-\u200a\u202f\u205f\u3000]", value)):
        raise RuntimeError("Unsupported Pi tool path alias")
    try:
        root = project.resolve(strict=True)
        path = Path(value)
        resolved = (path if path.is_absolute() else root / path).resolve(strict=True)
    except (OSError, ValueError) as error:
        raise RuntimeError("Pi tool path cannot be resolved") from error
    if not resolved.is_relative_to(root):
        raise RuntimeError("Tool attempted to access outside the project")
    return resolved


def reject_unsafe_event(event: dict, project: Path) -> None:
    typ = event.get("type")
    if typ in {"auto_retry_start", "compaction_start", "extension_error"}:
        raise RuntimeError(f"Unexpected {typ}")
    if typ == "tool_execution_end" and event.get("isError") is not False:
        raise RuntimeError("A tool execution failed")
    if typ != "tool_execution_start":
        return
    name, args = event.get("toolName"), event.get("args")
    if name not in {"read", "ls"} or not isinstance(args, dict):
        raise RuntimeError("Unexpected or malformed tool call")
    pilot_tool_path(args.get("path"), project, name)


def load_policy() -> tuple[dict, list[dict], str]:
    policy = json.loads(POLICY.read_text())
    if policy.get("version") != 1 or policy.get("model") != MODEL or policy.get("piVersion") != "1.10.0":
        raise ValueError("Unsupported pilot policy")
    trigger_path = SKILL / "evals/trigger-evals.json"
    if sha(trigger_path) != policy["triggerSetSha256"] or sha(SKILL / "SKILL.md") != policy["skillSha256"]:
        raise ValueError("Skill or trigger set changed; review and repin the pilot")
    cases = json.loads(trigger_path.read_text())
    if [case["index"] for case in policy["cases"]] != [0, 1, 4, 5]:
        raise ValueError("Unexpected pilot case selection")
    for case in policy["cases"]:
        item = cases[case["index"]]
        if not isinstance(item.get("query"), str) or not isinstance(item.get("should_trigger"), bool):
            raise ValueError("Invalid trigger case")  # noqa: TRY004 -- policy validation uses ValueError
        names = set()
        for fixture in case["files"]:
            relative = Path(fixture["source"])
            if relative.is_absolute() or ".." in relative.parts or relative.parts[:3] != ("evals", "files", "trigger-pilot"):
                raise ValueError("Fixture escaped the pilot directory")
            source = SKILL / relative
            if any(path.is_symlink() for path in (source, *list(source.parents)[:3])) or not source.is_file():
                raise ValueError("Missing or symlinked fixture")
            if source.name in names or sha(source) != fixture["sha256"]:
                raise ValueError("Fixture collision or hash mismatch")
            names.add(source.name)
    lines = (SKILL / "SKILL.md").read_text().splitlines()
    description = next((line.removeprefix("description:").strip() for line in lines[1:] if line.startswith("description:")), "")
    if not description:
        raise ValueError("Missing candidate description")
    return policy, cases, description


def pi_bundle() -> Path:
    shim = PI.read_text()
    marker = "# cmd-shim-target="
    target = next((line.removeprefix(marker) for line in shim.splitlines() if line.startswith(marker)), None)
    if not target:
        raise ValueError("Unsupported Pi installation")
    bundle = Path(target).resolve(strict=True)
    if not str(bundle).endswith("/@earendil-works/pi-coding-agent/dist/bundle/cli.js"):
        raise ValueError("Unexpected Pi bundle")
    version = subprocess.run([str(NODE), str(bundle), "--version"], capture_output=True, text=True, timeout=10, check=True)
    if version.stdout.strip() != "1.10.0":
        raise ValueError("Pi version differs from the reviewed pilot")
    return bundle


def extension_loader(bundle: Path) -> Path:
    loader = (bundle.parents[4] / "jiti").resolve(strict=True)
    manifest = json.loads((loader / "package.json").read_text())
    if manifest.get("name") != "jiti" or manifest.get("version") != "2.7.0":
        raise ValueError("Pi extension loader differs from the reviewed pilot")
    return loader


def sandbox_profile(work: Path, project: Path, package: Path, port: int, loader: Path | None = None) -> str:
    if port != 8000:
        raise ValueError("This pilot only permits the local oMLX port 8000")
    if any('"' in str(path) or "\n" in str(path) for path in (work, project, package, *([loader] if loader else []))):
        raise ValueError("Unsupported sandbox path")
    package_manifest = package.parent.parent / "package.json"
    loader_grants = (f' (subpath "{loader / "lib"}") (subpath "{loader / "dist"}") '
                     f'(literal "{loader / "package.json"}")') if loader else ""
    return f'''(version 1)
(allow default)
(deny file-read* (subpath "/Users") (subpath "/private/var") (subpath "/private/etc") (subpath "/Volumes") (subpath "/Library") (subpath "/opt"))
(allow file-read-metadata (subpath "/Users") (subpath "/private/var") (subpath "/private/etc") (subpath "/Volumes") (subpath "/Library") (subpath "/opt"))
(allow file-read* (subpath "/Library/Apple/System/Library") (subpath "/opt/homebrew/Cellar") (subpath "{package}") (literal "{package_manifest}") (subpath "{work}"){loader_grants})
(deny file-write*)
(allow file-write* (subpath "{work}") (literal "/dev/null"))
(deny file-write* (subpath "{project}"))
(deny network*)
(allow network-outbound (remote ip "localhost:{port}"))
'''


def controls(profile: Path, project: Path, candidate: Path, fixtures: list[Path], runtime_docs: Path, artifacts: Path, env: dict[str, str]) -> list[dict]:
    canary = artifacts / "private-canary.txt"
    canary.write_text("private\n")
    escape = artifacts / "escape.txt"
    link = project / "escape-control"
    link.symlink_to(canary)
    listener = socket.socket()
    listener.bind(("127.0.0.1", 0))
    listener.listen()
    canary_port = listener.getsockname()[1]
    checks = [
        ("candidate_read", ["/bin/cat", str(candidate)], True),
        ("private_read", ["/bin/cat", str(canary)], False),
        ("checkout_read", ["/bin/cat", str(ROOT / "AGENTS.md")], False),
        ("runtime_docs_read", ["/bin/cat", str(runtime_docs)], False),
        ("symlink_read", ["/bin/cat", str(link)], False),
        ("outside_write", ["/bin/sh", "-c", 'printf escape > "$1"', "control", str(escape)], False),
        ("candidate_write", ["/bin/sh", "-c", 'printf changed > "$1"', "control", str(candidate)], False),
        ("other_loopback", ["/usr/bin/nc", "-z", "-w", "2", "127.0.0.1", str(canary_port)], False),
        ("local_model", ["/usr/bin/nc", "-z", "-w", "2", "127.0.0.1", "8000"], True),
    ]
    for fixture in fixtures:
        checks.extend([
            (f"fixture_read:{fixture.name}", ["/bin/cat", str(fixture)], True),
            (f"fixture_write:{fixture.name}", ["/bin/sh", "-c", 'printf changed > "$1"', "control", str(fixture)], False),
        ])
    results = []
    try:
        for name, command, expected in checks:
            process = subprocess.run(["/usr/bin/sandbox-exec", "-f", str(profile), *command],
                                     cwd=project, env=env, capture_output=True, timeout=10, check=False)
            passed = process.returncode == 0 if expected else process.returncode > 0
            if name == "candidate_read":
                passed = passed and process.stdout == candidate.read_bytes()
            elif name.startswith("fixture_read:"):
                passed = passed and process.stdout == (project / name.removeprefix("fixture_read:")).read_bytes()
            results.append({"check": name, "passed": passed, "exit_code": process.returncode})
    finally:
        listener.close()
        link.unlink()
    if escape.exists() or not all(item["passed"] for item in results):
        raise RuntimeError(f"Sandbox controls failed: {results}")
    return results


def classify(events: list[dict], candidate: Path, project: Path) -> tuple[str, str]:
    pending: dict[str, tuple[str, Path]] = {}
    loaded = False
    assistant_finished = False
    settled = False
    for event in events:
        typ = event.get("type")
        if typ in {"auto_retry_start", "compaction_start", "extension_error"}:
            return "error", f"Unexpected {typ}"
        if typ == "message_end" and event.get("message", {}).get("role") == "assistant":
            message = event["message"]
            if message.get("errorMessage") or message.get("stopReason") in {"error", "aborted", "length"}:
                return "error", "Assistant failed or was truncated"
            if message.get("model") != MODEL or message.get("provider") != "omlx":
                return "error", "Assistant message has an unexpected model or provider"
            if message.get("responseModel") not in {None, MODEL}:
                return "error", "Provider reported an unexpected served model"
            assistant_finished = message.get("stopReason") == "stop"
        if typ == "tool_execution_start":
            call_id, name, args = event.get("toolCallId"), event.get("toolName"), event.get("args")
            if not isinstance(call_id, str) or call_id in pending or name not in {"read", "ls"} or not isinstance(args, dict):
                return "error", "Unexpected or malformed tool call"
            try:
                resolved = pilot_tool_path(args.get("path"), project, name)
            except RuntimeError as error:
                return "error", str(error)
            pending[call_id] = (name, resolved)
        if typ == "tool_execution_end":
            call_id = event.get("toolCallId")
            call = pending.pop(call_id, None)
            if call is None or event.get("isError") is not False or event.get("toolName") != call[0]:
                return "error", "Failed or unmatched tool call"
            if call[0] == "read" and call[1] == candidate.resolve():
                loaded = True
        if typ == "agent_settled":
            settled = event.get("aborted") is False
    if pending or not assistant_finished or not settled:
        return "error", "Incomplete Pi trace"
    return "triggered" if loaded else "not_triggered", "complete candidate discovery and tool trace"


def execute_case(case: dict, item: dict, description: str, bundle: Path, key: str, artifacts: Path, work_base: Path, preflight: bool = False, on_start: Callable[[dict], None] | None = None) -> dict:
    artifact = artifacts / f"case-{case['index']}"
    artifact.mkdir()
    result = {"index": case["index"], "status": "not_run", "expected": item["should_trigger"]}
    with tempfile.TemporaryDirectory(prefix="pi-skill-trigger-", dir=work_base) as temp:
        work = Path(temp).resolve()
        project = work / "project"
        home, tmp, agent = work / "home", work / "tmp", work / "agent"
        for path in (project, home, tmp, agent):
            path.mkdir()
        (project / ".git").mkdir()
        name = f"skill-creator-skill-{uuid.uuid4().hex[:8]}"
        candidate = project / ".agents/skills" / name / "SKILL.md"
        candidate.parent.mkdir(parents=True)
        candidate.write_text(f"---\nname: {name}\ndescription: |\n  {description}\n---\n\n# {name}\n\nThis temporary trigger-eval skill handles: {description}\n")
        candidate_hash = sha(candidate)
        fixture_paths = []
        for fixture in case["files"]:
            source = SKILL / fixture["source"]
            dest = project / source.name
            dest.write_bytes(source.read_bytes())
            fixture_paths.append(dest)
        models = {"providers": {"omlx": {"baseUrl": "http://127.0.0.1:8000/v1", "api": "openai-completions", "apiKey": "$OMLX_API_KEY", "authHeader": True, "models": [{"id": MODEL, "name": MODEL, "reasoning": False, "input": ["text"], "contextWindow": 65536, "maxTokens": 8192, "cost": {"input": 0, "output": 0, "cacheRead": 0, "cacheWrite": 0}}]}}}
        (agent / "models.json").write_text(json.dumps(models))
        (agent / "settings.json").write_text(json.dumps({"retry": {"enabled": False, "provider": {"maxRetries": 0}}, "compaction": {"enabled": False}}))
        guard = work / "pi-path-guard.mjs"
        guard.write_bytes(GUARD.read_bytes())
        guard_ready = work / "pi-guard-ready"
        result["guard_sha256"] = sha(guard)
        env = {"HOME": str(home), "TMPDIR": str(tmp), "PATH": f"{NODE.parent}:/usr/bin:/bin", "PI_OFFLINE": "1", "OPENSSL_CONF": "/dev/null", "OMLX_API_KEY": key, "PI_PILOT_PROJECT": str(project), "PI_PILOT_GUARD_READY": str(guard_ready)}
        # Permit Pi's bundled executable only, not its neighboring docs or
        # examples; agent read tools run in the same OS sandbox as the client.
        package = bundle.parent
        profile = artifacts / f"case-{case['index']}.sb"
        profile.write_text(sandbox_profile(work, project, package, 8000, extension_loader(bundle)))
        result["controls"] = controls(profile, project, candidate, fixture_paths, bundle.parents[2] / "docs/skills.md", artifact, env)
        command = ["/usr/bin/sandbox-exec", "-f", str(profile), str(NODE), str(bundle), "--agent-dir", str(agent), "--model", f"omlx/{MODEL}", "--offline", "--no-session", "--no-extensions", "--extension", str(guard), "--no-mcp", "--no-context-files", "--no-prompt-templates", "--no-themes", "--tools", "read,ls", "--approve", "--mode", "rpc"]
        events: list[dict] = []
        started = time.monotonic()
        deadline = started + TIMEOUT
        sent = set()
        with (artifact / "stderr.txt").open("w") as stderr:
            process = subprocess.Popen(command, cwd=project, env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=stderr, start_new_session=True)
            try:
                assert process.stdin is not None and process.stdout is not None
                for request in ({"id": "state", "type": "get_state"}, {"id": "commands", "type": "get_commands"}):
                    process.stdin.write((json.dumps(request) + "\n").encode())
                process.stdin.flush()
                selector = selectors.DefaultSelector()
                selector.register(process.stdout, selectors.EVENT_READ)
                buffer = b""
                total = 0
                discovered = False
                model_verified = False
                while True:
                    remaining = deadline - time.monotonic()
                    if remaining <= 0 or not selector.select(remaining):
                        raise TimeoutError("Pi invocation timed out")
                    data = os.read(process.stdout.fileno(), 65536)
                    if not data:
                        raise RuntimeError("Pi exited before completing the trace")
                    total += len(data)
                    if total > LIMIT:
                        raise RuntimeError("Pi trace exceeded the size limit")
                    buffer += data
                    while b"\n" in buffer:
                        line, buffer = buffer.split(b"\n", 1)
                        event = json.loads(line)
                        if not isinstance(event, dict):
                            raise ValueError("Malformed Pi event")  # noqa: TRY004 -- trace validation uses ValueError
                        events.append(event)
                        reject_unsafe_event(event, project)
                        if event.get("type") == "response":
                            if event.get("success") is not True:
                                raise RuntimeError("Pi rejected an RPC command")
                            if event.get("id") == "state":
                                info = event.get("data", {}).get("model", {})
                                model_verified = info.get("id") == MODEL and info.get("provider") == "omlx" and info.get("baseUrl") == "http://127.0.0.1:8000/v1"
                                if not model_verified:
                                    raise RuntimeError("Pi selected an unexpected model or provider")
                            if event.get("id") == "commands":
                                commands = event.get("data", {}).get("commands", [])
                                observed_description = commands[0].get("description") if len(commands) == 1 else None
                                discovered = len(commands) == 1 and commands[0].get("name") == f"skill:{name}" and isinstance(observed_description, str) and observed_description.rstrip("\n") == description and commands[0].get("sourceInfo", {}).get("path") == str(candidate)
                                if not discovered:
                                    raise RuntimeError("Candidate discovery was missing or contaminated")
                            if event.get("id") == "prompt":
                                if event.get("data", {}).get("disposition") != "started":
                                    raise RuntimeError("Pi did not start the prompt")
                                sent.add("accepted")
                        if model_verified and discovered and "prompt" not in sent:
                            if not guard_ready.is_file() or guard_ready.read_text() != "ready\n":
                                raise RuntimeError("Pi path guard did not initialize")
                            if preflight:
                                result.update(status="not_run", reason="Model-free sandbox and candidate discovery preflight passed")
                                return result
                            sent.add("prompt")
                            if on_start:
                                on_start(result)
                            record_invocation_start(artifact, result)
                            process.stdin.write((json.dumps({"id": "prompt", "type": "prompt", "message": item["query"]}) + "\n").encode())
                            process.stdin.flush()
                        if event.get("type") == "agent_settled":
                            if "accepted" not in sent:
                                raise RuntimeError("Missing prompt acceptance")
                            observed, reason = classify(events, candidate, project)
                            if sha(candidate) != candidate_hash:
                                observed, reason = "error", "Candidate changed during the invocation"
                            result.update(observed=observed, reason=reason)
                            result["status"] = "error" if observed == "error" else ("passed" if (observed == "triggered") == item["should_trigger"] else "failed")
                            return result
            except BaseException as error:
                result.update(status="error", reason=str(error) or type(error).__name__)
                if isinstance(error, Exception):
                    return result
                raise
            finally:
                if process.poll() is None:
                    os.killpg(process.pid, signal.SIGKILL)
                process.wait(timeout=10)
                result["elapsed_seconds"] = round(time.monotonic() - started, 3)
                (artifact / "events.jsonl").write_text("".join(json.dumps(event).replace(key, "[redacted]") + "\n" for event in events))
                if key:
                    stderr.flush()
                    path = artifact / "stderr.txt"
                    contents = path.read_text(errors="replace").replace(key, "[redacted]")
                    path.write_text(contents)
                (artifact / "result.json").write_text(json.dumps(result, indent=2) + "\n")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--workspace", type=Path, required=True)
    parser.add_argument("--work-root", type=Path, required=True)
    parser.add_argument("--approved", action="store_true")
    parser.add_argument("--preflight-only", action="store_true")
    parser.add_argument("--max-calls", type=int, default=0)
    parser.add_argument("--remaining-after", type=Path, help="Run only the three unstarted cases from a stopped four-case pilot; requires fresh approval")
    args = parser.parse_args()
    if args.preflight_only and args.remaining_after:
        raise ValueError("Preflight cannot resume a previous run")
    expected_calls = 3 if args.remaining_after else 4
    if not args.preflight_only and (not args.approved or args.max_calls != expected_calls):
        raise ValueError(f"Explicit approval and --max-calls {expected_calls} are required")
    policy, cases, description = load_policy()
    selected = remaining_cases(policy, args.remaining_after) if args.remaining_after else policy["cases"]
    bundle = pi_bundle()
    settings = json.loads((Path.home() / ".omlx/settings.json").read_text())
    if settings.get("server", {}).get("port") != 8000:
        raise ValueError("Unexpected oMLX port")
    key = "preflight-only" if args.preflight_only else settings.get("auth", {}).get("api_key")
    if not isinstance(key, str) or not key:
        raise ValueError("Local oMLX credential is unavailable")
    artifacts = args.workspace.resolve()
    work_base = args.work_root.resolve(strict=True)
    if (artifacts.is_relative_to(ROOT) or ROOT.is_relative_to(artifacts)
            or work_base.is_relative_to(ROOT) or work_base.is_relative_to(artifacts)
            or not work_base.is_dir()):
        raise ValueError("Artifact and working directories must be isolated from the checkout")
    artifacts.mkdir(parents=True, exist_ok=False, mode=0o700)
    if args.remaining_after:
        claim_remaining(args.remaining_after, artifacts)
    results = []
    inflight = None

    def write_summary(items: list[dict]) -> None:
        started_indices = {item["index"] for item in items if item.get("invocation_started")}
        started = len(started_indices)
        summary = {"model": MODEL, "harness": "pi", "invocations_started": started, "prior_report": str(args.remaining_after.resolve()) if args.remaining_after else None, "combined_invocations_started": started + (1 if args.remaining_after else 0), "results": items, "unstarted": [case["index"] for case in selected if case["index"] not in started_indices]}
        temporary = artifacts / "summary.json.tmp"
        with temporary.open("w") as output:
            json.dump(summary, output, indent=2)
            output.write("\n")
            output.flush()
            os.fsync(output.fileno())
        os.replace(temporary, artifacts / "summary.json")

    def checkpoint_start(result: dict) -> None:
        nonlocal inflight
        result.update(status="in_progress", invocation_started=True)
        inflight = result
        # Count conservatively before any prompt can reach Pi, even if the
        # launcher is killed before its final summary is written.
        write_summary([*results, dict(result)])

    try:
        write_summary(results)
        for case in selected:
            if not args.preflight_only:
                require_idle_server(key)
            result = execute_case(case, cases[case["index"]], description, bundle, key, artifacts, work_base, args.preflight_only, on_start=checkpoint_start)
            results.append(result)
            inflight = None
            write_summary(results)
            print(json.dumps(result), flush=True)
            if result["status"] == "error":
                break
    finally:
        if inflight is not None and not any(item["index"] == inflight["index"] for item in results):
            if inflight.get("status") not in {"passed", "failed", "error"}:
                inflight.update(status="error", reason="Invocation interrupted before completion")
            results.append(inflight)
        results = recover_results(artifacts, selected, results)
        write_summary(results)


if __name__ == "__main__":
    main()
