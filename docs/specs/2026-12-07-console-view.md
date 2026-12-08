# gateway-suite-LAB: "Console" view spec

**Status:** implementation and verification in progress (owner, 2026-12-07)   **Owner:** curtismu7

## Goal
Add a second UI to gateway-suite-LAB that shows an agent request end to end with the identity chain visible. Today's UI stays. Presenters pick the one they want.

Reference captures (layout and behaviour only; copy no names, hosts or branding from them): `~/Development/agent-control-demo-capture/` (`DEMO-NOTES.md`, `screenshots/`, `agent-control-demo.mp4`). They are local files and are never committed.

## Design
- **HTML reference (owner update, 2026-12-07):** `/Users/cmuir/Development/AI-DEMO-Standalone-wt/console-standard/docs/console-view-mock/index.html` matches the layout, colours and interactions below. It remains a local reference, not a source of code or branding. Presets stage the prompt for Send/Step; Send reveals the completed turn, Step reveals completed rows one at a time.
- **Switcher** "Classic | Console" on the End to End tab. **Owner change, 2026-12-07: Console is the default; Classic is unchanged and reached through the switch.** The choice is kept in the explicit hash (`#/end-to-end?view=classic` or `?view=console`) and localStorage. The explicit hash takes precedence; a remembered choice survives tab switches.
- **Console layout (owner change, 2026-12-08):** Agent chat on the left and shared Decision on the right, stacking in that order at 375px. Preset prompts, Agent activity, Token chain and Request flow are collapsed supporting panels below. The earlier four-column/default-diagram hierarchy is replaced. Decision comes only from a reported run outcome: mock permitted actions report PERMIT; reported blocks report DENY with policy; unknown Real answers show no verdict. `web/src/agent-run/Decision.jsx` is byte-identical to the shared component at AI-DEMO-Standalone kit commit `6b84834e3e757b6cc8855fce6780be66d1a346d6`; this PR remains draft until that kit merges and the copy is re-pinned.
- **Diagram:** a new named file in `server/diagrams` (movable, Simulate, Reset, speed). Classic keeps `gateway-e2e.json`. Used edges light up; a block marks the gateway that refused and a banner names the policy.
- **Trace and tokens:** every row expands inline and has a pop-out (reuse `FloatingDialog`). Tokens show header, claims and the raw token (house rule: raw for education; Mock ones labelled MOCK). Client secrets are never returned or logged.
- **Step:** the turn runs once; the view reveals one trace entry at a time ("Next step", "Run to end"). Stepping never sends anything again.
- **Settings dialog (Console only):** optional requested scopes for each of the two exchanges. Client ids and secrets come from the env file, not the browser.
- **Look (owner addition, 2026-12-07):** Console alone follows the reference-video palette and style in `2026-12-07-console-first-standard.md` §2a: scoped `--console-*` tokens, a light gray page, flat white cards, thin gray borders, red primary actions, blue MCP/pop-out icons, green used edges and brown guard blocks, with Agent + Decision primary cards above collapsed supporting evidence. Dark uses the shared dark surface tokens. Classic and decision/Details UI are not restyled.
- **Story:** the lab's PingAir world and prompt categories. The three Console starters: "What are you allowed to do?", "What access does bob.reyes have?", "Open a ticket to revoke bob.reyes's access to fare-payments-api".

## Token chain (RFC 8693, PingFederate)
1. User signs in at PingFederate with pi.flow (no redirect login).
2. Main agent gets its own token (client_credentials).
3. Exchange 1: subject = user token, actor = main agent token. Result keeps `sub`, `act.sub` = main agent.
4. Worker agent gets its own token.
5. Exchange 2: subject = token from step 3, actor = worker token. Result has `act.sub` = worker, `act.act.sub` = main agent.

Port `exchange.js`, `pf.js`, `piflow.js`, `mockpf.js` and what they need from pingfederate-LAB. Its second actor is an "MCP service": here it is the worker agent. Each check is reported ok or not ok, never hidden. An empty scope setting sends no `scope` parameter.

## Acceptance criteria
1. Classic renders and behaves as before: existing tests pass without edits to their expectations.
2. Mock Console, "What access does bob.reyes have?": answer lists his fare-payments-api grant; trace shows both exchanges, the A2A handoff and the MCP call; Active Tokens shows the final token with the nested `act`.
3. "What are you allowed to do?" is answered by the main agent: one exchange, no worker, no MCP.
4. The ticket starter opens a MOCK ticket for bob.reyes and the MCP pop-out shows user, resource, action and justification.
5. An injection prompt and a jailbreak prompt are each blocked, and the banner names a different policy (`prompt_injection`, `jailbreak`). Nothing runs after the block.
6. Step reveals entries one at a time and makes no further request (test counts requests).
7. Real, with every upstream stubbed: sign-in, both client_credentials calls and both exchanges go to the configured PingFederate; tests fail if the Real branch is removed.

## Real mode
- Needs the PingFederate settings (issuer, sign-in client, the two actor and two exchange clients) and the existing `CENTRAL_AGENT_A2A_URL`. Name the new variables `GWS_PF_*`, list them in `.env.example`, values never committed.
- Sign-in and the exchanges are real. The chat is relayed as today with the existing bearer. **The PingFederate tokens are not sent to the central agent**, and the Console says so. The agent's internal hops are drawn as "not visible", never lit or invented.
- PingFederate missing: Console in Real says what to set and runs no exchange; Classic Real is unaffected.
- netguard allows the PingFederate host only in Real and only during a Real run.

## Unhappy paths (a test each)
- Not signed in: Console asks for sign-in and sends nothing.
- Expired user token, refused actor token, refused exchange: the trace shows the PingFederate error, the turn stops, no agent call.
- Opaque access token: say a JWT token manager is needed.
- PingFederate unreachable or slow: timeout, fail closed.
- Empty trace and tokens; very long answer, claim value and prompt.
- Mode or view switched mid-turn or mid-sign-in; disconnect, Reset and sign-out cancel the operation and clear the tokens.

## Out of scope
Real worker or MCP agents; changing what Classic or Personal Agent do; redirect login; the consumer-first view (rule 32), which is a separate job.

## Must not break
Mock = zero non-loopback outbound; loopback bind and Host check; bearer and client secrets write-only; the four story packs and the airline default.

## Verification
`npm test`, `npm run doctor`, conformance, image build and boot, browser run of criteria 2 to 6 in light and dark at 1600px and 375px. The owner runs the live Real check.
