# AI Gateway Suite LAB

Tier: Demo
Repo: https://github.com/curtismu7/gateway-suite-LAB

The default story is **PingAir Airlines** (short name PingAir), a fictional airline named by the shared brand file `server/src/brand/airlineBrand.js`: an access review over its passenger records, fare payments and flight manifests (people, resources and roles shared with the A2A lab, emails `@pingair.example`). Story packs: `airlines` (default), `finance`, `healthcare`, `retail`; `vertical` in `server/data/customer.config.json` picks one, an unknown value falls back to `airlines`.

An agent-access demo, relayed end to end: you ask the access-review assistant in the End to End chat, in your own words or with a prompt (access review, prompt injection, jailbreak, exfiltration, PII, tool misuse, malicious content, inter-agent abuse) and watch it travel **Main Agent → AI Gateway (A2A) → Worker Agent → AI Gateway (MCP) → MCP tool → LLM** on a movable ReactFlow diagram, with an SSE trace (handoff / guard / mcp-call / mcp-result / result / blocked, one W3C traceparent per hop) and the rendered answer. Attack prompts are stopped by AI Guard at the gateway; PII prompts come back with `[REDACTED]` fields. The second tab, **Personal Agent**, connects to a remote MCP server (Streamable HTTP, SSE fallback), lists its tools, renders parameter forms from `inputSchema` and calls them, with the OAuth-pending dialog flow in Real mode.

## What is simulated

- **Mock mode (default when Real is not configured).** Everything is in-process and offline: the central agent is a deterministic scenario responder, the AI Guard blocks are scripted, the mock MCP server is a real MCP server on `127.0.0.1` (random port) started inside the server process, and the "LLM" answer is template text. No tenant, no LLM API, and nothing leaves this machine: the Personal Agent URL box accepts only a loopback URL in Mock (any other host gets 409 `mock_mode` before a request is made), and a switch to Mock ends any Personal Agent connection made in Real. Mock-issued values are labelled **MOCK**.
- **Real mode (rule 19).** The server POSTs A2A `message/send` to the configured central agent (`CENTRAL_AGENT_A2A_URL`, optional `CENTRAL_AGENT_A2A_BEARER`, optional `WORKER_TRACE_URL` SSE relay, all from the shared `~/Development/.env`; owner sets them). The Personal Agent connects to the MCP URL you type, but only on loopback or the configured agent host (the netguard refuses any other host; Mock refuses everything but loopback before the netguard is reached). The bearer key is write-only: it is never returned by any API and never echoed.
- **Real not configured**: the Real button is disabled with a how-to tooltip, and `POST /api/mode {"source":"real"}` answers 409 with the same message.

## Run from a clone

```bash
npm ci
npm test          # server (node --test) + web (vitest)
npm run doctor    # preflight: node version, port, netguard, mock agent, an HTTP cycle
npm start         # http://localhost:5750
./scripts/run.sh  # same as npm start (checks the port first)
```

Endpoints: `GET /api/health` (demo-health/1), `GET /api/info`, `GET /api/catalog`, `POST /api/chat` (SSE), `POST /api/mcp/connect|tools/call|disconnect`, `GET /api/mcp/status`, `GET /api/mcp/defaults`, `POST /api/mode`, `POST /api/reset`.

## Ports, and what to do if the port is taken

Default port 5750, allowed range 5750-5759. If it is taken:

```bash
lsof -iTCP:5750 -sTCP:LISTEN -n -P
PORT=<other port> npm start
```

## Mock and Real modes (rule 19)

A visible Mock / Real toggle sits in the header of every page; pressed = current mode, switching needs no restart and reloads all data. Default source is Real if configured, else Mock.

## Health, doctor and reset

`GET /api/health` returns the shelf's `demo-health/1` contract. `npm run doctor` runs the same checks plus a full HTTP cycle (health, guard-blocked chat, Real refused with 409, mock MCP connect/list/call). `npm run reset` bumps the server epoch and clears sessions.

## Docker

```bash
HOST_PORT=5750 docker compose up --build -d
```

OrbStack only (never Docker Desktop). The container is read-only, cap-dropped, and publishes `127.0.0.1:` only. Health check hits `/api/health`. `STANDALONE_ENV` (default `~/Development/.env`) is mounted as an optional `env_file` for Real mode.

## Settings file

Real mode reads the ONE shared settings file `~/Development/.env` (`STANDALONE_ENV` overrides the path): `CENTRAL_AGENT_A2A_URL`, `CENTRAL_AGENT_A2A_BEARER` (write-only), `WORKER_TRACE_URL`. Nothing real lives in this repo; see `.env.example`.

### End to End: Classic and Console

**Console is the default End to End view** (owner change, 2026-12-07). The **Classic | Console** switcher remembers its choice in `localStorage`; explicit `#/end-to-end?view=classic` or `#/end-to-end?view=console` takes precedence. Classic is unchanged. Console leads with Agent and Decision, with Preset prompts, Agent activity, Token chain and Request flow in collapsed supporting panels below. It retains expandable/pop-out trace evidence, optional per-exchange requested scopes, and one-request-at-a-time Step replay. Only a run-reported outcome produces a verdict: Mock permits and refusals are explicit; a Real answer without a central-agent decision stays neutral. Sign-in is local Mock in Mock mode and PingFederate `pi.flow` in Real mode; Reset, sign-out and a mode switch clear Console's tokens.

For **Real Console**, set `GWS_PF_ISSUER`, `GWS_PF_SIGNIN_CLIENT_ID` / `GWS_PF_SIGNIN_CLIENT_SECRET`, and `GWS_PF_MAIN_ACTOR_CLIENT_*`, `GWS_PF_MAIN_EXCHANGE_CLIENT_*`, `GWS_PF_WORKER_ACTOR_CLIENT_*`, `GWS_PF_WORKER_EXCHANGE_CLIENT_*` (each pair is `..._ID` / `..._SECRET`) in the shared settings file. Optional `GWS_PF_REDIRECT_URI` defaults to `http://127.0.0.1/callback` and must match the sign-in client. PingFederate must issue **JWT access tokens**, support pi.flow, and have separate actor and exchange clients for main and worker. All values are server-only; no client secret is returned or logged. Console's PingFederate tokens are never sent to the central A2A agent, whose internal hops are reported as **not visible**. The issuer's host is netguard-allowed only during the Real sign-in or turn; Classic Real is unchanged, and missing Console settings do not disable it. The owner performs any live Real check; automated verification uses loopback stubs only.
