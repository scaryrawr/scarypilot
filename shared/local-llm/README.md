# Local LLM shared discovery

This directory is the canonical source for provider discovery shared by the Pi
and OpenCode local-LLM packages. Their build scripts copy these modules into
each package so installed packages never import outside their own root.

Do not edit the generated copies under `pi-plugins/local-llm/extensions/shared/`
or `opencode-plugins/local-llm/src/shared/`; update this directory and run
`bun run build -- --filter=@scaryrawr/pi-local-llm --filter=@scarypilot/opencode-local-llm`.
Each package's `check` script verifies its copy is current.
