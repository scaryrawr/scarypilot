# Image helper

`scripts/pixel_art.py` processes single-frame PNGs locally. It makes no network
requests and never modifies a source or overwrites an existing output. Python
3.10+ and Pillow >=12.3,<13 are required. uv may download its temporary environment;
follow the host's network approval requirements. Check `uv --version` first.

Resolve the script from the installed skill directory and keep the target project
as cwd. Do not copy the helper into the game or modify its dependencies merely
to run this standalone tool:

```sh
uv run --no-project --with 'pillow>=12.3,<13' python "<skill-dir>/scripts/pixel_art.py" --help
```

If uv is missing, report that prerequisite and ask before installing it.
Do not replace an existing pipx tool or use a system-wide pip install.

## Palette

Supply a UTF-8 JSON array of 1-256 distinct `#RRGGBB` strings. Color comparison
uses RGB values; transparent pixels do not consume visible palette entries.
The helper does not perform ICC color management. Export art and its palette
in the same intended color space (normally sRGB) before auditing.

## Check

```sh
uv run --no-project --with 'pillow>=12.3,<13' python "<skill-dir>/scripts/pixel_art.py" check hero.png --width 24 --height 24 --palette palette.json
```

Prints JSON with dimensions, visible RGB color count, semitransparent pixel count,
off-palette pixel count, and violations. Exit code 0 means these checks pass;
1 means a constraint violation; 2 means invalid input or an I/O error.
Alpha must be 0 or 255. Hidden RGB under alpha 0 is ignored. Animated PNGs are
rejected to avoid silently checking only one frame. Export sheet frames or
individual frames instead.

## Snap a confirmed grid

```sh
uv run --no-project --with 'pillow>=12.3,<13' python "<skill-dir>/scripts/pixel_art.py" snap draft.png clean.png --cell-size 8 --offset-x 0 --offset-y 0 --palette palette.json --alpha-threshold 128
```

`--cell-size` is the measured square source block size, not the desired sprite
width. Offsets are nonnegative source pixels removed from the left/top only.
The remaining width and height must divide evenly by cell size; partial cells
are rejected, not silently cropped. Prepare an explicit crop separately for
right/bottom borders or a sprite-sheet region.

For every cell, alpha below the threshold becomes transparent and all remaining
alpha becomes 255. The most frequent resulting RGBA color wins (ties keep its
first raster-order occurrence). Transparent RGB is normalized to zero. A visible
winner is mapped to the nearest supplied RGB palette entry using squared RGB
distance; ties keep palette order. No averaging or dithering occurs.

Threshold is an integer from 1 to 255. Changing it changes silhouettes; inspect
the result. This operation does not remove a solid background, discover cell
size/offset, infer a variable grid, resize arbitrarily, or repair visual defects.

## Nearest-neighbor preview

```sh
uv run --no-project --with 'pillow>=12.3,<13' python "<skill-dir>/scripts/pixel_art.py" preview clean.png clean-8x.png --scale 8
```

Scale must be a positive integer. This writes an enlarged inspection image; keep
the native-sized PNG as the game asset. The preview preserves source colors and
alpha, including any defects. All output commands create a new PNG exclusively;
choose another filename if the destination already exists.
