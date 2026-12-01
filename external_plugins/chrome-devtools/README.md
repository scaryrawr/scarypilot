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

## Installation

By default `chrome-devtools-mcp` launches and drives its own bundled Chromium,
so no browser setup is needed. To attach to an existing Chrome profile instead,
add a `--browser-url` argument pointing at a Chrome instance started with
`--remote-debugging-port` in `.mcp.json`.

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
