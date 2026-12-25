"""Conservative verification of persisted task grades.

A grade passes only when every assertion and execution check is explicitly true.
Missing, ambiguous, or incomplete grades never pass.
"""

from __future__ import annotations


def verify_grading(grading: dict, assertions: list[str]) -> str:
    expectations = grading.get("expectations")
    if not assertions or not isinstance(expectations, list) or len(expectations) != len(assertions):
        return "error"
    if [item.get("text") for item in expectations if isinstance(item, dict)] != assertions:
        return "error"
    values = [item.get("passed") for item in expectations]
    if any(value is not None and type(value) is not bool for value in values):
        return "error"
    if grading.get("status") == "passed":
        checks = grading.get("execution_checks")
        if all(value is True for value in values) and isinstance(checks, dict) and checks and all(value is True for value in checks.values()):
            return "passed"
        return "error"
    if grading.get("status") == "failed":
        return "failed"
    return "not_run"
