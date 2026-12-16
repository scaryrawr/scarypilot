---
name: pixel-art
description: Create and polish playable pixel-art games, sprites, tilesets, and frame-by-frame animations. Use for retro game builds, pixel-perfect rendering, consistent palettes and lighting, or cleaning AI-generated art onto a real pixel grid. Covers the playable loop through visual inspection; not generic image generation, photo pixelation, or unrelated game logic.
---

# Pixel art

## Establish the constraints

1. Inspect the target project's engine, assets, controls, build commands, and
   existing visual conventions. Preserve a working stack rather than replacing
   it. Discover available image generation/editing, image inspection, browser,
   or editor capabilities and their advertised schemas before using them.
   Do not assume a particular provider, MCP tool name, or installed editor.
2. Extract genre, target platform, core action, win/loss conditions, controls,
   and intended scope from the request. Ask only for decisions that materially
   change the game. With an open brief, choose a small complete game over a
   broad unfinished one: one mechanic, one short level, one win and loss loop.
3. Write a compact numeric art brief in the project's existing design location
   or task artifacts before drawing. Use [the brief template](assets/art-brief.md).
   Record logical resolution, tile and sprite sizes, palette hex values,
   light direction, outlines, layer order, animation timings, font, and scaling
   policy. Preserve established constraints. For a new small game, start with
   320x180, 16x16 tiles, roughly 24-pixel-tall actors, and 16-32 colors unless
   the subject needs more room. Choose a finer grid, such as 640x360 with
   48-64-pixel actors, *before* producing detailed generated characters.
   These are starting points, not minimum sizes or guarantees of readable faces.
4. Choose a production path:
   - **Direct drawing:** use an available pixel editor or a reproducible script
     that places integer-coordinate shapes and clusters on the native canvas.
     Favor this for tiny sprites and exact silhouettes.
   - **Generated sources:** reuse one style sentence, numeric brief, and approved
     reference asset across requests. Treat results as drafts requiring grid,
     palette, transparency, and silhouette cleanup, not game-ready sprites.
   - **Existing assets:** verify license and density; preserve originals and
     normalize copies only when needed.

Do not install an engine, editor, model, font, or asset pack without following
the host's permission flow. Use available drawing tools when generation is
unavailable; do not silently substitute an unapproved provider.

## Build a playable slice

Read [game craft and rendering](references/game-craft.md) before integrating
assets or changing a game renderer.

1. Implement the central interaction with simple palette-colored blockout art.
   Connect input, movement, collision, one objective, consequences, win/loss,
   and restart. Reuse the project's physics and timing; otherwise use a fixed
   simulation step with bounded catch-up. Do not equate render frames with time.
2. Prove the loop through actual input before expanding content. Include a
   discoverable start/control cue, visible feedback, a reachable ending, and a
   restart that resets gameplay state. Implement touch/controller input only
   when requested or required by the target platform.
3. Establish one low-resolution render surface. Render all world art in its
   coordinate system, then enlarge once using nearest-neighbor and an integer
   scale. Use letterboxing by default; change viewport policy only deliberately.
   Snap final drawing positions, not simulation state. Keep HUD coordinates
   separate from camera motion and shake.
4. Replace blockout art with a cohesive set in small batches: player and a
   representative obstacle first, then terrain/backgrounds, effects, and HUD.
   Inspect the first set together at native size before producing the rest.
   Working mechanics with placeholder art are an intermediate state.

## Make each asset intentional

- **Grid:** match the brief's pixel density across sprites, tiles, effects,
  outlines, and text. Do not resize individual sprites to arbitrary dimensions.
  Keep animation cell size, origin/pivot, and ground contact consistent.
- **Color and form:** use the listed palette, readable silhouettes, and clean
  clusters. Build material ramps with value separation and deliberate hue
  changes; do not add near-duplicate colors or random single-pixel texture.
  Follow one light direction. Avoid pillow shading, parallel contour banding,
  accidental jaggies, and indiscriminate black outlines. Intentional highlights
  and small silhouette details can be single pixels.
- **Depth:** lower background contrast and detail; keep actors, hazards, and
  collision surfaces readable. Use ordered layers and restrained parallax.
  Foreground decoration must not hide information needed to play.
- **Motion:** draw poses instead of tweening sprite scale or arbitrary rotation.
  Use per-frame durations, anticipation, impact, and recovery. A 6-frame walk
  is a starting point, not a requirement for every action. Use palette steps,
  shrinking integer shapes, or timed disappearance instead of unquantized fades.
  Exact flips and quarter turns can preserve the grid; arbitrary angles need
  redrawn frames or a reviewed pixel-aware resampling path.
- **Text:** use a licensed pixel font with native metrics and integer scaling,
  or small bitmap glyphs drawn on the same grid. Render readable text in-engine,
  not baked into generated illustrations.

For computed lighting, quantize the lighting and final composite to the palette.
Prefer painted light unless reactive lights are part of the requested experience.
Do not implement an expensive lighting engine merely to decorate a small game.

## Clean generated sources

1. Preserve the source. Inspect at 1x and nearest-neighbor zoom; estimate the
   source's actual cell size **and offset** from repeated edges. Distinguish
   source block size from the intended sprite dimensions. There is no reliable
   universal grid detector; if the grid varies, repair or regenerate instead
   of pretending one sampling size solves it.
2. Sample one representative existing color per source cell, preferably the
   modal color, not an average. Map it to the shared palette and make alpha
   binary. The bundled helper performs this deterministic step for a confirmed,
   uniform square grid. It does not infer a grid, remove a background, or repair
   anatomy, tile seams, poses, or outlines.
3. Do not crush detailed art to a tiny target just to satisfy dimensions.
   Simplify/redraw or regenerate to the established density. Changing a game's
   grid requires a deliberate revision of the whole brief, not one asset.
4. Clean silhouettes and clusters at native resolution. Review animations for
   shape drift, jittering pivots, changing lighting, and inconsistent palettes.
   Check repeating tiles in a 3x3 arrangement for seams.

## Use the bundled helper

Resolve `<skill-dir>` from this loaded skill; keep the target project as cwd.
Read [helper commands](references/helper.md) for flags, prerequisites, and limits.
Check `uv --version` first. The standalone helper requires Python 3.10+ and
Pillow 12.3+; use a temporary dependency rather than modifying project dependencies:

```sh
uv run --no-project --with 'pillow>=12.3,<13' python "<skill-dir>/scripts/pixel_art.py" check hero.png --width 24 --height 24 --palette palette.json
uv run --no-project --with 'pillow>=12.3,<13' python "<skill-dir>/scripts/pixel_art.py" snap draft.png hero-clean.png --cell-size 8 --palette palette.json
uv run --no-project --with 'pillow>=12.3,<13' python "<skill-dir>/scripts/pixel_art.py" preview hero-clean.png hero-preview.png --scale 8
```

Replace example dimensions and cell size with measured/brief values. `snap`
does not resize to an arbitrary target. Output paths must be new. For project
Python work, preserve its environment and use `uv run python` or its project
tools. Ask before installing missing uv or downloading dependencies when required.

## Inspect, play, and finish

For plan-only work, include the applicable checks below as proposed verification,
clearly separated from checks actually performed.

1. Run the existing build and relevant checks. Validate exported assets against
   the brief: dimensions, palette **membership**, hard alpha, frame bounds,
   pivots, timing metadata, and tile seams. Counting colors alone cannot prove
   membership; a screenshot alone cannot prove a consistent source pixel grid.
2. Capture actual gameplay at native size and an integer zoom, including the
   busiest scene and a grayscale view. Inspect silhouettes, cluster quality,
   value hierarchy, text, layers, and effect overlap. Check the final composite,
   not just individual assets: tinting, lighting, and fades can add colors.
   Exclude letterbox bars or separately declared UI colors explicitly, not
   opportunistically after a failed palette check.
3. Exercise start, core action, collisions/hazards, objective completion,
   failure, and restart. Test resizing at an exact multiple and an awkward
   viewport; watch slow movement and camera pans for shimmer. Check frame-rate
   independence using the project's timing tools. For browser games include
   a high-DPI case; for other engines use their pixel-perfect viewport tooling.
4. Correct the most visible defects, capture again, and repeat until the game
   is playable and visually coherent. If image inspection or interaction is
   unavailable, state what remains unverified; numeric checks do not establish
   visual polish or playability. Do not claim unrun checks passed.
5. Deliver the runnable game, source assets/scripts, palette and brief, animation
   metadata where applicable, and concise launch/controls instructions. Report
   any real limitations. Do not publish, deploy, or spend on additional model
   runs merely to complete this workflow.

## Background

[Sources and attribution](references/sources.md) records the guide and further
reading behind these constraints. Consult it for deeper craft explanations,
not as a requirement to install third-party skills or a specific engine.
