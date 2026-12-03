# Configuration reference

The extension reads `<agentDir>/pi-mxc.json` before each covered tool call or user bash execution. The default agent directory is `~/.pi/agent`. `getAgentDir()` respects `PI_CODING_AGENT_DIR`.

All fields in [the example](../pi-mxc.example.json) except `inheritHostPath` are required. Omitted `inheritHostPath` means `true`, including in existing configs. Unknown fields and malformed values are errors. A missing file uses defaults. A malformed file blocks every covered tool, even if it contains `"enabled": false`.

## Fields

| Field                       | Default                                                 | Meaning                                                                                                                   |
| --------------------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `enabled`                   | `true`                                                  | Whether covered tools run through MXC. `false` explicitly permits local tools, including PowerShell.                      |
| `backend`                   | `"auto"`                                                | `auto`, `seatbelt`, `bubblewrap`, or `processcontainer`. `auto` selects by host OS.                                       |
| `shellPath`                 | `/bin/bash` on Unix, `bash.exe` on Windows              | Bash executable inside MXC. The extension supplies `--noprofile --norc -c`.                                               |
| `timeoutMs`                 | `120000`                                                | Positive integer maximum runtime per sandbox execution, including file operations. Bash can shorten, but not lengthen it. |
| `filesystem.readonlyPaths`  | Standard Git files listed below                         | Literal directory or file paths granted read access. Backend baseline system access still applies.                        |
| `filesystem.readwritePaths` | `["."]`                                                 | Literal directory or file paths granted read and write access.                                                            |
| `filesystem.deniedPaths`    | SSH, AWS, GnuPG, and Azure config directories under `~` | Paths denied by MXC, including nested paths within a grant.                                                               |
| `network.egress`            | `"deny"`                                                | Default outbound traffic action, `allow` or `deny`.                                                                       |
| `network.ingress`           | `"deny"`                                                | Default inbound traffic action, `allow` or `deny`.                                                                        |
| `network.hostLoopback`      | `"deny"`                                                | MXC's host-loopback action, `allow` or `deny`.                                                                            |
| `inheritHostPath`           | `true`                                                  | Forward the host PATH and discover read-only tool grants. `false` disables both behaviors.                                |
| `environment`               | `{}`, or the host's valid `XDG_CONFIG_HOME`             | Explicit string-valued entries that override the runtime environment described below.                                     |

Paths beginning with `~/` expand against the host home directory. Relative paths in saved defaults resolve against each call's working directory. The extension resolves new session paths once, against the directory where you grant them. They remain absolute for the session.

Paths are not globs. The extension rejects parent segments such as `..` because lexical resolution can change the meaning of a policy path containing symlinks. Native MXC also normalizes and validates paths.

New default policies grant read-only access to these standard Git files:

- `~/.gitconfig`
- `~/.config/git/config`
- `~/.config/git/ignore`
- `~/.config/git/attributes`

A host `XDG_CONFIG_HOME` that is absolute and contains no `..` segments replaces `~/.config` for the last three paths. New defaults also capture that variable in `environment` so Git uses the granted location. The extension ignores empty or relative values and values containing `..` segments.

The grants cover only the named files, not the Git or XDG directories. The extension does not automatically grant access to config includes or other paths named by Git settings. Git config files can contain sensitive values even though these grants are read-only.

Existing saved policies retain their exact configured paths and environment; new defaults are not merged into them. `/sandbox add readonly <path>` adds a file for the session, and `/sandbox --persist add readonly <path>` explicitly saves a grant. Changing `environment.XDG_CONFIG_HOME` later requires matching filesystem grants for its Git files.

Each enabled command receives `HOME` set to the host home directory and a private writable temporary directory through `TMPDIR`, `TMP`, and `TEMP`. The extension removes that temporary directory after completion, cancellation, timeout, or launch failure. It does not grant access to other host temporary files. Explicit `environment` entries override these defaults, but custom paths still need filesystem grants. The pi process's `PATH` is also forwarded unless `inheritHostPath` is `false`. New defaults explicitly capture a valid host `XDG_CONFIG_HOME` as described above. Other host environment values are not forwarded.

Setting `HOME` does not grant access to the entire home directory. Only configured paths and MXC's backend baseline remain accessible. Git config includes, ignore and attribute files outside the standard locations, credential helpers, and signing tools can require additional grants. Git worktrees can require read-write access to their Git metadata outside the working directory. The extension does not discover or grant these paths automatically.

## Session and saved policy

Policy commands are session-only by default, including filesystem changes, network changes, the JSON editor, and `on` and `off`. Session changes do not create or write a config file. They remain in memory and are not stored in the conversation or restored when a conversation resumes.

Session overrides clear on `/sandbox reset`, reload, session switch, fork, or process restart. Running commands retain the policy captured when they started. Session grants do not propagate to another pi instance.

`--persist` before an action changes saved global defaults. For example, `/sandbox --persist add readonly /opt/tools` saves that grant. It saves only the requested change, not unrelated session changes. Existing session overrides continue to apply over the saved defaults until reset.

Unlike other commands, `/sandbox init` always creates a saved config file. It refuses to overwrite an existing one. Direct file edits are also persistent.

The extension combines the current saved defaults with session overrides before every covered tool call or user bash command. It records filesystem changes as additions and removals, so an unrelated session grant cannot hide a new saved denial. Other changed settings override their saved values for the session. A malformed saved config blocks all covered tools even if session overrides exist or sandboxing was disabled for the session.

`/sandbox status` identifies the saved config path, whether session overrides are active, and the effective policy. The status marker includes `(session)` while overrides are active. Reset clears only session overrides; it does not remove existing saved grants or automatic host-tool grants.

## Host tool access

With `inheritHostPath` enabled, tool discovery uses `environment.PATH` if configured, otherwise the pi process's PATH. It grants read-only access to existing absolute PATH directories, their canonical symlink targets, and directories containing linked executable files. For `bin` and `sbin` directories, existing sibling `lib`, `lib64`, `libexec`, and `share` directories are also readable. A prefix containing `Cellar` and either `Library/Homebrew` or `Homebrew/Library/Homebrew` receives a read-only grant for the entire prefix, including dependencies and Homebrew metadata.

Discovery does not execute host commands, source shell profiles, or assume a version manager's installation path. Empty, relative, missing, and inaccessible PATH entries do not create automatic grants. The PATH string itself is preserved. Discovery runs before each command so version-manager link changes take effect without a reload.

These automatic grants expand filesystem read access beyond the configured `readonlyPaths`. PATH directories and linked targets are trusted tool locations and can contain non-tool data. Explicit denied paths and the built-in credential denials still apply. Automatic grants never add write access. Tools that need package caches, downloads, credentials, or manager state require explicit configuration for those operations.

With `inheritHostPath: false`, no general PATH or filesystem grants are discovered. An explicit `environment.PATH` is still passed, but its filesystem grants must be configured manually. File tools still receive the read-only helper/Node/TypeBox runtime grants described below; find and grep also grant their selected executable read-only access. `/sandbox status` displays the effective PATH and automatic read-only paths separately from the persisted config.

## Built-in restrictions

Every enabled request also denies the agent directory's `auth.json` and `pi-mxc.json`. Covered tools cannot remove these built-in denials through the config. MCP, custom tools, other extensions, and Pi's own resource loading remain outside this protection.

The `read`, `write`, `edit`, `ls`, `find`, and `grep` replacements perform filesystem access in MXC-confined Node helpers. Each call retains a policy snapshot across its operations. Helper requests use stdin, not shell interpolation. The extension adds read-only grants for its helper, package metadata, TypeBox, and the running Node installation, even when general host tool discovery is disabled. Explicit denials still apply. Worker responses are limited to 128 MiB, including base64 overhead.

`find` and `grep` require installed `fd`/`fdfind` and `rg`. Discovery checks `<agentDir>/bin` and absolute directories on the effective PATH, without executing host probes. The chosen executable is granted read-only access. No binaries are downloaded automatically. Missing binaries or denied execution fail closed.

PowerShell calls are blocked while enabled; they are not silently run through bash or executed locally. An explicit `/sandbox off` restores Pi's local PowerShell implementation along with all other covered tools.

The extension disables UI access, clipboard access, input injection, and MXC telemetry. It does not expose learning mode, audit mode, raw Seatbelt profiles, or arbitrary containment options.

## Network limits

The default policy denies outbound traffic, inbound traffic, and host loopback for every bash command. It has no exceptions for `git`, `gh`, or `curl`. Local Git operations remain available within the filesystem policy, but remote Git and GitHub CLI requests require network access.

`/sandbox network allow` applies a blanket outbound grant to bash and all its subprocesses for the current session. `/sandbox --persist network allow` saves that grant globally. Neither form restricts destinations, executables, HTTP methods, or uploads. `/sandbox network deny` restores outbound denial for the session. These commands do not change ingress or host-loopback policy.

A separately installed web fetch tool runs outside this built-in tool sandbox. It can read user-provided links without opening bash networking, but its own implementation determines its network restrictions. The extension does not install a fetch tool or route blocked commands to one.

Checking whether a shell command starts with `git` or `gh` would not enforce a network boundary. Shell commands can contain other commands, Git can execute hooks and helpers, and `gh api` can send write requests. Narrower access requires a separately enforced destination policy or a dedicated tool with a validated operation interface. An HTTPS destination allowlist alone would still allow uploads to those destinations.

`hostLoopback: "allow"` requires `ingress: "allow"`. Seatbelt cannot enforce the opposite combination. Enabling ingress is a broad grant, and a listener can become reachable from the LAN if it binds a non-loopback address.

On Seatbelt, `hostLoopback: "deny"` also blocks outbound connections to the host's other bound addresses and the sandbox's own loopback listeners. It is not limited to the literal address `127.0.0.1`.

The extension has no hostname, CIDR, port, or proxy rules. Supported network policy and baseline filesystem access differ by backend. MXC rejects requests it cannot enforce, subject to each backend's documented limitations.

## Commands

| Command                                                                  | Result                                                                                                                                 |
| ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| `/sandbox` or `/sandbox status`                                          | Displays the saved config path, session-override state, effective policy, tool grants, and selected backend availability.              |
| `/sandbox help`                                                          | Lists commands.                                                                                                                        |
| `/sandbox path`                                                          | Displays the config path without parsing the file.                                                                                     |
| `/sandbox init`                                                          | Creates a default config. Refuses to overwrite an existing file.                                                                       |
| `/sandbox on`                                                            | Sets `enabled: true` for the session.                                                                                                  |
| `/sandbox off`                                                           | Sets `enabled: false` for the session. Subsequent covered tool calls run locally, including PowerShell.                                |
| `/sandbox edit`                                                          | Edits the effective session policy. Validates before applying changes. Cancellation leaves policy unchanged. Supported in TUI and RPC. |
| `/sandbox add readonly <path>`                                           | Adds a read-only path without duplicates.                                                                                              |
| `/sandbox add readwrite <path>`                                          | Adds a read-write path without duplicates.                                                                                             |
| `/sandbox add deny <path>`                                               | Adds a denied path without duplicates.                                                                                                 |
| `/sandbox remove <readonly \| readwrite \| deny> <path>`                 | Removes a path for the session, comparing expanded paths. A missing entry is a no-op.                                                  |
| `/sandbox network <allow \| deny>`                                       | Changes only `network.egress` for the session.                                                                                         |
| `/sandbox reset`                                                         | Discards all session overrides without modifying saved defaults.                                                                       |
| `/sandbox --persist <on \| off \| edit \| add \| remove \| network> ...` | Changes saved defaults only. Persistent path removal matches an exact saved entry.                                                     |

The optional `--persist` flag precedes the action, not the path. The extension reads the rest of the command as the path. It preserves spaces and does not interpret shell quoting. For example, `/sandbox add readonly /opt/my tools` adds `/opt/my tools` without quote characters.

Persistent config writes use a unique temporary file and an atomic rename. On Unix, newly written files have mode `0600`. The last complete write wins if separate pi processes edit concurrently. An editor holds a snapshot, so saving it can replace intervening changes from another session.

Manual changes to saved defaults need no reload, though active session overrides still apply. The footer reports the state at session start or the last config command, not a continuously monitored native process state. Unsupported print-mode UI calls do not affect enforcement.

## Repair errors

`/sandbox --persist edit` opens the raw saved file even if it is invalid. Invalid edits leave the existing file unchanged. The default session editor requires a valid saved policy. `/sandbox path` works without loading the config. Other mutation commands require a valid existing config and do not silently replace malformed policy.

Backend discovery does not validate every policy field. MXC validates the policy on launch. If launch fails, the extension returns a failed tool result without retrying locally.
