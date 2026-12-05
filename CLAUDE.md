# gateway-suite-LAB — AI Gateway Suite LAB (Demo tier)

Standalone conversion of the Gateway Demo Suite: a relayed agent chat (Main Agent → AI Gateway (A2A) → Worker Agent → AI Gateway (MCP) → MCP tool → LLM) plus a Personal Agent tab for remote MCP servers. Follow `~/Development/STANDALONE-RULES.md`.

## Run / test

```bash
npm ci && npm test && npm run doctor && npm start   # http://localhost:5750
node ~/Development/demo-kit-base/scripts/conformance.mjs . --new --tier=Demo
```

## The rules that bite

- **Default story = PingAir Airlines (fictional airline; the name comes only from `server/src/brand/airlineBrand.js`, vendored unchanged from AI-DEMO-Standalone `shared/brand/`, its own test checks the pin)**: mock world in `server/src/mockAgent.js` (alice.chen, carol.nguyen, erin.walsh, ...; passenger-records-db, fare-payments-api, flight-manifest-exports; `@pingair.example`). Four story packs in `server/src/stories.js` (`airlines` default, finance, healthcare, retail); `DEFAULT_VERTICAL` and the `vertical` in `customer.config.json`. `server/test/airlineDefault.test.js` guards it. Regenerate `docs/talk-track.md` with `npm run talk-track`, never by hand.

- **Mock/Real toggle (rule 19)**: `POST /api/mode` exactly `{"source":"mock"|"real"}`; Real unconfigured → 409 + how-to (`CENTRAL_AGENT_A2A_URL` in `~/Development/.env`). Default Real if configured else Mock. Never mention Chinese content or real tenant identifiers.
- **Loopback only**: bind 127.0.0.1 unless `GWS_BIND`; Host check + same-origin writes; compose publishes `127.0.0.1:` only (pinned by a test).
- **Netguard**: Mock mode = zero non-loopback outbound (test asserts it; the netguard allowlist is built once at startup, so `POST /api/mcp/connect` itself answers 409 `mock_mode` to any non-loopback URL in Mock, so Mock connects only to an MCP server on this machine (loopback); a switch to Mock disconnects Personal Agent sessions, and a Real connect still in flight at the switch is disconnected and refused when it finishes). Real mode allows ONLY the configured central agent / trace hosts plus loopback.
- **Secrets**: the bearer key is write-only — never returned by any API, never logged. Mock values labelled MOCK.
- Node 26, tests with a glob (`node --test test/*.test.js`), no `crypto.generateKeyPairSync('ec')`.
- Ports 5750-5759; forbidden ports list in `server/src/safety.js`.
- Diagrams load by name from `server/diagrams` (diagram-studio/1); no hand-built nodes in the UI.
- Real-or-mock modal: `web/src/mode-modal/` is vendored byte for byte from `AI-DEMO-Standalone/shared/mode-modal` (pin `mode-modal.sha256`, checked by `web/src/test/mode-modal.pin.test.js`); never edit it, change `shared/mode-modal/` first. It replaced the simulation banner; the lines (Mock and Real) are `MODE_LINES` in `web/src/App.jsx`. `/api/info` and `/api/catalog` still send a `banner` text (server tests pin it); the web does not read it. Any Playwright or walk script must close the modal first (`mode-modal-ok`) or set sessionStorage `gws-mode-seen-mock` and `gws-mode-seen-real` to `"1"`.
