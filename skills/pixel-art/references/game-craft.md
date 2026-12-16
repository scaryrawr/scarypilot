# Game craft and rendering

## Preserve the grid through the renderer

Separate logical art pixels, display pixels, and simulation/world coordinates.
All artwork is authored at the logical density. A high-resolution source that
merely resembles chunky pixels is not equivalent to a small native sprite.

For a fixed logical canvas of `W x H` and available integer display area `A x B`,
use `s = floor(min(A/W, B/H))`. When `s >= 1`, the destination is exactly
`W*s x H*s`, centered on integer display coordinates with remaining space as
bars. Clear the full destination, disable filtering, and scale the final scene
once. Do not independently scale the player, backgrounds, effects, and HUD.
Do not force `s = 1` into a smaller viewport without deciding how it fits:
choose an explicit scroll/crop policy, a smaller logical viewport, or a supported
minimum window. Fractional downscaling cannot preserve every art pixel.

For browser rendering, account for device pixel ratio and the final backing
surface. CSS size alone does not establish an integer physical-pixel scale.
Round the backing dimensions deliberately, center on device pixels, and verify
the actual output at high DPI. Disable image smoothing after canvas resize
(resizing resets drawing state). CSS pixelated rendering is useful but does not
by itself repair a fractional transform or inconsistent source asset density.
Consult the project's current web-platform guidance before writing browser code.

An expanding logical viewport can avoid bars but changes how much of a level is
visible: check camera bounds, enemy activation, UI anchors, and game balance.
Sharp-bilinear and pixel-aware filters can be intentional alternatives, but
they are not strict nearest-neighbor integer scaling and can introduce colors.
Do not call them palette-exact without measuring the final output.

## Motion without changing pixel size

Keep physics and camera targets in continuous coordinates. Quantize at the final
draw boundary, including the camera offset: `round(world - camera)` rather than
independently rounding each term and introducing relative jitter. Use one
consistent convention across attached effects, sprites, and collision debug art.
Never quantize the underlying velocity or throw away fractional simulation
motion.

Start with a snapped camera. If slow panning is unacceptably coarse, explicitly
choose screen-pixel camera motion: render an overscanned low-resolution scene
at a snapped camera position and apply the residual as a **whole display-pixel**
translation during integer enlargement. Crop the overscan so no edge gaps show.
This intentionally allows motion finer than one art pixel while retaining square
art pixels. Verify scene edges, parallax, and sprite-to-background alignment.
Do not add fractional source sampling as an unexamined "smooth camera" fix.

Use elapsed-time simulation or the engine's fixed-step loop; bound catch-up to
avoid a stall spiral. Advance animation by elapsed time and per-frame durations,
not one frame per rendered frame. Test the same movement duration at different
render rates, including missed frames. Render interpolation must follow the
chosen final snapping convention.

## Shape, color, and light

Check silhouette before internal detail. Give important actors and hazards value
contrast against the actual background, not only a different hue. Inspect
grayscale plus color; neither substitutes for testing gameplay readability.
Keep materials in coherent ramps and reuse colors across assets.

Clean clusters describe planes and volume. Place highlights with purpose rather
than scattering bright noise. Vary outline color or thickness only deliberately;
unbroken black outlines and hue-shifted ramps are aesthetic choices, not universal
laws. Avoid contour banding and uneven stair-step rhythms where they obscure form.
Use restrained dithering only where it helps the style. Anchor a dither pattern
in world/material coordinates so it does not crawl during camera movement.

Painted light is the default for a small project. For reactive lighting, reuse an
existing engine system; author material/normal data only when needed. Quantize
light levels, provide palette entries for lit materials, and map the final
composite to the palette. A translucent colored disk over everything is an
overlay, not surface lighting; it also invents colors unless requantized.
Apply the same rule to fog, damage tints, fades, blending, and postprocessing.

## A complete small game

Build one coherent session: title/start cue, legible controls, central action,
challenge, objective, success/failure feedback, and restart. Pause/focus behavior,
audio, saving, menus, and accessibility requirements should match the project
and requested scope rather than becoming an unrelated feature checklist.
Use actual gameplay input to test collisions, edge cases, level reachability,
and state reset. A pretty idle screenshot is not a playable game.

Keep the gameplay layer highest in useful contrast and detail. Separate
background, gameplay, foreground, effects, and HUD by explicit draw order.
Parallax values should express distance without distracting from play.
Decorative foreground may overlap scenery but must not hide active hazards,
objectives, or collision surfaces. Keep HUD fixed through camera movement and
shake. Fit readable on-grid text instead of squeezing it with arbitrary scaling.

For sprite sheets, define frame bounds, pivot/origin, durations, tags/actions, and
padding expected by the target engine. Preserve contact points across frames.
Prefer redraws for squash/stretch and directional poses. Exact flips or 90-degree
turns can preserve square pixels, though mirroring may reverse painted lighting.
Check repeated terrain in both axes; a single tile preview misses edge seams.

## Evidence to collect

| Check | Evidence | What it cannot prove |
| --- | --- | --- |
| Dimensions / palette / alpha | Exported PNG audit against the brief | Good shapes, lighting, or correct animation |
| Source grid | Native view, enlarged nearest preview, measured edge spacing | A color-count test cannot detect mixels |
| Composite | Native scene capture and nearest zoom of a busy area | Static captures cannot prove timing or input |
| Value hierarchy | Grayscale scene with actors/hazards visible | Color accessibility in all circumstances |
| Tile / animation consistency | 3x3 repeat; contact sheet and actual playback | One good frame cannot prove the whole cycle |
| Renderer | Exact/awkward viewports, high DPI where applicable, slow camera pan | A CSS setting alone does not prove pixel alignment |
| Play loop | Start, action, failure, success, restart through real input | Build success does not prove game completion |

Inspect with available image/browser/editor tools and correct concrete defects.
Do not require a separate model reviewer or paid generation to finish. If one
of these capabilities is absent, mark that evidence unavailable rather than
fabricating a visual judgment from code or numeric reports.
