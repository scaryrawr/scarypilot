#!/usr/bin/env python3
"""Harness-neutral agent helpers for skill-creator.

Modified from Anthropic's skill-creator distribution. The adapters support
GitHub Copilot CLI, Codex CLI, OpenCode, and Pi while retaining
Copilot's project-skill layout. Original project copyright and Apache-2.0
license are retained in ../LICENSE.txt.

ScaryPilot modifications: give each eval invocation a fresh working copy and
stop spawned tools on timeout or interruption using a POSIX process group or
Windows task tree.
"""

from __future__ import annotations

import json
import os
import re
import shlex
import shutil
import signal
import subprocess
import tempfile
import time
import unicodedata
from urllib.parse import unquote_to_bytes, urlsplit
import uuid
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path, PureWindowsPath
from typing import Iterator

from scripts.utils import parse_skill_md


SUPPORTED_HARNESSES = ("copilot", "pi", "codex", "opencode")
DEFAULT_HARNESS = "auto"
SEED_SKILL_ROOTS = (
    ".agents/skills", ".github/skills", ".opencode/skills", ".opencode/skill",
    ".pi/skills", ".codex/skills", ".claude/skills", ".claude/commands",
)
OPENCODE_ANCESTOR_SKILL_ROOTS = (
    ".agents/skills", ".claude/skills", ".opencode/skills", ".opencode/skill",
)


@dataclass(frozen=True)
class HarnessInfo:
    name: str
    executable: str
    supports_native_skills: bool
    supports_trigger_eval: bool
    notes: str
    # Directory used for directory-based skills.
    skill_root: str = ".agents/skills"


HARNESS_INFO: dict[str, HarnessInfo] = {
    "copilot": HarnessInfo(
        name="copilot",
        executable="copilot",
        supports_native_skills=True,
        supports_trigger_eval=True,
        notes="GitHub Copilot CLI loads project skills from .github/skills or shared .agents/skills and personal skills from ~/.copilot/skills or ~/.agents/skills.",
        skill_root=".github/skills",
    ),
    "pi": HarnessInfo(
        name="pi",
        executable="pi",
        supports_native_skills=True,
        supports_trigger_eval=True,
        notes="Pi discovers .agents/skills and also supports explicit --skill paths and --no-skills for baselines.",
    ),
    "codex": HarnessInfo(
        name="codex",
        executable="codex",
        supports_native_skills=True,
        supports_trigger_eval=True,
        notes="Codex CLI discovers .agents/skills. Newer CLI versions may omit descriptions from the initial skill list.",
    ),
    "opencode": HarnessInfo(
        name="opencode",
        executable="opencode",
        supports_native_skills=True,
        supports_trigger_eval=True,
        notes="OpenCode discovers .agents/skills compatibility sources and native .opencode/skills; skill IDs come from paths.",
    ),
}


def normalize_harness(name: str) -> str:
    name = name.lower().strip()
    aliases = {
        "auto": "auto",
        "all": "all",
        "github-copilot": "copilot",
        "gh-copilot": "copilot",
        "openai-codex": "codex",
        "open-code": "opencode",
        "opencode-cli": "opencode",
    }
    normalized = aliases.get(name, name)
    if normalized not in (*SUPPORTED_HARNESSES, "auto", "all"):
        raise ValueError(f"Unknown harness '{name}'. Expected one of: {', '.join(SUPPORTED_HARNESSES)}, auto, all")
    return normalized


def command_exists(command: str) -> bool:
    return shutil.which(command) is not None


def available_harnesses(trigger_only: bool = False) -> list[str]:
    result = []
    for name in SUPPORTED_HARNESSES:
        info = HARNESS_INFO[name]
        if trigger_only and not info.supports_trigger_eval:
            continue
        if command_exists(info.executable):
            result.append(name)
    return result


def detect_current_harness() -> str | None:
    """Best-effort detection of the agent harness running this script."""
    env = os.environ
    # Session-specific OpenCode markers are more reliable than a globally
    # exported CODEX_HOME or provider credential.
    if env.get("OPENCODE") or env.get("OPENCODE_SESSION_ID") or env.get("OPENCODE_TERMINAL"):
        return "opencode"
    if env.get("PI_CODING_AGENT"):
        return "pi"
    if env.get("CODEX_SANDBOX") or env.get("CODEX_HOME"):
        return "codex"
    # Copilot does not consistently set a public env marker in subprocesses.
    for key in env:
        if key.startswith("COPILOT_"):
            return "copilot"
    return None


def choose_harness(requested: str = DEFAULT_HARNESS, trigger_only: bool = False) -> list[str]:
    requested = normalize_harness(requested)
    if requested == "all":
        selected = available_harnesses(trigger_only=trigger_only)
        if not selected:
            raise RuntimeError("No supported harness CLIs are available on PATH")
        return selected
    if requested == "auto":
        # Prefer the harness that launched this process. Only when that cannot
        # be determined (or its CLI is unavailable) fall back to an installed
        # supported harness; never silently force Copilot.
        current = detect_current_harness()
        if current in HARNESS_INFO and command_exists(HARNESS_INFO[current].executable):
            if not trigger_only or HARNESS_INFO[current].supports_trigger_eval:
                return [current]
        # With no current-harness marker, use a neutral deterministic fallback
        # rather than giving Copilot priority through registry order.
        selected = sorted(available_harnesses(trigger_only=trigger_only))
        if not selected:
            raise RuntimeError("No supported harness CLIs are available on PATH")
        return [selected[0]]
    info = HARNESS_INFO[requested]
    if trigger_only and not info.supports_trigger_eval:
        raise RuntimeError(f"Harness '{requested}' does not support native trigger evals")
    if not command_exists(info.executable):
        raise RuntimeError(f"Harness executable not found on PATH: {info.executable}")
    return [requested]


def find_project_root(start: Path | None = None) -> Path:
    """Find a likely project root by walking up from start/cwd."""
    current = (start or Path.cwd()).resolve()
    markers = (".git", ".github", ".agents", ".opencode", ".claude", ".mcp.json")
    for parent in [current, *current.parents]:
        if any((parent / marker).exists() for marker in markers):
            return parent
    return current


@contextmanager
def sandbox_project_root(prefix: str = "skill-eval-sandbox-") -> Iterator[Path]:
    """Yield an isolated throwaway git repo to run eval harness CLIs in.

    Eval harnesses launch real agent subprocesses with broad permissions that
    *carry out* each prompt and can mutate whatever git repo is the working
    directory (creating stray branches, remotes, fetched refs, or commits).
    Running inside a disposable, git-initialized sandbox keeps those side
    effects contained instead of hitting a real repository such as
    ``~/.agents`` or a project checkout. Cleaned up on exit.
    """
    with tempfile.TemporaryDirectory(prefix=prefix) as tmp:
        yield _init_sandbox_dir(Path(tmp).resolve())


def create_sandbox_project_root(prefix: str = "skill-eval-sandbox-") -> Path:
    """Create a persistent sandbox project root; the caller must clean it up.

    Use this when a context manager does not fit the call site (e.g. a long
    loop). See ``sandbox_project_root`` for why eval runs must be sandboxed.
    """
    return _init_sandbox_dir(Path(tempfile.mkdtemp(prefix=prefix)).resolve())


def _init_sandbox_dir(root: Path) -> Path:
    """Initialize a minimal isolated project root for eval subprocesses."""
    # A minimal git repo gives skill discovery a realistic project root
    # (matching find_project_root markers) and a contained place for any
    # git-oriented prompt to act without touching real repositories.
    subprocess.run(
        ["git", "init", "-q"],
        cwd=root,
        check=False,
        capture_output=True,
    )
    # Both layouts are project markers. Individual adapters create their
    # actual skill directory only when a candidate is staged.
    (root / ".github").mkdir(exist_ok=True)
    (root / ".agents").mkdir(exist_ok=True)
    return root


@contextmanager
def resolve_eval_root(explicit: str | Path | None) -> Iterator[Path]:
    """Yield a disposable working directory, optionally seeded from a project.

    Copy project context without its Git metadata so agent mutations and staged
    skills do not leak into later invocations. This is not a security sandbox.
    """
    if explicit:
        with tempfile.TemporaryDirectory(prefix="skill-eval-copy-") as tmp:
            root = Path(tmp).resolve() / "project"
            shutil.copytree(
                Path(explicit).resolve(), root,
                ignore=shutil.ignore_patterns(".git"),
            )
            # Seed skills and legacy commands are not task context. Leaving
            # them in place would make a baseline discover another skill and
            # could change OpenCode's path-derived ID precedence.
            for relative in SEED_SKILL_ROOTS:
                shutil.rmtree(root / relative, ignore_errors=True)
            yield _init_sandbox_dir(root)
    else:
        with sandbox_project_root() as root:
            yield root


def ensure_harness_discovery_isolation(harness: str, project_root: Path) -> None:
    """Reject OpenCode projects that inherit ancestor project skill sources."""
    if harness != "opencode":
        return
    # OpenCode scans all ancestors, even beyond a Git root. A temporary copy
    # nested under another project can therefore inherit or override skills.
    for parent in project_root.resolve().parents:
        for relative in OPENCODE_ANCESTOR_SKILL_ROOTS:
            source = parent / relative
            if source.exists() or source.is_symlink():
                raise RuntimeError(f"OpenCode ancestor skill source would contaminate the eval: {source}")


@contextmanager
def temporary_skill_dir(skill_name: str, description: str, body: str | None = None) -> Iterator[Path]:
    """Create a temporary minimal skill directory for trigger evals."""
    validate_skill_name(skill_name)
    with tempfile.TemporaryDirectory(prefix="skill-trigger-") as tmp:
        skill_dir = Path(tmp) / skill_name
        skill_dir.mkdir(parents=True, exist_ok=True)
        body = body or f"# {skill_name}\n\nThis skill handles: {description}\n"
        skill_dir.joinpath("SKILL.md").write_text(
            f"---\nname: {skill_name}\ndescription: |\n"
            + "\n".join(f"  {line}" for line in description.splitlines())
            + f"\n---\n\n{body}"
        )
        yield skill_dir


def validate_skill_name(name: str) -> None:
    """Require a single safe path component without restricting display names."""
    if (not isinstance(name, str) or not name.strip() or name in {".", ".."}
            or "/" in name or "\\" in name or PureWindowsPath(name).drive
            or any(ord(char) < 32 or char in '<>:"|?*' for char in name)):
        raise ValueError(f"Invalid skill name: {name!r}")


def unique_skill_name(name: str, label: str = "skill") -> str:
    """Make a distinct portable name without exceeding the 64-character limit."""
    validate_skill_name(name)
    suffix = f"-{label}-{uuid.uuid4().hex[:8]}" if label else f"-{uuid.uuid4().hex[:8]}"
    prefix = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-") or "skill"
    prefix = prefix[:64 - len(suffix)].rstrip("-") or "skill"
    result = prefix + suffix
    validate_skill_name(result)
    return result


@contextmanager
def staged_skill(
    harness: str,
    skill_path: Path,
    project_root: Path,
    unique_name: str | None = None,
    description: str | None = None,
) -> Iterator[tuple[str, Path]]:
    """Stage one candidate in the selected harness's project skill root.

    Trigger evals pass ``unique_name``/``description`` and receive a minimal
    skill. Task evals omit both and receive the complete skill directory. The
    returned path is always inside the disposable project root, never the
    original installed skill.
    """
    info = HARNESS_INFO.get(harness)
    if info is None or not info.supports_native_skills:
        raise ValueError(f"Harness '{harness}' does not support directory-based skill staging")
    source_name, source_description, _ = parse_skill_md(skill_path)
    validate_skill_name(source_name)
    staged_name = unique_name or source_name
    validate_skill_name(staged_name)
    staged_description = description or source_description
    root = project_root.resolve(strict=True)
    skills_dir = root / info.skill_root
    resolved_skills_dir = skills_dir.resolve()
    if not resolved_skills_dir.is_relative_to(root):
        raise ValueError("Skill staging directory escapes the project root")
    skills_dir.mkdir(parents=True, exist_ok=True)
    if skills_dir.resolve() != resolved_skills_dir:
        raise ValueError("Skill staging directory changed during setup")
    while True:
        dest = resolved_skills_dir / staged_name
        try:
            dest.mkdir()
            break
        except FileExistsError:
            staged_name = unique_skill_name(source_name, label="")
    created = dest.stat()
    try:
        if unique_name or description:
            dest.joinpath("SKILL.md").write_text(
                f"---\nname: {staged_name}\ndescription: |\n"
                + "\n".join(f"  {line}" for line in staged_description.splitlines())
                + "\n---\n\n"
                + f"# {staged_name}\n\nThis temporary trigger-eval skill handles: {staged_description}\n"
            )
        else:
            shutil.copytree(skill_path, dest, dirs_exist_ok=True,
                            ignore=shutil.ignore_patterns("__pycache__", "*.pyc", ".DS_Store"))
            if staged_name != source_name:
                # OpenCode derives IDs from paths. Keep the frontmatter name
                # aligned when a collision forced a unique destination.
                skill_file = dest / "SKILL.md"
                lines = skill_file.read_text().splitlines(keepends=True)
                for index, line in enumerate(lines):
                    if line.startswith("name:"):
                        ending = "\n" if line.endswith("\n") else ""
                        lines[index] = f"name: {staged_name}{ending}"
                        break
                skill_file.write_text("".join(lines))
        yield staged_name, dest
    finally:
        try:
            current = dest.lstat()
            if (not dest.is_symlink() and dest.parent.resolve() == resolved_skills_dir
                    and (current.st_dev, current.st_ino) == (created.st_dev, created.st_ino)):
                shutil.rmtree(dest)
        except FileNotFoundError:
            pass


@contextmanager
def staged_copilot_skill(skill_path: Path, project_root: Path, unique_name: str | None = None, description: str | None = None) -> Iterator[tuple[str, Path]]:
    """Compatibility wrapper for Copilot's historical staging helper."""
    with staged_skill("copilot", skill_path, project_root, unique_name, description) as staged:
        yield staged


def _terminate_process_tree(process: subprocess.Popen[str]) -> None:
    if os.name == "nt":
        try:
            subprocess.run(
                ["taskkill", "/PID", str(process.pid), "/T", "/F"],
                check=True, capture_output=True, timeout=10,
            )
        finally:
            process.kill()
    else:
        try:
            os.killpg(process.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
    process.wait(timeout=10)


def run_command(args: list[str], cwd: Path, timeout: float, stdin: str | None = None, env: dict[str, str] | None = None) -> tuple[int, str, str, float]:
    start = time.time()
    with subprocess.Popen(
        args,
        stdin=subprocess.PIPE if stdin is not None else None,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        cwd=str(cwd),
        env=env,
        start_new_session=os.name != "nt",
    ) as process:
        try:
            try:
                stdout, stderr = process.communicate(input=stdin, timeout=timeout)
            except subprocess.TimeoutExpired:
                _terminate_process_tree(process)
                stdout, stderr = process.communicate(timeout=10)
                return 124, stdout, stderr + f"\nTimed out after {timeout}s", time.time() - start
            return process.returncode, stdout, stderr, time.time() - start
        except BaseException as error:
            try:
                _terminate_process_tree(process)
            except Exception as cleanup_error:
                raise error from cleanup_error
            raise


def copilot_command(prompt: str, model: str | None = None) -> list[str]:
    args = [
        "copilot",
        "-p", prompt,
        "--output-format", "json",
        "--silent",
        "--allow-all",
        "--no-custom-instructions",
        "--no-auto-update",
    ]
    if model:
        args.extend(["--model", model])
    return args


def pi_command(
    prompt: str,
    skill_path: Path | None = None,
    model: str | None = None,
    no_skills: bool = False,
    approve_project: bool = False,
) -> list[str]:
    args = ["pi", "--no-session", "--no-context-files", "--mode", "json"]
    if no_skills:
        args.append("--no-skills")
    if skill_path:
        args.extend(["--skill", str(skill_path)])
    if model:
        args.extend(["--model", model])
    # Non-interactive Pi modes cannot prompt for project trust. Eval callers
    # opt in only for their disposable working copy; optimizer calls must not
    # silently trust a real checkout.
    if approve_project:
        args.append("--approve")
    args.extend(["-p", prompt])
    return args


def codex_command(prompt: str, model: str | None = None, cwd: Path | None = None) -> list[str]:
    # Codex 0.176+ omits descriptions by default. Keep description-driven
    # trigger evals meaningful instead of inheriting a user's feature default.
    args = [
        "codex", "exec", "--json", "--config", "features.omit_skill_descriptions=false",
        "--skip-git-repo-check", "--sandbox", "workspace-write",
    ]
    if cwd:
        args.extend(["-C", str(cwd)])
    if model:
        args.extend(["--model", model])
    args.append(prompt)
    return args


def opencode_command(prompt: str, model: str | None = None) -> list[str]:
    args = ["opencode", "run", "--standalone", "--format", "json", "--auto"]
    if model:
        args.extend(["--model", model])
    args.append(prompt)
    return args


def _json_events(stdout: str) -> Iterator[dict]:
    # JSONL is LF-framed; splitlines() also splits valid JSON string contents
    # at U+0085, U+2028, and U+2029.
    for line in stdout.split("\n"):
        try:
            event = json.loads(line)
        except json.JSONDecodeError:
            continue
        if isinstance(event, dict):
            yield event


def validate_pi_trace(stdout: str) -> None:
    """Reject Pi JSON runs that exited zero but did not complete successfully."""
    last_assistant = None
    settled = False
    for line in stdout.split("\n"):
        if not line.strip():
            continue
        try:
            event = json.loads(line)
        except json.JSONDecodeError as error:
            raise RuntimeError("Pi emitted malformed JSONL") from error
        if not isinstance(event, dict):
            raise RuntimeError("Pi emitted a malformed event")
        if event.get("type") == "message_end":
            message = event.get("message")
            if isinstance(message, dict) and message.get("role") == "assistant":
                last_assistant = message
                if message.get("errorMessage") or message.get("stopReason") in {"error", "aborted", "length"}:
                    raise RuntimeError("Pi reported a failed, aborted, or truncated response")
        elif event.get("type") == "agent_settled":
            settled = event.get("aborted") is False
    if not settled or not last_assistant or last_assistant.get("stopReason") != "stop":
        raise RuntimeError("Pi did not emit a complete successful response")


def validate_opencode_trace(stdout: str) -> None:
    """Reject incomplete skill/read events rather than scoring them negative."""
    for event in _json_events(stdout):
        if event.get("type") != "tool_use":
            continue
        part = event.get("part")
        if not isinstance(part, dict) or part.get("tool") not in {"skill", "read"}:
            continue
        state = part.get("state")
        if not isinstance(state, dict) or state.get("status") != "completed":
            raise RuntimeError("OpenCode emitted an incomplete or failed skill/read event")
        metadata = state.get("metadata", {})
        if isinstance(metadata, dict) and metadata.get("exit") not in (None, 0):
            raise RuntimeError("OpenCode reported a failed skill/read event")


def _candidate_skill_file(skill_path: Path | None) -> Path | None:
    if skill_path is None:
        return None
    path = skill_path.resolve()
    return path if path.name == "SKILL.md" else path / "SKILL.md"


def _skill_project_root(candidate: Path) -> Path:
    for parent in candidate.parents:
        if parent.name in {".agents", ".github", ".opencode", ".claude"}:
            return parent.parent
    return candidate.parent


def _path_matches(value: object, candidate: Path | None, project_root: Path) -> bool:
    if candidate is None or not isinstance(value, str) or not value:
        return False
    path = Path(value)
    if not path.is_absolute():
        path = project_root / path
    try:
        return path.resolve() == candidate.resolve()
    except (OSError, ValueError, RuntimeError):
        return False


_PI_UNICODE_SPACES = re.compile(r"[\u00a0\u2000-\u200a\u202f\u205f\u3000]")


def _file_url_segments(path: str) -> str:
    """Apply WHATWG dot-segment rules before percent-decoding file URL paths."""
    if not path:
        return "/"
    segments = path.split("/")
    normalized = [segments[0]]
    for index, segment in enumerate(segments[1:], 1):
        dots = re.sub(r"%2e", ".", segment, flags=re.IGNORECASE)
        if dots in {".", ".."}:
            if dots == ".." and len(normalized) > 1:
                # The first literal drive component is the URL's root, even
                # on POSIX. Encoded drive letters/colons are not drive roots.
                drive_root = len(normalized) == 2 and re.fullmatch(r"[a-zA-Z]:", normalized[1])
                if not drive_root:
                    normalized.pop()
            if index == len(segments) - 1:
                normalized.append("")
        else:
            if len(normalized) == 1 and re.fullmatch(r"[a-zA-Z]\|", segment):
                segment = segment[0] + ":"
            normalized.append(segment)
    return "/".join(normalized)


def _pi_file_url(value: str, *, windows: bool) -> str:
    """Decode the supported local file-URL forms with Node URL normalization."""
    # WHATWG URL parsing removes leading/trailing C0 controls and spaces and
    # removes ASCII tab/newline characters anywhere in the URL.
    value = value.strip("".join(chr(char) for char in range(33)))
    value = re.sub(r"[\t\r\n]", "", value).replace("\\", "/")
    value = re.sub(r"^file://([a-zA-Z])[:|](?=/|$)", r"file:///\1:", value)
    parsed = urlsplit(value)
    remote = parsed.netloc.lower() not in {"", "localhost"}
    if remote and (not windows or not re.fullmatch(r"[a-zA-Z0-9._-]+", parsed.netloc)):
        raise ValueError("Unsupported file URL authority")
    if re.search(r"%(?![0-9a-fA-F]{2})|%2f", parsed.path, re.IGNORECASE):
        raise ValueError("Invalid file URL path")
    if windows and re.search(r"%5c", parsed.path, re.IGNORECASE):
        raise ValueError("Invalid Windows file URL path")
    # WHATWG normalizes a literal drive separator before percent decoding;
    # an encoded %7C must remain a literal filename character instead.
    url_path = _file_url_segments(parsed.path)
    decoded = unquote_to_bytes(url_path).decode("utf-8", errors="strict")
    if "\0" in decoded:
        raise ValueError("Invalid file URL path")
    if not windows:
        return decoded
    if remote:
        return f"\\\\{parsed.netloc}" + decoded.replace("/", "\\")
    if not re.match(r"^/[a-zA-Z]:", decoded):
        raise ValueError("Windows file URL requires an absolute drive")
    return decoded[1:].replace("/", "\\")


def _pi_path_variants(value: str) -> list[str]:
    decomposed = unicodedata.normalize("NFD", value)
    am_pm = re.sub(r" (AM|PM)\.", lambda match: "\u202f" + match.group(1) + ".", value, flags=re.IGNORECASE)
    return [value, am_pm, decomposed, value.replace("'", "\u2019"), decomposed.replace("'", "\u2019")]


def _pi_read_path(value: str, project_root: Path, *, legacy: bool) -> Path:
    """Model the ordered read lookups in Pi 1.10 and its newer literal-first resolver."""
    if legacy:
        value = _PI_UNICODE_SPACES.sub(" ", value)
        if value.startswith("@"):
            value = value[1:]
    is_url = value.startswith("file://")
    if is_url:
        value = _pi_file_url(value, windows=os.name == "nt")

    def place(spelling: str) -> Path:
        if not is_url and (spelling == "~" or spelling.startswith("~/")
                           or (os.name == "nt" and spelling.startswith("~\\"))):
            spelling = os.path.expanduser(spelling)
        target = Path(spelling)
        placed = target if target.is_absolute() else project_root / target
        # Node's path.resolve collapses dot components without following links.
        return Path(os.path.normpath(placed))

    path = place(value)
    # Legacy Pi varies the resolved spelling; newer Pi varies the given path,
    # leaving its cwd and home directory untouched.
    variants = _pi_path_variants(str(path) if legacy else value)
    if not legacy:
        variants += _pi_path_variants(_PI_UNICODE_SPACES.sub(" ", value))
    for variant in variants:
        target = Path(variant) if legacy else place(variant)
        if legacy:
            if target.exists():
                return target
        else:
            try:
                target.lstat()
            except FileNotFoundError:
                continue
            return target
    return path


def _pi_path_matches(value: object, candidate: Path | None, project_root: Path) -> bool:
    """Require unambiguous exact evidence across supported Pi path semantics."""
    if candidate is None or not isinstance(value, str) or not value or "\0" in value:
        return False
    try:
        legacy_path = _pi_read_path(value, project_root, legacy=True).resolve()
        literal_path = _pi_read_path(value, project_root, legacy=False).resolve()
        target = candidate.resolve()
        legacy = legacy_path == target
        literal_first = literal_path == target
        # A successful read rules out a version whose selected file is absent.
        if legacy != literal_first and not (literal_path if legacy else legacy_path).exists():
            return True
    except (OSError, RuntimeError) as error:
        raise RuntimeError("Cannot resolve Pi read path for trigger scoring") from error
    except (ValueError, UnicodeError):
        return False
    if legacy != literal_first:
        raise RuntimeError("Pi read path is ambiguous across Pi versions; cannot score this trace")
    return legacy


def _command_reads_candidate(command: object, candidate: Path | None, project_root: Path) -> bool:
    """Recognize only a simple, successful read of the exact candidate file."""
    if not isinstance(command, str):
        return False
    try:
        words = shlex.split(command)
    except ValueError:
        return False
    if (len(words) == 3 and words[0] in {"sh", "/bin/sh", "bash", "/bin/bash", "zsh", "/bin/zsh"}
            and words[1] in {"-c", "-lc"}):
        try:
            words = shlex.split(words[2])
        except ValueError:
            return False
    return (len(words) == 2 and words[0] in {"cat", "/bin/cat", "/usr/bin/cat"}
            and _path_matches(words[1], candidate, project_root))


def _codex_item(event: dict) -> dict:
    if event.get("type") not in {"item.completed", "item/completed"}:
        return {}
    if isinstance(event.get("params"), dict):
        item = event["params"].get("item", {})
    else:
        item = event.get("item", {})
    return item if isinstance(item, dict) else {}


def _candidate_tool_matches(
    tool_name: object,
    arguments: object,
    skill_name: str,
    candidate: Path | None,
    project_root: Path,
    tool: dict | None = None,
    pi_paths: bool = False,
) -> bool:
    """Match a completed tool call to this exact staged skill."""
    if tool_name not in {"skill", "read", "view"} or not isinstance(arguments, dict):
        return False
    tool = tool if isinstance(tool, dict) else {}
    if tool_name == "skill":
        skill_id = arguments.get("skill", arguments.get("name", arguments.get("id", tool.get("skill"))))
        if skill_id == skill_name:
            return True
        path = arguments.get("path", arguments.get("file_path", arguments.get("filePath")))
    else:
        path = arguments.get("path", arguments.get("file_path", arguments.get("filePath")))
    return (_pi_path_matches(path, candidate, project_root) if pi_paths
            else _path_matches(path, candidate, project_root))


def triggered_from_output(harness: str, stdout: str, skill_name: str, skill_path: Path | None = None) -> bool:
    """Detect candidate use from harness-specific trace evidence."""
    if harness == "copilot":
        candidate = _candidate_skill_file(skill_path)
        project_root = _skill_project_root(candidate) if candidate else Path.cwd()
        pending = {}
        for event in _json_events(stdout):
            typ = event.get("type")
            data = event.get("data", {})
            if not isinstance(data, dict):
                continue
            if typ == "assistant.message":
                requests = data.get("toolRequests", []) or []
                if not isinstance(requests, list):
                    continue
                for request in requests:
                    if not isinstance(request, dict):
                        continue
                    call_id = request.get("toolCallId") or request.get("id")
                    if isinstance(call_id, str):
                        pending[call_id] = (request.get("name"), request.get("arguments", {}))
            elif typ == "tool.execution_start":
                call_id = data.get("toolCallId")
                if isinstance(call_id, str):
                    pending[call_id] = (data.get("toolName"), data.get("arguments", {}))
            elif typ == "tool.execution_complete":
                call_id = data.get("toolCallId")
                if not isinstance(call_id, str):
                    continue
                pending_call = pending.pop(call_id, None)
                # A completion without its request/start is an incomplete
                # trace, not proof that the candidate was loaded.
                if pending_call is None or data.get("success") is not True:
                    continue
                pending_name, pending_arguments = pending_call
                if data.get("toolName") not in (None, pending_name):
                    continue
                tool_name = data.get("toolName") or pending_name
                arguments = pending_arguments or data.get("arguments", {})
                if _candidate_tool_matches(
                    tool_name, arguments, skill_name, candidate, project_root, data,
                ):
                    return True
        return False

    if harness == "pi":
        candidate = _candidate_skill_file(skill_path)
        project_root = _skill_project_root(candidate) if candidate else Path.cwd()
        pending = {}
        for event in _json_events(stdout):
            typ = event.get("type")
            if typ == "tool_execution_start":
                call_id = event.get("toolCallId")
                if isinstance(call_id, str):
                    pending[call_id] = (event.get("toolName"), event.get("args", {}))
                continue
            if typ == "tool_execution_end":
                call_id = event.get("toolCallId")
                if not isinstance(call_id, str):
                    continue
                pending_call = pending.pop(call_id, None)
                if pending_call is None or event.get("isError") is not False:
                    continue
                pending_name, pending_arguments = pending_call
                if event.get("toolName") not in (None, pending_name):
                    continue
                tool_name = event.get("toolName") or pending_name
                arguments = pending_arguments or event.get("args", {})
                if _candidate_tool_matches(
                    tool_name, arguments, skill_name, candidate, project_root, event, pi_paths=True,
                ):
                    return True
        return False

    if harness == "codex":
        candidate = _candidate_skill_file(skill_path)
        project_root = _skill_project_root(candidate) if candidate else Path.cwd()
        for event in _json_events(stdout):
            typ = event.get("type")
            data = event.get("data", {})
            if isinstance(data, dict) and typ in {"tool.execution_start", "tool.execution_complete"}:
                tool_name = data.get("toolName")
                arguments = data.get("arguments", {})
                if not isinstance(arguments, dict):
                    continue
                if tool_name == "skill" and typ == "tool.execution_complete" and data.get("success") is True:
                    if arguments.get("skill") == skill_name or arguments.get("name") == skill_name:
                        return True
                if tool_name in {"read", "view"} and typ == "tool.execution_complete" and data.get("success") is True:
                    path = arguments.get("file_path", arguments.get("path"))
                    if _path_matches(path, candidate, project_root):
                        return True
            item = _codex_item(event)
            if not item:
                continue
            item_type = item.get("type")
            if item_type in {"command_execution", "commandExecution"}:
                exit_code = item.get("exitCode", item.get("exit_code"))
                status = item.get("status")
                cwd = item.get("cwd")
                if "cwd" not in item:
                    command_root = project_root
                elif isinstance(cwd, str) and cwd:
                    path = Path(cwd)
                    command_root = path if path.is_absolute() else project_root / path
                else:
                    continue
                if (exit_code == 0 and status in {None, "completed"}
                        and _command_reads_candidate(item.get("command"), candidate, command_root)):
                    return True
            elif item_type in {"tool_call", "toolCall"} and item.get("status") == "completed":
                if item.get("name") == "skill":
                    arguments = item.get("input", item.get("arguments", {}))
                    if isinstance(arguments, dict) and (
                        arguments.get("skill") == skill_name or arguments.get("name") == skill_name
                    ):
                        return True
        return False

    if harness == "opencode":
        candidate = _candidate_skill_file(skill_path)
        project_root = _skill_project_root(candidate) if candidate else Path.cwd()
        for event in _json_events(stdout):
            if event.get("type") != "tool_use":
                continue
            part = event.get("part", {})
            if not isinstance(part, dict):
                continue
            tool_name = part.get("tool")
            if tool_name not in {"skill", "read"}:
                continue
            state = part.get("state", {})
            if not isinstance(state, dict):
                continue
            status = state.get("status")
            metadata = state.get("metadata", {})
            exit_code = metadata.get("exit") if isinstance(metadata, dict) else None
            if status != "completed" or (exit_code is not None and exit_code != 0):
                continue
            arguments = state.get("input", {})
            if not isinstance(arguments, dict):
                continue
            if tool_name == "skill":
                # OpenCode skill IDs are path-derived, not necessarily the
                # frontmatter display name.
                if arguments.get("id") == skill_name or arguments.get("skill") == skill_name:
                    return True
            else:
                path = arguments.get("filePath", arguments.get("file_path", arguments.get("path")))
                if _path_matches(path, candidate, project_root):
                    return True
        return False

    return False


def extract_final_text(harness: str, stdout: str) -> str:
    """Best-effort final assistant text extraction for task eval transcripts."""
    if harness == "copilot":
        final = []
        for event in _json_events(stdout):
            if event.get("type") == "assistant.message":
                data = event.get("data", {})
                if data.get("phase") == "final_answer" or data.get("content"):
                    content = data.get("content", "")
                    if content:
                        final.append(content)
        return "\n".join(final).strip() or stdout.strip()

    if harness == "pi":
        final = []
        for event in _json_events(stdout):
            if event.get("type") in {"message_end", "turn_end"}:
                message = event.get("message", {})
                if message.get("role") == "assistant":
                    chunks = []
                    for item in message.get("content", []) or []:
                        if item.get("type") == "text":
                            chunks.append(item.get("text", ""))
                    if chunks:
                        final = ["".join(chunks)]
            elif event.get("type") == "agent_end":
                for message in reversed(event.get("messages", []) or []):
                    if message.get("role") != "assistant":
                        continue
                    chunks = [item.get("text", "") for item in message.get("content", []) or []
                              if item.get("type") == "text"]
                    if chunks:
                        final = ["".join(chunks)]
                    break
        return "\n".join(final).strip() or stdout.strip()

    if harness == "codex":
        final = []
        for event in _json_events(stdout):
            item = _codex_item(event)
            if not item or item.get("type") not in {"agent_message", "agentMessage", "message"}:
                continue
            text = item.get("text")
            if isinstance(text, str) and text:
                final.append(text)
        return "\n".join(final).strip() or stdout.strip()

    if harness == "opencode":
        final = []
        for event in _json_events(stdout):
            if event.get("type") != "text":
                continue
            part = event.get("part", {})
            if isinstance(part, dict) and isinstance(part.get("text"), str) and part["text"]:
                final.append(part["text"])
        return "\n".join(final).strip() or stdout.strip()

    # Keep the raw transcript available as a fallback for unknown formats.
    return stdout.strip()


def build_task_prompt(prompt: str, outputs_dir: Path, input_files: list[str] | None = None, skill_path: Path | None = None, harness: str | None = None) -> str:
    input_files = input_files or []
    lines = [
        "Execute this evaluation task as an independent run.",
    ]
    if skill_path:
        # Callers stage the candidate first and pass a project-relative path.
        # Preserve absolute paths for direct callers, but never resolve a
        # relative staged path against the helper's own checkout.
        skill_reference = skill_path.resolve() if skill_path.is_absolute() else skill_path
        lines.extend([
            f"Use the skill at: {skill_reference}",
            "Read its SKILL.md first if your harness does not load skills natively, then follow it.",
        ])
    else:
        lines.append("Do not intentionally use a task-specific skill; solve the task from the prompt and files alone.")
    if input_files:
        lines.append("Input files:")
        lines.extend(f"- {f}" for f in input_files)
    else:
        lines.append("Input files: none")
    lines.extend([
        f"Save all artifacts the user would care about under: {outputs_dir.resolve()}",
        "Also write a concise final answer. If you create no files, write your final answer to outputs/final_answer.md.",
        "",
        "Task prompt:",
        prompt,
    ])
    return "\n".join(lines)
