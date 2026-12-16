import argparse
from collections import Counter
import json
from pathlib import Path
import re
import sys

from PIL import Image


def positive_int(value):
    number = int(value)
    if number < 1:
        raise argparse.ArgumentTypeError("must be a positive integer")
    return number


def nonnegative_int(value):
    number = int(value)
    if number < 0:
        raise argparse.ArgumentTypeError("must be a nonnegative integer")
    return number


def load_palette(filename):
    colors = json.loads(Path(filename).read_text(encoding="utf-8"))
    if (
        not isinstance(colors, list)
        or not 1 <= len(colors) <= 256
        or any(not isinstance(color, str) or not re.fullmatch(r"#[0-9a-fA-F]{6}", color)
               for color in colors)
    ):
        raise ValueError("palette must be an array of 1-256 #RRGGBB strings")
    palette = [tuple(bytes.fromhex(color[1:])) for color in colors]
    if len(set(palette)) != len(palette):
        raise ValueError("palette colors must be distinct")
    return palette


def load_png(filename):
    with Image.open(filename, formats=["PNG"]) as source:
        if getattr(source, "n_frames", 1) != 1:
            raise ValueError("animated PNG is unsupported; export individual frames or a sheet")
        return source.convert("RGBA")


def audit(image, width, height, palette):
    allowed = set(palette)
    visible_colors = set()
    semitransparent = 0
    off_palette = 0
    for r, g, b, alpha in image.get_flattened_data():
        if alpha not in (0, 255):
            semitransparent += 1
        if alpha:
            visible_colors.add((r, g, b))
            if (r, g, b) not in allowed:
                off_palette += 1

    violations = []
    if image.size != (width, height):
        violations.append(f"expected {width}x{height}, got {image.width}x{image.height}")
    if semitransparent:
        violations.append("alpha must be binary (0 or 255)")
    if off_palette:
        violations.append("visible pixels contain colors outside the supplied palette")
    return {
        "width": image.width,
        "height": image.height,
        "visible_colors": len(visible_colors),
        "semitransparent_pixels": semitransparent,
        "off_palette_pixels": off_palette,
        "violations": violations,
    }


def snap(image, cell_size, offset_x, offset_y, palette, alpha_threshold):
    if cell_size < 1 or offset_x < 0 or offset_y < 0:
        raise ValueError("cell size must be positive and offsets nonnegative")
    if not 1 <= alpha_threshold <= 255:
        raise ValueError("alpha threshold must be between 1 and 255")
    width = image.width - offset_x
    height = image.height - offset_y
    if width <= 0 or height <= 0 or width % cell_size or height % cell_size:
        raise ValueError("remaining source dimensions must be positive whole multiples of cell size")

    output = Image.new("RGBA", (width // cell_size, height // cell_size))
    mapped = {}
    for y in range(output.height):
        for x in range(output.width):
            left = offset_x + x * cell_size
            top = offset_y + y * cell_size
            cell = image.crop((left, top, left + cell_size, top + cell_size))
            counts = Counter(
                (r, g, b, 255) if alpha >= alpha_threshold else (0, 0, 0, 0)
                for r, g, b, alpha in cell.get_flattened_data()
            )
            color = counts.most_common(1)[0][0]
            if color[3]:
                rgb = color[:3]
                if rgb not in mapped:
                    mapped[rgb] = min(
                        palette,
                        key=lambda candidate: sum((a - b) ** 2 for a, b in zip(rgb, candidate)),
                    )
                color = (*mapped[rgb], 255)
            output.putpixel((x, y), color)
    return output


def save_new_png(image, filename):
    with Path(filename).open("xb") as target:
        image.save(target, format="PNG")


def main(argv=None):
    parser = argparse.ArgumentParser(description="Audit and normalize a confirmed pixel-art grid.")
    commands = parser.add_subparsers(dest="command", required=True)
    check = commands.add_parser("check", help="check dimensions, palette membership, and binary alpha")
    check.add_argument("source")
    check.add_argument("--width", type=positive_int, required=True)
    check.add_argument("--height", type=positive_int, required=True)
    check.add_argument("--palette", required=True)
    cleanup = commands.add_parser("snap", help="sample modal cell colors onto a supplied palette")
    cleanup.add_argument("source")
    cleanup.add_argument("output")
    cleanup.add_argument("--cell-size", type=positive_int, required=True)
    cleanup.add_argument("--offset-x", type=nonnegative_int, default=0)
    cleanup.add_argument("--offset-y", type=nonnegative_int, default=0)
    cleanup.add_argument("--palette", required=True)
    cleanup.add_argument("--alpha-threshold", type=int, default=128)
    preview = commands.add_parser("preview", help="export an integer nearest-neighbor enlargement")
    preview.add_argument("source")
    preview.add_argument("output")
    preview.add_argument("--scale", type=positive_int, required=True)
    args = parser.parse_args(argv)

    try:
        image = load_png(args.source)
        if args.command == "check":
            report = audit(image, args.width, args.height, load_palette(args.palette))
            print(json.dumps(report, indent=2))
            return 1 if report["violations"] else 0
        if args.command == "snap":
            output = snap(
                image, args.cell_size, args.offset_x, args.offset_y,
                load_palette(args.palette), args.alpha_threshold,
            )
        else:
            output = image.resize(
                (image.width * args.scale, image.height * args.scale),
                Image.Resampling.NEAREST,
            )
        save_new_png(output, args.output)
        print(json.dumps({
            "output": str(Path(args.output).resolve()),
            "width": output.width,
            "height": output.height,
        }))
        return 0
    except (OSError, ValueError, Image.DecompressionBombError) as error:
        print(f"pixel-art: {error}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
