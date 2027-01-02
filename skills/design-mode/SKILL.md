---
name: design-mode
description: >-
  Interactive UX design mode for exploring an app or feature before implementation.
  Use when the user wants to design, redesign, or mock up a user flow or screen:
  map the flow order, present 3-4 distinct visual takes for one screen at a time,
  hone the chosen direction with the user, save an approved mockup and design spec,
  then implement. Not for direct implementation from an existing design, small
  visual fixes, or screenshot-only reviews.
---

# Design mode

Turn an uncertain UX request into an approved, saved mockup through small visual
decisions. Work on one screen or tightly coupled phase at a time. Do not design
the whole app or a multi-screen flow in one pass.

## Hold the design contract

- Keep production code unchanged during design mode unless the user explicitly
  asks to leave design mode and implement. Do not force this process when the
  user supplies an approved design and asks to build it.
- Confirm the flow map before making mockups. Then repeat for each agreed step:
  present 3-4 takes, let the user choose, hone only that choice, get approval,
  and move to the next step.
- Show real visual artifacts whenever the host can write or render them. Inspect
  what you will show when preview or capture tools are available. If rendering
  is unavailable, still produce self-contained HTML or SVG and state that the
  visual preview is unverified; never claim it was rendered or inspected.
- Keep the user's time bounded: ask only questions that change the next decision,
  show one screen's options per round, and stop at each approval gate.
- Use synthetic content and safe sample data. Keep private data, secrets,
  unrelated files, and external uploads out of mockups.
- Follow [Facilitating design decisions](references/facilitation.md) for question
  patterns and edge cases, and [Mockup and handoff contract](references/mockup-contract.md)
  for artifact requirements.

## 1. Map the flow before designing

1. Restate the UX goal, primary user, success outcome, platform or viewport, and
   fixed constraints in a few lines. Mark assumptions explicitly.
2. Ask the smallest useful set of questions that establishes the flow: who the
   user is, where the flow starts, what must happen before it ends, which steps
   are mandatory, and what is already fixed. Prefer 2-4 concise questions in one
   round over a questionnaire. If the user delegates decisions, choose reasonable
   defaults and label them.
3. Propose a short ordered flow map of screens or tightly coupled phases. For
   each, give a name, purpose, and `pending` status. Confirm the order and scope
   with the user before designing. If the request covers several flows, pick one
   slice and confirm it rather than expanding everything.

## 2. Present 3-4 takes for the current step only

For the current step in the confirmed map:

- Produce 3-4 meaningfully different visual takes of that single screen. Vary
  layout, hierarchy, density, interaction model, or tone; not just color. Use
  the same scenario, content constraints, and viewport so they are comparable.
- Label each take (A-D) with a short name, its core idea, and its tradeoff or
  best-fit context. Show all takes together so the user can compare them.
- Include only states that belong to this screen, such as empty, loading, error,
  or permission states, when they affect the design.
- Do not preview later screens, build a multi-screen prototype, or implement
  product code. Do not present a single take and ask the user to imagine others.
- Save working takes in a temporary or ignored work area. Present them through
  the host's preview or direct file links, and keep them accessible until the
  user decides.

## 3. Hone the chosen take, then advance

- When the user selects a take, iterate on that take only. Ask one focused
  question if the desired change is unclear; otherwise apply the feedback,
  update the visual, and summarize what changed. Keep refining until the user
  approves that screen or explicitly says to move on.
- If the user asks for a hybrid, fold the requested elements into one chosen
  direction. Only produce another 3-4-take round for the same screen if the
  chosen direction is rejected or the user asks for fresh directions.
- Never treat silence or lukewarm feedback as approval.
- Record the approved decision, open assumptions, and any reusable design
  language in a design record. Then show brief progress and start the next
  pending step with its own 3-4 takes. Carry forward the approved design system
  so later screens feel like the same product.
- If work on a later screen requires changing an earlier approved decision, name
  the impact and get agreement before revising it. Recheck any affected steps.

## 4. Save the approved mockup and spec

When every step in the agreed flow map is approved:

- Save the final mockup in the project's existing design or docs location, or one
  the user names. If none exists, use `design/<flow-slug>/`. Prefer the project's
  native design format when one is already established; otherwise save a
  self-contained `index.html` plus `design.md` as described in
  [Mockup and handoff contract](references/mockup-contract.md).
- Include all approved screens and key states, working navigation between them,
  representative content, and the decisions needed to build them. Remove
  abandoned takes and placeholder TODOs. Do not copy private data.
- Verify the saved files exist, open or parse them, and check links and assets.
  Then report the exact paths and summarize the approved flow. Do not claim a
  preview or interaction check that you did not perform.

## 5. Hand off to implementation

Start implementation only after the approved mockup is saved and the user asks to
build it. If the user explicitly asks to implement earlier, state which design
steps are incomplete and follow their instruction; do not call the design
approved.

During implementation:

1. Inspect the real project stack, routes, components, state, data boundaries,
   and existing design system. Map each approved screen and state to concrete
   components and behavior.
2. Implement incrementally in the approved flow order instead of rewriting the
   whole UI at once. Keep the saved mockup and code aligned; if a constraint
   requires a design change, update the mockup with the user rather than
   silently diverging.
3. Verify the real interface at the agreed viewports and key states, run the
   project's checks, and show visual evidence when tools allow. Report checks
   that remain unrun or visual states that remain unverified.
