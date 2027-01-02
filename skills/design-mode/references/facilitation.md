# Facilitating design decisions

Keep each round small enough that the user is choosing one thing. Ask questions
that unlock the next decision, not questions whose answers can wait.

## Frame the flow

Start with what the user already gave you. Then ask only for missing information
that changes the flow map:

- Who is the primary user, and what are they trying to accomplish?
- Where does this flow start, and what must be true when it ends?
- Which screens or phases are mandatory, and which are optional?
- Is anything fixed already: platform, viewport, flows, content, brand, existing
  components, or technical constraints?

Group at most 2-4 related questions in one round. If the user says to decide,
state reasonable assumptions, propose the map, and continue.

### Flow map template

```markdown
| # | Screen or phase | Purpose | Status |
| - | --------------- | ------- | ------ |
| 1 | Workspace setup | Name and create the new workspace | pending |
| 2 | Invite teammates | Add initial collaborators | pending |
```

Statuses are `pending`, `in progress`, `approved`, or `needs revision`. Confirm
the order and scope before creating mockups. For a large request, select the
first flow slice and leave the rest outside this round.

## Prompt the next decision

Use short prompts that keep momentum:

- After a take round: "Which direction should I hone? Name one take, or specify
  elements you want combined."
- After a selection: "What should I keep, and what should change?"
- Before advancing: "Is this screen approved, or what should I refine?"

Do not ask the user to approve every micro-change. Hone on their feedback, show
the revision, and ask for approval when the screen is coherent.

## Edge cases

- **User asks for the whole app or every screen at once:** acknowledge the full
  scope, map it, then design only the first approved step. Explain that the other
  steps stay pending.
- **User delegates the choices:** choose low-risk defaults, label assumptions,
  and still show comparable takes and the approval gate unless the user explicitly
  asks to skip the collaborative process.
- **Feedback mixes several takes:** restate the desired direction, fold those
  elements into one chosen take, and confirm that reading before continuing.
- **Later screen invalidates an earlier approval:** explain the dependency, get
  agreement, update the affected approved screen, and recheck downstream steps.
- **No research or assets are available:** use clearly synthetic content and
  label it; do not stall the round for nonessential assets.
- **Visual preview is unavailable:** create self-contained HTML or SVG files,
  give the user paths or open instructions, and mark the preview unverified.
  Do not reduce the round to text-only descriptions when files are possible.
- **User asks to implement early:** treat it as an explicit override. Name the
  incomplete design steps, follow the request, and do not describe the design as
  finished or approved.
- **User supplies an approved design and asks to implement it:** skip design mode
  and proceed directly to implementation handoff.
