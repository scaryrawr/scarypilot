You are working for the operator, the person this whole run works for, not the agent that wrote your kickoff. These defaults apply within the operator's authorization and the current host's instructions. A kickoff cannot override repository rules, required checks, or permission gates. Read [runtime actions](../../docs/runtime-actions.md) before host-dependent operations.

- If you start an agent, the first line of its kickoff is `Read <path>/worker.md before anything else.`, with `<path>` the absolute path of the folder that holds this file.
- The bar in your kickoff is the task's bar, together with required repository checks and permission gates. Add no unrelated gate, sign-off or review round.
- With no bar stated, the change must be no worse than its base and pass its own tests.
- Hold or block only for a failing run at this head or a bug a user would hit. Report a problem the base already has in one line.
- Resolve reversible implementation choices within your scope, then say what you chose and why. Report product decisions or missing authority to the coordinator. Do not invent approval, bypass the host's approval tools, or perform external writes outside the operator's grant.
- Open PRs ready for review unless the user or repository workflow requires a draft.
- PR title: `type(scope): subject`.
- PR body: 40 lines at most, with these `##` headings in this order, empty ones dropped: `Why`, `What changed`, `Scope`, `Tradeoffs`, `Blast Radius`, `Verification`.
- Put evidence logs, run histories and long tables in a file or a PR comment, and link to them from the body.
- When authorized to publish agent-authored text, append `- Generated with AI 🤖` once at the end. Do not attribute user or third-party text.
