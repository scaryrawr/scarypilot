# Sources and attribution

The workflow is an original implementation informed by the pixel-art principles
in Mopan Team's [How to Make Real Pixel Art Games with AI](https://mopan.ai/blog/how-to-make-real-pixel-art-games-with-ai)
(December 11, 2026): consistent density, deliberate scaling, palette discipline,
light and clusters, depth, animation, generated-source cleanup, and measurable
constraints. This skill does not copy the article, its artwork, or the third-party
skills it mentions. No Mopan service or runtime is required.

Further reading:

- [Pedro Medeiros: Consistency](https://saint11.art/blog/consistency/) and
  [Scaling pixel art](https://saint11.art/blog/scaling/) — density and presentation.
- [Derek Yu: Pixel Art Tutorial](https://www.derekyu.com/makegames/pixelart.html) —
  silhouettes, shading, and cleanup.
- [Slynyrd: Color Palettes](https://www.slynyrd.com/blog/2018/1/10/pixelblog-1-color-palettes)
  and [Intro to Animation](https://www.slynyrd.com/blog/2018/8/19/pixelblog-8-intro-to-animation) —
  ramps and pose timing.
- [Lospec palettes](https://lospec.com/palette-list) — choose a suitable palette
  and check its individual usage terms before redistribution.
- [Godot: Multiple resolutions](https://docs.godotengine.org/en/stable/tutorials/rendering/multiple_resolutions.html)
  and [Fix Your Timestep!](https://gafferongames.com/post/fix_your_timestep/) —
  viewport and simulation decisions; adapt to the actual engine.
- [Spritefusion Pixel Snapper](https://github.com/Hugo-Dz/spritefusion-pixel-snapper)
  and [unfake.js](https://github.com/jenissimo/unfake.js) — optional starting
  points when automatic grid estimation is needed. Inspect their current
  documentation and licenses; neither is bundled or installed by this skill.

The helper is deliberately narrower than automatic restoration tools: a human
or agent confirms a uniform grid, then the script samples modal colors, maps
them to a supplied palette, and emits binary alpha. A passing audit establishes
those numeric properties only, not artistic quality.
