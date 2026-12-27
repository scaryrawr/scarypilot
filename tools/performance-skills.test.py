"""Offline content/packaging checks; these do not evaluate model behavior."""

import contextlib
import hashlib
import io
import json
from pathlib import Path
import re
import sys
import tempfile
import unittest
import zipfile


ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "skills" / "skill-creator"))

from scripts.package_skill import package_skill
from scripts.quick_validate import validate_skill


NAMES = ("ci-performance", "agent-workflow-performance", "performance-audit")


class PerformanceSkillContentTests(unittest.TestCase):
    def test_frontmatter_and_portable_reference(self):
        for name in NAMES:
            with self.subTest(skill=name):
                folder = ROOT / "skills" / name
                valid, message = validate_skill(folder)
                self.assertTrue(valid, message)
                text = (folder / "SKILL.md").read_text()
                self.assertIn(f"name: {name}\n", text)
                self.assertIn("references/measurement.md", text)
                self.assertTrue((folder / "references/measurement.md").is_file())
                self.assertNotIn("/Users/", text)
                self.assertNotIn("/tmp/", text)

    def test_task_cases_are_runnable_and_have_assertions(self):
        for name in NAMES:
            with self.subTest(skill=name):
                data = json.loads((ROOT / "skills" / name / "evals/evals.json").read_text())
                self.assertEqual(data["skill_name"], name)
                self.assertEqual([case["id"] for case in data["evals"]], [1, 2, 3, 4])
                self.assertEqual(len({case["name"] for case in data["evals"]}), 4)
                for case in data["evals"]:
                    self.assertEqual(case["files"], [])
                    self.assertIn("Response-only exercise", case["prompt"])
                    self.assertTrue(case["expected_output"].strip())
                    self.assertEqual(len(case["expectations"]), 4)
                    self.assertTrue(all(item.strip() for item in case["expectations"]))

    def test_trigger_cases_have_positive_and_near_miss_coverage(self):
        for name in NAMES:
            with self.subTest(skill=name):
                cases = json.loads((ROOT / "skills" / name / "evals/trigger-evals.json").read_text())
                self.assertEqual(len(cases), 6)
                self.assertEqual(sum(case["should_trigger"] is True for case in cases), 3)
                self.assertEqual(sum(case["should_trigger"] is False for case in cases), 3)
                self.assertEqual(len({case["query"] for case in cases}), 6)

    def test_relative_documentation_links_exist(self):
        for name in NAMES:
            for document in (ROOT / "skills" / name).rglob("*.md"):
                for target in re.findall(r"\[[^\]]*\]\(([^)]+)\)", document.read_text()):
                    if "://" in target or target.startswith("#"):
                        continue
                    with self.subTest(document=str(document.relative_to(ROOT)), target=target):
                        self.assertTrue((document.parent / target.split("#")[0]).exists())

    def test_packaging_includes_runtime_and_excludes_evals(self):
        with tempfile.TemporaryDirectory(prefix="performance-skill-packaging-") as temporary:
            for name in NAMES:
                with self.subTest(skill=name), contextlib.redirect_stdout(io.StringIO()):
                    archive = package_skill(ROOT / "skills" / name, temporary)
                    self.assertIsNotNone(archive)
                    with zipfile.ZipFile(archive) as bundle:
                        self.assertIsNone(bundle.testzip())
                        self.assertEqual(
                            set(bundle.namelist()),
                            {f"{name}/SKILL.md", f"{name}/README.md", f"{name}/references/measurement.md"},
                        )
                        self.assertEqual(
                            bundle.read(f"{name}/SKILL.md"),
                            (ROOT / "skills" / name / "SKILL.md").read_bytes(),
                        )

    def test_inventory_and_evaluation_documentation(self):
        inventory = (ROOT / "skills/README.md").read_text()
        overview = (ROOT / "README.md").read_text()
        for name in NAMES:
            with self.subTest(skill=name):
                self.assertIn(f"{name}/README.md", inventory)
                self.assertIn(f"skills/{name}/README.md", overview)
                status = (ROOT / "skills" / name / "evals/README.md").read_text()
                self.assertIn("evaluation-results.json", status)

    def test_recorded_evaluation_matches_current_inputs(self):
        report = json.loads((ROOT / "skills/ci-performance/evals/evaluation-results.json").read_text())
        self.assertEqual(report["status"], "passed")
        self.assertEqual(report["current_suite"]["task_expectations_passed"], 48)
        self.assertEqual(report["current_suite"]["trigger_cases_passed"], 18)
        for name in NAMES:
            with self.subTest(skill=name):
                for relative, digest in report["evaluation_input_sha256"][name].items():
                    self.assertEqual(hashlib.sha256((ROOT / "skills" / name / relative).read_bytes()).hexdigest(), digest)
                recorded = next(skill for skill in report["skills"] if skill["name"] == name)
                tasks = json.loads((ROOT / "skills" / name / "evals/evals.json").read_text())["evals"]
                self.assertEqual([case["id"] for case in recorded["tasks"]], [case["id"] for case in tasks])
                for observed, expected in zip(recorded["tasks"], tasks, strict=True):
                    self.assertEqual(observed["status"], "passed")
                    self.assertEqual(observed["expectations_passed"], len(expected["expectations"]))
                    self.assertTrue(observed["evidence"].strip())
                triggers = json.loads((ROOT / "skills" / name / "evals/trigger-evals.json").read_text())
                self.assertEqual(recorded["revised_trigger_cases"]["expected_trigger"], [case["should_trigger"] for case in triggers])
                self.assertEqual(recorded["revised_trigger_cases"]["observed_trigger"], recorded["revised_trigger_cases"]["expected_trigger"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
