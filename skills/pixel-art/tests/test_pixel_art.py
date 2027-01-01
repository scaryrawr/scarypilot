import importlib.util
import io
import json
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path

from PIL import Image

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "pixel_art.py"
SPEC = importlib.util.spec_from_file_location("pixel_art", SCRIPT)
helper = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(helper)


class PixelArtTests(unittest.TestCase):
    def test_audit_checks_membership_not_just_color_count_and_ignores_hidden_rgb(self):
        image = Image.new("RGBA", (3, 1))
        image.putdata([(17, 18, 19, 255), (0, 0, 0, 128), (2, 3, 4, 0)])
        report = helper.audit(image, 2, 1, [(0, 0, 0), (255, 255, 255)])
        self.assertEqual(report["visible_colors"], 2)
        self.assertEqual(report["off_palette_pixels"], 1)
        self.assertEqual(report["semitransparent_pixels"], 1)
        self.assertEqual(len(report["violations"]), 3)

    def test_snap_uses_mode_not_average_with_source_offset_and_binary_alpha(self):
        image = Image.new("RGBA", (5, 3), (0, 255, 0, 255))
        for point, color in {
            (1, 1): (240, 0, 0, 255), (2, 1): (240, 0, 0, 200),
            (1, 2): (240, 0, 0, 255), (2, 2): (0, 0, 255, 255),
            (3, 1): (10, 11, 12, 0), (4, 1): (90, 90, 90, 100),
            (3, 2): (50, 30, 20, 127), (4, 2): (0, 0, 255, 255),
        }.items():
            image.putpixel(point, color)
        palette = [(255, 0, 0), (128, 0, 128), (0, 0, 255)]
        result = helper.snap(image, 2, 1, 1, palette, 128)
        self.assertEqual(result.size, (2, 1))
        self.assertEqual(list(result.get_flattened_data()), [(255, 0, 0, 255), (0, 0, 0, 0)])
        self.assertEqual(image.getpixel((1, 1)), (240, 0, 0, 255))

    def test_snap_ties_use_raster_then_palette_order(self):
        image = Image.new("RGBA", (2, 2))
        image.putdata([(1, 0, 0, 128), (50, 0, 0, 255)] * 2)
        result = helper.snap(image, 2, 0, 0, [(2, 0, 0), (0, 0, 0)], 128)
        self.assertEqual(result.getpixel((0, 0)), (2, 0, 0, 255))

    def test_invalid_grid_and_threshold_are_rejected(self):
        image = Image.new("RGBA", (5, 4))
        for cell, x, y, threshold in [
            (2, 0, 0, 128), (2, 5, 0, 128), (2, -1, 0, 128),
            (0, 0, 0, 128), (1, 0, 0, 0), (1, 0, 0, 256),
        ]:
            with (
                self.subTest(cell=cell, x=x, y=y, threshold=threshold),
                self.assertRaises(ValueError),
            ):
                helper.snap(image, cell, x, y, [(0, 0, 0)], threshold)

    def test_palette_rejects_malformed_and_duplicate_colors(self):
        with tempfile.TemporaryDirectory() as directory:
            filename = Path(directory) / "palette.json"
            for value in [[], ["red"], [123], {"colors": []}, ["#aabbcc", "#AABBCC"]]:
                filename.write_text(json.dumps(value), encoding="utf-8")
                with self.subTest(value=value), self.assertRaises(ValueError):
                    helper.load_palette(filename)

    def test_cli_pipeline_and_exclusive_output(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            source, cleaned, preview = (root / name for name in ("source.png", "clean.png", "8x.png"))
            palette = root / "palette.json"
            Image.new("RGBA", (4, 4), (240, 0, 0, 200)).save(source)
            palette.write_text('["#ff0000"]', encoding="utf-8")
            original = source.read_bytes()
            with redirect_stdout(io.StringIO()), redirect_stderr(io.StringIO()):
                self.assertEqual(helper.main([
                    "snap", str(source), str(cleaned), "--cell-size", "2",
                    "--palette", str(palette),
                ]), 0)
                self.assertEqual(helper.main([
                    "check", str(cleaned), "--width", "2", "--height", "2",
                    "--palette", str(palette),
                ]), 0)
                self.assertEqual(helper.main([
                    "check", str(source), "--width", "2", "--height", "2",
                    "--palette", str(palette),
                ]), 1)
                self.assertEqual(helper.main([
                    "preview", str(cleaned), str(preview), "--scale", "8",
                ]), 0)
                before = cleaned.read_bytes()
                self.assertEqual(helper.main([
                    "preview", str(source), str(cleaned), "--scale", "2",
                ]), 2)
            self.assertEqual(source.read_bytes(), original)
            self.assertEqual(cleaned.read_bytes(), before)
            with Image.open(preview) as image:
                self.assertEqual(image.size, (16, 16))
                self.assertEqual(set(image.convert("RGBA").get_flattened_data()), {(255, 0, 0, 255)})

    def test_animated_png_is_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            filename = Path(directory) / "animation.png"
            first = Image.new("RGBA", (2, 2), "red")
            second = Image.new("RGBA", (2, 2), "blue")
            first.save(filename, save_all=True, append_images=[second], duration=100, loop=0)
            with self.assertRaisesRegex(ValueError, "animated PNG"):
                helper.load_png(filename)


if __name__ == "__main__":
    unittest.main()
