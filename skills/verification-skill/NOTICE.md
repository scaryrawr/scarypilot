# Verification skill attribution

Adapted from Lauren Tan's `create-verification-skill` and
`maintain-verification-skill` in
[pstack](https://github.com/cursor/plugins/tree/main/pstack), through upstream
commit `aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb` (pstack 0.15.51).
The original MIT copyright and permission notice is retained in [LICENSE](LICENSE).

ScaryPilot combined the two operations behind `verification-skill create` and
`verification-skill maintain`, extracted shared capability/evidence guidance,
made delegation optional, separated publishing from successful verification,
and preserved the distinction between runtime and formal verification.
The Notes feature-map example is adapted upstream content, not an actual harness
provided by this skill.

`skills/verification-skill/` is the canonical authored source. Pstack's legacy entry points
bundle checked copies of these references and notices for self-contained
installation; those generated copies are not a second maintained implementation.
