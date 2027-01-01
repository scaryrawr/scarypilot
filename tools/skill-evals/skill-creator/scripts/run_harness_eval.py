#!/usr/bin/env python3
"""Sequential, file-only Copilot task evals. Adapted from skill-creator.

Copyright 2026 Anthropic, PBC. Apache-2.0, see ../LICENSE.txt.
Explicit task compliance, not natural trigger discovery.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import shutil
import sys
from pathlib import Path

if __package__ in {None, ""}:
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from scripts.grading import verify_grading
from scripts.harnesses import (
    TOOLS,
    EvidenceError,
    cli_fingerprint,
    common_arguments,
    copilot_command,
    create_sandbox,
    file_inventory,
    fixture_sources,
    isolated_environment,
    parse_evidence,
    preflight,
    retain_sandbox,
    run_command,
    stage_skill,
    validate_workspace,
    write_json,
)
from scripts.utils import parse_skill_md, safe_slug

PIXEL_SUITE_SHA256 = "29ae78fd7c63fa0e9d901a791fd963f1bc0b36d734ea6514d48ee0bf3df79a28"
PIXEL_OUTPUTS = ("index.html", "palette.json", "art-brief.md", "README.md")
CREATOR_SUITE_SHA256 = "8391319612c0c75ad6cfa75f64bac97787f15b3ad87b7f3b9e52e051879fffb8"
CREATOR_CASES = (1, 2, 4, 5, 6)


def creator_outputs(case_id: int) -> tuple[str, ...]:
    if case_id not in {1, 2}:
        return ()
    root = "csv-normalizer" if case_id == 1 else "redundant-skill"
    return tuple(f"{root}/{relative}" for relative in (
        "SKILL.md", "evals/evals.json", "evals/trigger-evals.json",
        "scripts/normalize.py", "references/workflow.md",
        "evals/files/messy.csv", "evals/files/quoted.csv", "evals/files/malformed.csv",
    ))


def load_evals(path: Path, case_ids: list[int] | None, skill: Path) -> list[dict]:
    data = json.loads(path.read_text())
    if not isinstance(data, dict) or not isinstance(data.get("evals"), list):
        raise ValueError("Expected an evals object")  # noqa: TRY004 -- CLI reports ValueError as not_run
    name = parse_skill_md(skill)[0]
    pins = {"pixel-art": PIXEL_SUITE_SHA256, "skill-creator": CREATOR_SUITE_SHA256}
    if name not in pins or data.get("skill_name") != name:
        raise ValueError("not_run: only reviewed pixel-art and skill-creator task suites are supported")
    if hashlib.sha256(path.read_bytes()).hexdigest() != pins[name]:
        raise ValueError(f"not_run: {name} task suite changed; review its execution policy")
    ids = [item.get("id") for item in data["evals"] if isinstance(item, dict)]
    if len(ids) != len(data["evals"]) or any(type(i) is not int for i in ids) or len(ids) != len(set(ids)):
        raise ValueError("Task case ids must be unique integers")
    selected_ids = case_ids if case_ids is not None else ids
    if len(selected_ids) != len(set(selected_ids)) or set(selected_ids) - set(ids):
        raise ValueError("Unknown or duplicate --case-id")
    if name == "skill-creator" and set(selected_ids) - set(CREATOR_CASES):
        raise ValueError("not_run: skill-creator packaging case needs command execution and is not admitted")
    file_inventory(skill)
    return [item for item in data["evals"] if item["id"] in selected_ids]


def build_task_prompt(prompt: str, candidate: str | None, output_paths: tuple[str, ...], skill_name: str = "pixel-art") -> str:
    instructions = [
        prompt,
        "",
        "This is a file-only eval in an empty disposable workspace. Available tools are skill and view"
        + (", plus create, edit, and apply_patch for the listed outputs." if output_paths else "."),
        "Do not execute commands, helpers, plugins, MCPs, installations, or network requests. State unavailable interaction and visual checks honestly.",
        "Do not change inputs/ or .github/skills/.",
    ]
    if output_paths:
        if skill_name == "pixel-art":
            instructions.extend([
            "Make the game self-contained in outputs/index.html with inline drawing, styles, and code.",
            "Write the palette, art brief, and launch/controls instructions to the other listed files.",
            ])
        else:
            instructions.append("Create the requested skill under outputs/. Optional resources may use only the listed paths; do not create unused placeholders.")
        instructions.extend([
            "Only these output paths are writable:",
            *[f"- outputs/{path}" for path in output_paths],
        ])
    else:
        instructions.append("Answer in your final response only; do not write files.")
    if candidate:
        instructions.append(f"Load and follow the staged candidate skill {candidate}.")
    else:
        instructions.append("Do not load a skill; work from the task alone.")
    return "\n".join(instructions)


def run_one(item: dict, config: str, skill: Path, run_dir: Path, args: argparse.Namespace) -> dict:
    run_dir.mkdir(parents=True)
    sandbox = create_sandbox()
    try:
        return _run_one(item, config, skill, run_dir, args, sandbox)
    finally:
        if sandbox.exists():
            shutil.rmtree(sandbox)


def _run_one(item: dict, config: str, skill: Path, run_dir: Path, args: argparse.Namespace, sandbox: Path) -> dict:
    outputs = sandbox / "outputs"
    outputs.mkdir()
    inputs = sandbox / "inputs"
    inputs.mkdir()
    sources = fixture_sources(item["files"], skill)
    for source in sources:
        dest = inputs / source.name
        if source.is_dir():
            shutil.copytree(source, dest, symlinks=True)
        else:
            shutil.copyfile(source, dest, follow_symlinks=False)
    candidate = None
    if config == "with_skill":
        candidate, _ = stage_skill(skill, sandbox, trigger=False)
    skill_name = parse_skill_md(skill)[0]
    output_paths = creator_outputs(item["id"]) if skill_name == "skill-creator" else PIXEL_OUTPUTS if item["id"] == 1 else ()
    tools = TOOLS if output_paths else ("skill", "view")
    before = file_inventory(sandbox)
    env = isolated_environment(run_dir, args.auth_env)
    prompt = build_task_prompt(item["prompt"], candidate, output_paths, skill_name)
    (run_dir / "prompt.txt").write_text(prompt)
    manifest = {
        "kind": "explicit_task_compliance", "eval_id": item["id"], "config": config,
        "candidate": candidate, "requested_model": args.model, "observed_models": [],
        "cli_executable": args.cli, "timeout_seconds": args.timeout,
        "cli_fingerprint": cli_fingerprint(args.cli),
        "approved": args.approved, "max_calls": args.max_calls,
        "status": "error", "run_dir": str(run_dir), "sandbox": str(sandbox),
        "input_hashes": before, "usage": None, "tool_policy": list(tools),
        "output_paths": list(output_paths),
        "skill_name": skill_name,
        "source_hashes": file_inventory(skill),
        "grader_sha256": hashlib.sha256(Path(__file__).with_name("grading.py").read_bytes()).hexdigest(),
    }
    write_json(run_dir / "run_manifest.json", manifest)
    try:
        command = copilot_command(prompt, args.model, sandbox, args.cli, writable_outputs=bool(output_paths), output_paths=output_paths)
        command.extend(["--usage-output-file", str(run_dir / "usage.json")])
        code, failure = run_command(command, sandbox, run_dir, args.timeout, env)
        manifest["exit_code"] = code
        if failure:
            raise EvidenceError(failure)
        if (run_dir / "raw.jsonl").stat().st_size > 20 * 1024 * 1024:
            raise EvidenceError("trace_size_limit")
        raw = (run_dir / "raw.jsonl").read_text()
        evidence = parse_evidence(raw, candidate, args.model, sandbox, tools=tools, output_paths=output_paths)
        manifest["observed_models"] = evidence.models
        manifest["usage"] = evidence.usage
        (run_dir / "response.md").write_text(evidence.final_text)
        after = file_inventory(sandbox)
        protected_before = {path: digest for path, digest in before.items() if not path.startswith("outputs/")}
        protected_after = {path: digest for path, digest in after.items() if not path.startswith("outputs/")}
        if protected_before != protected_after:
            raise EvidenceError("write_scope_violation")
        shutil.copytree(outputs, run_dir / "outputs")
        (run_dir / "transcript.md").write_text("# Copilot task transcript\n\n```jsonl\n" + raw + "\n```\n")
        assertions = item.get("assertions", item.get("expectations", []))
        checks = {
            "expected_skill_usage": evidence.candidate_loaded == (config == "with_skill"),
            "output_scope": set(file_inventory(outputs)).issubset(output_paths),
        }
        grading = {
            "status": "not_run" if all(checks.values()) else "failed",
            "grader": f"{skill_name}-independent-review-pending",
            "reason": "Independent output and behavior review required; no lexical auto-pass.",
            "expectations": [
                {"text": text, "passed": None, "evidence": "Awaiting independent review"}
                for text in assertions
            ],
            "execution_checks": checks,
            "limitations": "File-only candidate tools cannot establish executed gameplay or visual quality." if skill_name == "pixel-art" else "File-only skill authoring and review; no nested inference, helper execution, discovery, or end-to-end hill-climb execution is established.",
        }
        write_json(run_dir / "grading.json", grading)
        # Read back the persisted grade, not an in-memory optimistic verdict.
        manifest["status"] = verify_grading(json.loads((run_dir / "grading.json").read_text()), assertions)
        manifest["reason"] = grading.get("reason")
    except (EvidenceError, OSError, ValueError) as error:
        manifest.update(status="error", reason=str(error))
    finally:
        try:
            retain_sandbox(sandbox, run_dir)
        except (OSError, ValueError) as error:
            manifest.update(status="error", reason=str(error))
    manifest["snapshot"] = str(run_dir / "sandbox")
    write_json(run_dir / "run_manifest.json", manifest)
    return manifest


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    common_arguments(parser)
    parser.add_argument("--evals", required=True)
    parser.add_argument("--case-id", type=int, action="append")
    parser.add_argument("--iteration", type=int, default=1)
    parser.add_argument("--runs-per-config", type=int, default=1)
    parser.add_argument("--baseline", action="store_true", help="Explicit optional no-skill arm (not a base-vs-head comparison)")
    parser.add_argument("--no-baseline", action="store_true", help="Compatibility flag; no baseline is already the default")
    args = parser.parse_args(argv)
    try:
        skill = Path(args.skill_path).absolute()
        cases = load_evals(Path(args.evals), args.case_id, skill)
        configs = ["with_skill"] + (["without_skill"] if args.baseline else [])
        if args.baseline and args.no_baseline:
            raise ValueError("Conflicting baseline flags")
        if args.runs_per_config < 1 or args.iteration < 1:
            raise ValueError("Repetitions and iteration must be positive")
        calls = len(cases) * len(configs) * args.runs_per_config
        preflight(args, calls)
        workspace = validate_workspace(Path(args.workspace).absolute(), skill)
        root = workspace / f"iteration-{args.iteration}"
        root.mkdir(exist_ok=False, mode=0o700)
        runs = []
        write_json(root / "execution_manifest.json", {"status": "running", "planned_calls": calls, "max_calls": args.max_calls, "model": args.model})
        for item in cases:
            eval_dir = root / f"eval-{item['id']}-{safe_slug(item.get('name', 'eval'))}"
            eval_dir.mkdir()
            write_json(eval_dir / "eval_metadata.json", {
                "eval_id": item["id"], "eval_name": item.get("name", ""),
                "prompt": item["prompt"], "assertions": item.get("assertions", item.get("expectations", [])),
                "harnesses": ["copilot"],
            })
            for config in configs:
                for repetition in range(1, args.runs_per_config + 1):
                    run_dir = eval_dir / f"copilot_{config}" / f"run-{repetition}"
                    runs.append(run_one(item, config, skill, run_dir, args))
        status = "error" if any(r["status"] == "error" for r in runs) else "failed" if any(r["status"] == "failed" for r in runs) else "not_run" if any(r["status"] != "passed" for r in runs) else "passed"
        output = {"kind": "explicit_task_compliance", "status": status, "planned_calls": calls,
                  "max_calls": args.max_calls, "approved": args.approved, "model": args.model,
                  "runs": runs, "workspace": str(root)}
        write_json(root / "execution_manifest.json", output)
    except (OSError, ValueError) as error:
        output = {"status": "not_run", "reason": str(error)}
    if args.output:
        write_json(Path(args.output), output)
    print(json.dumps(output, indent=2))
    return 0 if output["status"] == "passed" else 1


if __name__ == "__main__":
    sys.exit(main())
