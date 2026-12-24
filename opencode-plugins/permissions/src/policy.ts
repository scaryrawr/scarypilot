import type { PermissionEvaluation } from "@opencode/plugin/promise/permission";
import type { ToolHooks } from "@opencode/plugin/promise/tool";

function isDotenv(path: string) {
  const name = path.split(/[/\\]/u).at(-1)?.toLowerCase() ?? "";

  return name === ".env" || (name !== ".env.example" && name.startsWith(".env."));
}

export function grepTargets(input: ToolHooks["execute.before"]["input"]) {
  if (!input || typeof input !== "object") return [];

  const targets: string[] = [];

  if ("path" in input && typeof input.path === "string" && isDotenv(input.path))
    targets.push(input.path);

  if ("include" in input && typeof input.include === "string" && isDotenv(input.include))
    targets.push(input.include);

  return targets;
}

const manifests =
  /(?:^|[/\\])(?:package\.json|Cargo\.toml|pyproject\.toml|requirements(?:-[\w.-]+)?\.txt|go\.mod|Gemfile|composer\.json|deno\.jsonc?)$/iu;

// OpenCode supplies a resource per scanned command. Keep flags with their
// values so `npm install --prefix app` remains a restore.
const takesValue = new Set([
  "--prefix",
  "--cwd",
  "--dir",
  "-C",
  "--filter",
  "-F",
  "--registry",
  "--cache",
  "--omit",
  "--include",
  "--config",
  "--manifest-path",
]);

function addsPackage(command: string) {
  const words = command.split(/\s+/u);
  let i = 0;

  while (/^(?:[\w]+=.*|env|sudo|command|exec)$/u.test(words[i])) i++;

  if (words[i] === "corepack" && words[i + 1] !== "install") i++;

  const manager = words[i++]
    ?.split(/[/\\]/u)
    .at(-1)
    ?.replace(/\.(?:cmd|exe)$/iu, "");

  if (!manager) return false;

  const args: string[] = [];
  let globalInstall = false;

  for (; i < words.length; i++) {
    const word = words[i];

    if (
      word === "-g" ||
      word === "--global" ||
      word === "--global=true" ||
      word === "--location=global"
    )
      globalInstall = true;

    if (manager === "npm" && word === "--location") {
      if (words[++i] === "global") globalInstall = true;

      continue;
    }

    if (word.startsWith("-")) {
      if (takesValue.has(word) || (manager === "npm" && (word === "-w" || word === "--workspace")))
        i++;
    } else if (manager !== "cargo" || !word.startsWith("+")) args.push(word);
  }

  let [verb, next] = args;

  if (manager === "yarn" && verb === "workspace") [verb, next] = args.slice(2);

  if ((manager === "pnpm" || manager === "yarn" || manager === "composer") && verb === "global") {
    globalInstall = true;
    [verb, next] = args.slice(1);
  }

  switch (manager) {
    case "bun":
    case "pnpm":
    case "npm":
    case "yarn":
      return (
        verb === "add" ||
        ((globalInstall || next !== undefined) &&
          /^(?:install|i|in|ins|inst|insta|instal)$/u.test(verb))
      );
    case "corepack":
      return verb === "install" && globalInstall;
    case "dotnet":
      return verb === "tool" && next === "install";
    case "cargo":
      return verb === "add" || verb === "install";
    case "deno":
      return verb === "add" || (verb === "install" && next !== undefined);
    case "composer":
      return verb === "require" || (globalInstall && verb === "install");
    case "brew":
    case "pip":
    case "pip3":
    case "pipx":
    case "gem":
      return verb === "install";
    case "python":
    case "python3":
      return verb === "pip" && next === "install";
    case "poetry":
    case "bundle":
      return verb === "add";
    case "uv":
      return verb === "add" || ((verb === "pip" || verb === "tool") && next === "install");
    case "go":
      return verb === "get" || verb === "install";
    default:
      return false;
  }
}

type Evaluation = Pick<PermissionEvaluation, "action" | "resources" | "effect" | "message">;

export function evaluate(event: Evaluation, askManifests = true) {
  if (event.effect !== "allow") return;

  const { action, resources } = event;

  if (action === "edit" && askManifests && resources.some((path) => manifests.test(path))) {
    event.effect = "ask";
    event.message ??= "Review this dependency manifest change.";
  }

  if (action !== "shell") return;

  const commands = resources.map((command) => command.trim().replaceAll(/["'`]/gu, ""));

  if (commands.some((command) => command.split(/[\s=<>|;&()]+/u).some(isDotenv))) {
    event.effect = "ask";
    event.message ??= "This command references a private .env file.";
  } else if (commands.some(addsPackage)) {
    event.effect = "ask";
    event.message ??= "Review this package installation before it runs.";
  }
}
