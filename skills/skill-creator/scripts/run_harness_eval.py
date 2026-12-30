#!/usr/bin/env python3
"""Run task evals through the selected agent harness.

This companion to Anthropic's skill-creator runs eval prompts with a skill and
baseline runs, then writes the workspace layout expected by the bundled viewer
and aggregation scripts. Original project copyright and Apache-2.0 license are
retained in ../LICENSE.txt.

ScaryPilot modifications: isolate candidate staging and mutations per task run,
and refuse existing iteration/run directories to prevent stale artifact reuse.
Keep same-name fixtures distinct and recognize both usage token key spellings.
"""

from __future__ import annotations

import argparse
import json
import os
import shlex
import shutil
import stat
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from contextlib import ExitStack
from pathlib import Path

if __package__ in {None, ""}:
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from scripts.harnesses import (
    build_task_prompt,
    choose_harness,
    HARNESS_INFO,
    codex_command,
    copilot_command,
    ensure_harness_discovery_isolation,
    extract_final_text,
    opencode_command,
    pi_command,
    resolve_eval_root,
    run_command,
    staged_skill,
    validate_pi_trace,
)
from scripts.utils import parse_skill_md, safe_slug


def load_evals(path: Path) -> tuple[str | None, list[dict]]:
    data = json.loads(path.read_text())
    if isinstance(data, list):
        return None, data
    return data.get("skill_name"), data.get("evals", [])


def copy_input_files(files: list[str], skill_path: Path, run_dir: Path) -> list[str]:
    copied: list[str] = []
    inputs_dir = run_dir / "inputs"
    for index, file_ref in enumerate(files or []):
        src = Path(file_ref)
        if not src.is_absolute():
            src = (skill_path / src).resolve()
        if not src.exists():
            copied.append(f"MISSING: {src}")
            continue
        dest = inputs_dir / str(index) / src.name
        dest.parent.mkdir(parents=True, exist_ok=True)
        if src.is_dir():
            shutil.copytree(src, dest)
        else:
            shutil.copy2(src, dest)
        copied.append(str(dest.resolve()))
    return copied


def ensure_secure_output_copy_supported() -> None:
    if (not hasattr(os, "O_NOFOLLOW") or not hasattr(os, "O_DIRECTORY")
            or os.open not in os.supports_dir_fd or os.scandir not in os.supports_fd):
        raise RuntimeError("Secure Codex artifact copying requires no-follow directory descriptor support")


def copy_workspace_outputs(root: Path, run_dir: Path, outputs_dir: Path) -> None:
    """Copy regular artifacts without following links out of the workspace.

    Walk from an already-open workspace descriptor so replacement of any
    output path component with a symlink cannot redirect a subsequent read.
    """
    ensure_secure_output_copy_supported()
    directory_flags = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW

    def copy_directory(source_fd: int, destination: Path) -> None:
        with os.scandir(source_fd) as entries:
            for entry in entries:
                mode = entry.stat(follow_symlinks=False).st_mode
                target = destination / entry.name
                if stat.S_ISDIR(mode):
                    child = os.open(entry.name, directory_flags, dir_fd=source_fd)
                    try:
                        target.mkdir()
                        copy_directory(child, target)
                    finally:
                        os.close(child)
                elif stat.S_ISREG(mode):
                    flags = os.O_RDONLY | os.O_NOFOLLOW | getattr(os, "O_NONBLOCK", 0)
                    descriptor = os.open(entry.name, flags, dir_fd=source_fd)
                    with os.fdopen(descriptor, "rb") as source:
                        info = os.fstat(source.fileno())
                        if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
                            raise ValueError(f"Unsupported Codex artifact: {entry.name}")
                        with target.open("xb") as output:
                            shutil.copyfileobj(source, output)
                        target.chmod(stat.S_IMODE(info.st_mode))
                else:
                    raise ValueError(f"Unsupported Codex artifact (including symlinks): {entry.name}")

    root_fd = os.open(root, directory_flags)
    try:
        run_fd = os.open(run_dir.name, directory_flags, dir_fd=root_fd)
        try:
            try:
                output_fd = os.open("outputs", directory_flags, dir_fd=run_fd)
            except FileNotFoundError:
                return
            try:
                copy_directory(output_fd, outputs_dir)
            finally:
                os.close(output_fd)
        finally:
            os.close(run_fd)
    finally:
        os.close(root_fd)


def run_one(
    harness: str,
    eval_item: dict,
    config: str,
    skill_path: Path,
    project_root: Path,
    run_dir: Path,
    model: str | None,
    timeout: int,
) -> dict:
    if harness not in HARNESS_INFO:
        raise ValueError(f"Unsupported harness: {harness}")
    if harness == "codex":
        ensure_secure_output_copy_supported()
    run_dir.mkdir(parents=True, exist_ok=False)
    outputs_dir = run_dir / "outputs"
    outputs_dir.mkdir(parents=True, exist_ok=True)
    # Codex's workspace-write sandbox cannot write to the external run
    # directory. Stage both inputs and outputs inside its disposable workspace
    # and copy them back before that workspace is removed.
    codex_workspace = harness == "codex"
    input_files = [] if codex_workspace else copy_input_files(
        eval_item.get("files", []), skill_path, run_dir,
    )

    use_skill = config == "with_skill"
    start_iso = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    with resolve_eval_root(project_root) as root, ExitStack() as staging:
        ensure_harness_discovery_isolation(harness, root)
        agent_run_dir = None
        agent_outputs_dir = outputs_dir
        if codex_workspace:
            agent_run_dir = Path(tempfile.mkdtemp(prefix="skill-eval-run-", dir=root))
            agent_outputs_dir = agent_run_dir / "outputs"
            agent_outputs_dir.mkdir()
            input_files = copy_input_files(eval_item.get("files", []), skill_path, agent_run_dir)
            agent_inputs_dir = agent_run_dir / "inputs"
            if agent_inputs_dir.exists():
                shutil.copytree(agent_inputs_dir, run_dir / "inputs")

        staged_path = None
        if use_skill:
            # Stage before constructing the prompt. In particular, Codex and
            # OpenCode must never receive the original installed skill path.
            _, staged_path = staging.enter_context(staged_skill(harness, skill_path, root))
        prompt_skill_path = staged_path.relative_to(root) if staged_path else None
        prompt = build_task_prompt(
            eval_item["prompt"],
            outputs_dir=agent_outputs_dir,
            input_files=input_files,
            skill_path=prompt_skill_path,
            harness=harness,
        )

        if harness == "copilot":
            args = copilot_command(prompt, model=model)
            code, stdout, stderr, elapsed = run_command(args, cwd=root, timeout=timeout)
        elif harness == "pi":
            args = pi_command(
                prompt, skill_path=staged_path if use_skill else None,
                model=model, no_skills=not use_skill, approve_project=True,
            )
            code, stdout, stderr, elapsed = run_command(args, cwd=root, timeout=timeout)
            if code == 0:
                try:
                    validate_pi_trace(stdout)
                except RuntimeError as error:
                    code = 1
                    stderr += f"\n{error}"
        elif harness == "codex":
            args = codex_command(prompt, model=model, cwd=root)
            code, stdout, stderr, elapsed = run_command(args, cwd=root, timeout=timeout)
        elif harness == "opencode":
            args = opencode_command(prompt, model=model)
            code, stdout, stderr, elapsed = run_command(args, cwd=root, timeout=timeout)
        else:
            raise RuntimeError(f"Unsupported harness: {harness}")

        if codex_workspace and agent_run_dir is not None:
            copy_workspace_outputs(root, agent_run_dir, outputs_dir)

    final_text = extract_final_text(harness, stdout)
    if not any(outputs_dir.iterdir()) and final_text:
        (outputs_dir / "final_answer.md").write_text(final_text + "\n")

    end_iso = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    transcript = (
        f"# Harness Eval Transcript\n\n"
        f"## Harness\n\n{harness}\n\n"
        f"## Configuration\n\n{config}\n\n"
        f"## Eval Prompt\n\n{eval_item['prompt']}\n\n"
        f"## Command Exit Code\n\n{code}\n\n"
        f"## STDOUT\n\n```\n{stdout}\n```\n\n"
        f"## STDERR\n\n```\n{stderr}\n```\n"
    )
    (run_dir / "transcript.md").write_text(transcript)
    (outputs_dir / "transcript.md").write_text(transcript)

    total_tokens = 0
    # Best-effort token/usage extraction from JSONL events.
    for line in stdout.split("\n"):
        try:
            event = json.loads(line)
        except json.JSONDecodeError:
            continue
        blob = json.dumps(event)
        if "totalTokens" in blob or "total_tokens" in blob:
            def walk(obj):
                nonlocal total_tokens
                if isinstance(obj, dict):
                    for k, v in obj.items():
                        if k in {"totalTokens", "total_tokens"} and isinstance(v, int):
                            total_tokens = max(total_tokens, v)
                        else:
                            walk(v)
                elif isinstance(obj, list):
                    for x in obj:
                        walk(x)
            walk(event)

    timing = {
        "executor_start": start_iso,
        "executor_end": end_iso,
        "executor_duration_seconds": round(elapsed, 3),
        "total_duration_seconds": round(elapsed, 3),
        "duration_ms": int(elapsed * 1000),
        "total_tokens": total_tokens,
        "harness": harness,
        "exit_code": code,
    }
    (run_dir / "timing.json").write_text(json.dumps(timing, indent=2) + "\n")

    output_chars = sum(len(p.read_text(errors="replace")) for p in outputs_dir.rglob("*") if p.is_file() and p.stat().st_size < 2_000_000)
    metrics = {
        "tool_calls": {},
        "total_tool_calls": 0,
        "total_steps": 0,
        "files_created": [str(p.relative_to(outputs_dir)) for p in outputs_dir.rglob("*") if p.is_file()],
        "errors_encountered": 0 if code == 0 else 1,
        "output_chars": output_chars,
        "transcript_chars": len(transcript),
        "harness": harness,
    }
    (outputs_dir / "metrics.json").write_text(json.dumps(metrics, indent=2) + "\n")

    return {"harness": harness, "config": config, "run_dir": str(run_dir), "exit_code": code, "elapsed": elapsed}


def main() -> None:
    parser = argparse.ArgumentParser(description="Run task evals with a selected harness and baseline")
    parser.add_argument("--evals", required=True, help="Path to evals/evals.json")
    parser.add_argument("--skill-path", required=True, help="Path to skill directory under test")
    parser.add_argument("--workspace", default=None, help="Workspace root (default: <skill-name>-workspace)")
    parser.add_argument("--iteration", type=int, default=1, help="Iteration number")
    parser.add_argument("--harness", default="auto", help="Harness: auto (default), all, copilot, codex, opencode, or pi")
    parser.add_argument("--model", default=None, help="Model to pass to harness")
    parser.add_argument("--timeout", type=int, default=900, help="Timeout per run in seconds")
    parser.add_argument("--num-workers", type=int, default=2, help="Parallel runs")
    parser.add_argument("--runs-per-config", type=int, default=1, help="Repetitions per eval/config/harness")
    parser.add_argument("--no-baseline", action="store_true", help="Only run with_skill")
    parser.add_argument("--project-root", default=None, help="Seed project context copied into fresh per-run working directories. Not a security sandbox; broad-permission agents require external isolation.")
    args = parser.parse_args()

    skill_path = Path(args.skill_path).resolve()
    name, _, _ = parse_skill_md(skill_path)
    eval_skill_name, evals = load_evals(Path(args.evals))
    if not evals:
        print("No evals found", file=sys.stderr)
        sys.exit(1)

    harnesses = choose_harness(args.harness, trigger_only=False)
    workspace = Path(args.workspace or f"{name}-workspace").resolve()
    iteration_dir = workspace / f"iteration-{args.iteration}"
    iteration_dir.mkdir(parents=True, exist_ok=False)

    with resolve_eval_root(args.project_root) as project_root:
        futures = []
        with ThreadPoolExecutor(max_workers=args.num_workers) as executor:
            for eval_idx, item in enumerate(evals):
                eval_id = item.get("id", eval_idx)
                eval_name = safe_slug(item.get("name") or item.get("eval_name") or f"eval-{eval_id}")
                eval_dir = iteration_dir / f"eval-{eval_id}-{eval_name}"
                eval_dir.mkdir(parents=True, exist_ok=True)
                assertions = item.get("assertions", item.get("expectations", []))
                metadata = {
                    "eval_id": eval_id,
                    "eval_name": eval_name,
                    "prompt": item["prompt"],
                    "assertions": assertions,
                    "harnesses": harnesses,
                }
                (eval_dir / "eval_metadata.json").write_text(json.dumps(metadata, indent=2) + "\n")

                configs = ["with_skill"] + ([] if args.no_baseline else ["without_skill"])
                for harness in harnesses:
                    for config in configs:
                        for run_n in range(1, args.runs_per_config + 1):
                            run_dir = eval_dir / f"{harness}_{config}" / f"run-{run_n}"
                            futures.append(executor.submit(
                                run_one, harness, item, config, skill_path, project_root, run_dir, args.model, args.timeout
                            ))

            for future in as_completed(futures):
                result = future.result()
                print(f"{result['harness']} {result['config']} -> {result['run_dir']} ({result['elapsed']:.1f}s, exit={result['exit_code']})")

    print(f"\nWorkspace: {iteration_dir}")
    print("Next steps:")
    print(f"  1. Grade runs and write grading.json files under each run directory.")
    helper_root = Path(__file__).resolve().parents[1]
    aggregate = shlex.join([sys.executable, str(helper_root / "scripts/aggregate_benchmark.py"), str(iteration_dir), "--skill-name", name])
    review = shlex.join([sys.executable, str(helper_root / "eval-viewer/generate_review.py"), str(iteration_dir), "--skill-name", name, "--static", str(iteration_dir / "review.html")])
    print(f"  2. Aggregate: {aggregate}")
    print(f"  3. Review: {review}")


if __name__ == "__main__":
    main()
