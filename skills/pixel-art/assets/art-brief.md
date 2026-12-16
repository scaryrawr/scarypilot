# Art brief

Replace bracketed entries and remove inapplicable rows. Keep this brief beside
the game's existing design/configuration, not in an unrelated global folder.

| Constraint | Decision |
| --- | --- |
| Game | [genre, core action, objective, loss, restart] |
| Target | [engine, platforms, input, launch command] |
| Logical canvas | [width x height in art pixels] |
| Display policy | [integer nearest-neighbor + bars; behavior below native size] |
| Tiles / actors | [tile dimensions, actor bounds, consistent pixel density] |
| Palette | [path to JSON array of #RRGGBB strings; list actual colors] |
| Transparency | [binary alpha; any explicit exceptions] |
| Light / outlines | [direction, painted/computed, material ramps, outline style] |
| Layers | [ordered layers, parallax factors, gameplay contrast, HUD isolation] |
| Animation | [cell dimensions, pivot, frame count and duration per action] |
| Text | [licensed pixel font, native size, integer display scale] |
| Effects | [palette-step flashes/particles, shake magnitude/duration] |
| Shared style sentence | [repeat across generated assets; approved reference path] |
| Delivery | [source/export paths, run command, completion checks] |

Palette files contain colors, not just a color budget:

```json
["#171923", "#33394F", "#666B84", "#A9B2C7", "#F2E9D5", "#704957", "#AE6A62", "#E6A26A", "#F0CF8E", "#345654", "#568766", "#9ABE79", "#344B7A", "#5B83B4", "#91BFCB", "#AB7CAF"]
```

This original example is a starting palette, not a required style. Select colors
for the subject and lighting, then share that same list across every asset.
