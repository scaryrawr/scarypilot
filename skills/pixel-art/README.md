# Pixel art

Create a complete small pixel-art game, from a numeric art brief and playable
loop through cohesive sprites, tiles, animation, rendering, and visual polish.
Also supports focused asset creation and generated-source cleanup.

The canonical skill and its resources live here. Copilot, Codex, Pi, and OpenCode
load the same portable skill directory. No plugin manifest, engine, image
provider, native extension, hook, or MCP server is bundled.

## Prerequisites

Use a host supporting directory-based Agent Skills and the tools required by
your game project. Game creation needs file/command tools; visual inspection
and interaction need an image viewer and suitable game/browser/editor tools.
Image generation is optional and uses whichever approved capabilities the host
advertises. Without those capabilities the agent can draw programmatically.

The optional PNG helper needs uv, Python 3.10+, and Pillow >=12.3,<13 in a temporary
environment. It runs locally on Windows, macOS, and Linux; it does not require
OMLX or transmit images. uv may need network access for Python/dependencies.

## Installation

Install the skill with GitHub CLI:

```sh
gh skill install scaryrawr/scarypilot pixel-art
```

To try this working copy before publication, run from the repository root:

```sh
gh skill install . pixel-art --from-local
```

The default noninteractive target is Copilot. Use `--agent codex`,
`--agent opencode`, or `--agent pi` to select another host; project-scope
Copilot, Codex, and OpenCode installations share `.agents/skills`.
Pi and OpenCode also discover project `.agents/skills/pixel-art/SKILL.md` and
user `~/.agents/skills/pixel-art/SKILL.md`. Install the whole `pixel-art` folder
there, including `references/`, `assets/`, and `scripts/`, not just `SKILL.md`.
Avoid installing duplicate copies in the same host.
Pi can also load the checkout without persistent installation:

```sh
pi --skill /absolute/path/to/scarypilot/skills/pixel-art
```

OpenCode V2 can add `/absolute/path/to/scarypilot/skills` to the `skills` array
in an appropriate isolated/project configuration. That loads the other standalone
skills too; use a dedicated directory containing only this skill if preferred.
No separate npm package or SDK is needed.

## Usage

Ask the host to use `pixel-art`, then describe the game and constraints:

> Build a small playable pixel-art platformer in this project. Use a 320x180
> canvas, 16x16 tiles, a 16-color shared palette, one short level, hazards,
> a finish, and restart. Draw sprites directly and inspect the result at
> native size and 4x zoom.

> Clean these generated sprites onto their measured source grid. Preserve the
> originals, use our existing palette, and show a contact sheet at game size.

The workflow preserves an existing engine, establishes a numeric art brief,
proves the gameplay loop, creates/normalizes assets, and iterates through actual
visual and interaction checks. Generated art is only a starting point. Passing
numeric image checks cannot establish art quality or a playable game.

## Resources and validation

- [Skill workflow](SKILL.md)
- [Art brief template and example palette](assets/art-brief.md)
- [Rendering, camera, animation, and gameplay guidance](references/game-craft.md)
- [PNG helper commands and limits](references/helper.md)
- [Sources and attribution](references/sources.md)
- [Task cases](evals/evals.json) and [trigger cases](evals/trigger-evals.json)

Run the deterministic helper tests without model calls:

```sh
uv --version
uv run --no-project --with 'pillow>=12.3,<13' python -m unittest discover -s skills/pixel-art/tests
```

Model-backed skill evals require separate approval and external isolation under
the repository's eval policy. Listed cases are not evidence of executed or
graded behavior. This is a shared skill, not a guarantee of tool parity across
hosts: unavailable image inspection, generation, or interaction must be reported.
