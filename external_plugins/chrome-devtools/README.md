# Chrome DevTools Plugin

Browser automation, debugging, accessibility testing, and performance analysis using Chrome DevTools Protocol.

The plugin manifest registers `.mcp.json` and the bundled `agents/` directory
using Copilot's legacy component layout.

## What This Plugin Does

Enables Claude to control Chrome/Chromium browsers for:

- **Browser automation**: Navigate, click, fill forms, take screenshots
- **Debugging**: Inspect DOM, monitor console, analyze network requests
- **Accessibility testing**: WCAG compliance checks with specialized agent
- **Performance analysis**: Core Web Vitals, traces, and bottleneck identification with specialized agent

## Prerequisites

- Node.js LTS and npm, because the server runs through `npx chrome-devtools-mcp@latest`.
- Google Chrome, current stable release or newer. `chrome-devtools-mcp` officially supports Google Chrome and Chrome for Testing; other Chromium builds may work but are not guaranteed.
- Network access on first use so `npx` can fetch the MCP package.

Launching is automatic, installing is not: each session starts its own Chrome instance from the executable already installed on the host. The npm package ships no browser, so a host without Chrome starts the server fine but fails on the first browser tool call.

The server runs with `--isolated`, so every session gets a temporary user data directory that is cleared when the browser closes. Concurrent sessions therefore stay independent, and sign-in state, cookies, and local site data do not carry over between them.

For a persistent profile, replace `--isolated` with `--userDataDir` and an absolute directory. The `args` array is passed straight to the server, so the option must be spelled as a CLI flag (`--userDataDir=...`, or the `--user-data-dir` alias) rather than as a bare `userDataDir` key, and the two options cannot be combined:

```json
"args": [
  "chrome-devtools-mcp@latest",
  "--no-usage-statistics",
  "--no-performance-crux",
  "--userDataDir=/absolute/path/to/profile"
]
```

A persistent directory allows only one browser at a time, so concurrent sessions
need separate paths.

## Installation

1. Install the plugin:

   ```bash
   copilot plugin marketplace add scaryrawr/scarypilot
    copilot plugin install chrome-devtools@scarypilot
   ```

## Specialized Agents

### Accessibility Agent

Analyzes web applications for WCAG 2.1 AA compliance:

- Semantic HTML validation
- Keyboard navigation testing
- Screen reader compatibility
- Color contrast verification

Invoke with: `Use the web-accessibility agent to check this page`

### Performance Agent

Identifies performance bottlenecks and optimizes Core Web Vitals:

- Network request analysis
- Performance trace recording
- LCP, CLS, INP measurement
- Actionable optimization recommendations

Invoke with: `Use the web-performance agent to analyze this page`

## Usage Examples

**Accessibility testing:**

```text
"Open https://example.com and check for accessibility issues"
```

**Performance analysis:**

```text
"Run a performance trace on https://myapp.com"
```

**Browser automation:**

```text
"Fill out the contact form and submit it"
```

**Debug network issues:**

```text
"What network requests are failing on this page?"
```

## Resources

- [Chrome DevTools MCP Repository](https://github.com/ChromeDevTools/chrome-devtools-mcp/)
- [Chrome DevTools Protocol](https://chromedevtools.github.io/devtools-protocol/)

## Attribution and license

This repository's plugin configuration is MIT-licensed. It launches Google's
[Chrome DevTools MCP](https://github.com/ChromeDevTools/chrome-devtools-mcp/),
which is distributed separately under [Apache-2.0](https://github.com/ChromeDevTools/chrome-devtools-mcp/blob/main/LICENSE).
