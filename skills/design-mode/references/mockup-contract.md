# Mockup and handoff contract

A take round compares directions for one screen. The saved artifact records the
approved result so implementation does not have to reconstruct decisions from
chat history.

## Take-round expectations

- Show 3-4 takes of only the current screen or tightly coupled phase.
- Keep the scenario, content constraints, and target viewport consistent across
  takes so the comparison is fair.
- Make the takes meaningfully different in layout, hierarchy, density,
  interaction model, or tone. Color-only variants are not distinct takes.
- Give every take a letter, short name, core idea, and tradeoff or best-fit
  context.
- Include screen-specific states such as empty, loading, error, or permission
  variants when they affect the direction.
- Keep working takes in a temporary or ignored work area. Do not leave abandoned
  takes in the final design folder.
- When preview or capture tools exist, inspect each take at the intended viewport
  for legibility, overflow, contrast, and state clarity. If they do not exist,
  say the visual preview is unverified.

## Saved mockup layout

Use the project's existing design format and location when one is established.
Otherwise default to:

```text
design/<flow-slug>/
├── index.html
├── design.md
└── assets/        # optional local assets only
```

### `index.html`

- A self-contained, navigable mockup of every approved screen and key state in
  the agreed flow order.
- Inline CSS and JavaScript; local assets only. Do not depend on network fonts,
  remote images, CDNs, or external services.
- Use representative synthetic content, not lorem ipsum or private data.
- Include the actions, validation feedback, empty/loading/error states, and back
  or next navigation needed to understand and review the flow. Mockup behavior
  can be simulated, but it must not be presented as production functionality.
- For long flows, make it obvious which screen is current and how to move between
  screens and states.
- Use accessible basics: semantic controls, visible focus, readable contrast,
  labels for inputs, and no color-only status signals.
- Keep final states free of placeholder TODOs, debug overlays, and abandoned
  experiments.

### `design.md`

Record the information an implementer needs:

```markdown
# <Flow name>

## Goal and users
## Constraints and assumptions
## Flow map
## Approved screens and states
For each screen: purpose, layout, content, actions, states, validation, and navigation.
## Design language
Tokens, typography, spacing, color, components, and reuse rules.
## Responsive and accessibility notes
## Implementation notes
## Artifact map
```

Mark unknowns as open questions instead of filling them with invented certainty.

## Before reporting completion

1. Confirm every agreed screen and state is present in the saved mockup.
2. Open or parse the files and check internal links, local assets, and runtime
   errors available to your tools.
3. Check that no network dependency, private data, secret, abandoned take, or
   placeholder TODO remains.
4. Report the exact saved paths, summarize the approved flow, and state any
   verification or preview that remains unrun.
5. Do not begin implementation until the user asks to build from the saved
   mockup, unless they explicitly override the design gate.
