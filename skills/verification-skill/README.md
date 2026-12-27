# Verification skill

Create or maintain a project-local `verify-<app>` skill that launches the real app,
drives user-facing behavior, captures evidence, and cleans up safely.

## Installation and prerequisites

```sh
gh skill install scaryrawr/scarypilot verification-skill
npx skills add scaryrawr/scarypilot --skill verification-skill
```

Use your host's documented skill location when installing from a checkout. This
is a standalone skill, not a new native plugin or marketplace entry. It needs
repository read access and an existing project harness or available app-driving
tools. Execution, installations, production access, and publishing still use the
host's normal authorization flow. No fixed browser, container runtime, or model
is required; unavailable live verification remains `not_run`.

## Usage

```text
/verification-skill create
/verification-skill maintain
```

Slash syntax depends on the host. Natural-language requests such as “Use
verification-skill to create a verification skill for this app” work where skills
are loaded by name instead. A missing mode is inferred only from clear intent;
ambiguous requests do not overwrite existing verification assets.

`create` discovers concrete launch/doctor/drive/evidence/cleanup instructions,
seeds a feature map, and proves one real journey when authorized. Unexecuted
output is a draft. `maintain` checks every mapped feature against source and
live behavior; it changes only the verification skill and its owned helpers,
not product code. A green build alone cannot establish either workflow's proof.

Pstack retains `/create-verification-skill` and `/maintain-verification-skill` as
self-contained compatibility entry points. They read generated bundled copies
of these same workflows and do not require this standalone skill to be installed.

## Resources and development

- [Mode selection](SKILL.md)
- [Shared rules](references/common.md), [create](references/create.md), and
  [maintain](references/maintain.md)
- [Worked feature map](references/feature-map-example/README.md)
- [Evaluation cases and status](evals/README.md)
- [Attribution](NOTICE.md) and [MIT license](LICENSE)

From the repository, synchronize Pstack's publication with
`node external_plugins/pstack/tools/verification-resources.mjs sync`, or check it
with `node external_plugins/pstack/tools/verification-resources.mjs check`.
Pstack's regular build/check invokes the same synchronization. Generated runtime
resources live under `external_plugins/pstack/docs/verification/`; edit this
canonical folder, never those copies. Packaged `.skill` archives omit `evals/`;
evaluation links refer to the source checkout.
