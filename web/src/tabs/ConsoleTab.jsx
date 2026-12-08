import React, { useEffect, useRef, useState } from "react";
import FlowDiagram from "../components/FlowDiagram.jsx";
import FloatingDialog from "../floating-dialog/FloatingDialog.jsx";
import Json from "../components/JsonPane.jsx";
import Decision from "../agent-run/Decision.jsx";
import { chatStream, consoleSignIn, consoleSignOut, getConsoleState, getDiagram } from "../lib/api.js";
import { humanToolResult, HOT_KEYS } from "./PersonalAgentTab.jsx";
import "./console.css";

function Expandable({ label, children, testId, dialogTitle, expandLabel, popOutLabel, tone, onOpen }) {
  const [expanded, setExpanded] = useState(false);
  const [dialog, setDialog] = useState(false);
  return (
    <div className={`console-expandable${tone ? ` console-expandable--${tone}` : ""}`} data-testid={testId}>
      <div className="console-expandable__head">
        <button type="button" className="btn small console-expand" aria-expanded={expanded} aria-label={expandLabel || `Expand ${label}`} onClick={() => setExpanded((v) => !v)}>{expanded ? "▾" : "▸"} {label}</button>
        <button type="button" className="btn small" aria-label={popOutLabel || `Open ${dialogTitle || label} details`} onClick={() => { setDialog(true); onOpen?.(); }}>↗</button>
      </div>
      {expanded && <div className="console-expandable__body">{children}</div>}
      <FloatingDialog isOpen={dialog} onClose={() => setDialog(false)} title={dialogTitle || label} ariaLabel={dialogTitle || label} className="console-dialog" defaultWidth={680} defaultHeight={640}>{children}</FloatingDialog>
    </div>
  );
}

function TraceRow({ trace, index }) {
  return (
    <Expandable label={trace.text} testId="console-trace-row" dialogTitle={`Trace ${index + 1}: ${trace.text}`} tone={trace.kind === "guard" ? "blocked" : trace.status === "complete" ? "ok" : ""}>
      <div className="console-trace-meta"><span>{trace.kind}</span><span>{trace.at}</span>{trace.tool && <code>{trace.tool}</code>}</div>
      {trace.tp && <code className="small muted">{trace.tp}</code>}
      {trace.detail && <Json value={trace.detail} label={trace.text} hot={HOT_KEYS} />}
      {!trace.detail && <Json value={trace} label={trace.text} hot={HOT_KEYS} />}
    </Expandable>
  );
}

function TokenRow({ item }) {
  return (
    <Expandable label={<>{item.label} {item.mock && <span className="chip" data-state="warn">MOCK</span>}</>} expandLabel={`Expand token ${item.label}`} popOutLabel="Open token details" testId={`console-token-${item.id}`} dialogTitle={item.label}>
      <p className="console-token-label">{item.label} {item.mock && <span className="chip" data-state="warn">MOCK</span>}</p>
      <h4>Checks</h4>
      <ul className="console-checks">{(item.checks || []).map((check) => <li key={check.name} data-ok={check.ok ? "true" : "false"}>{check.ok ? "✓" : "✗"} {check.name}</li>)}</ul>
      <h4>Header</h4><Json value={item.header} label="Token header" hot={["alg", "kid"]} />
      <h4>Claims</h4><Json value={item.claims} label="Token claims" hot={HOT_KEYS} />
      <h4>Raw token</h4><pre className="console-raw">{item.raw}</pre>
    </Expandable>
  );
}

export default function ConsoleTab({ catalog, source }) {
  const [diagram, setDiagram] = useState(null);
  const [signedIn, setSignedIn] = useState(false);
  const [tokens, setTokens] = useState([]);
  const [missingPf, setMissingPf] = useState([]);
  const [credentials, setCredentials] = useState({ username: "", password: "" });
  const [category, setCategory] = useState("access");
  const [message, setMessage] = useState("");
  const [scopes, setScopes] = useState({ main: "", worker: "" });
  const [settings, setSettings] = useState(false);
  const [scopeDraft, setScopeDraft] = useState(scopes);
  const [traces, setTraces] = useState([]);
  const [recordedCount, setRecordedCount] = useState(0);
  const [visibleCount, setVisibleCount] = useState(0);
  const [stepping, setStepping] = useState(true);
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState(null);
  const [question, setQuestion] = useState("");
  const [submission, setSubmission] = useState("send");
  const [tool, setTool] = useState(null);
  const [blocked, setBlocked] = useState(null);
  const [decision, setDecision] = useState(null);
  const [error, setError] = useState("");
  const [activePath, setActivePath] = useState("");
  const [speed, setSpeed] = useState(1);
  const [announce, setAnnounce] = useState("");
  const [consoleComplete, setConsoleComplete] = useState(false);
  const busyRef = useRef(false);
  const epoch = useRef(0);
  const signedInRef = useRef(false);
  const abortRef = useRef(null);
  const tokensRef = useRef([]);
  const applyState = (state) => {
    signedInRef.current = Boolean(state.signedIn);
    tokensRef.current = state.tokens || (state.token ? [state.token] : []);
    setSignedIn(signedInRef.current); setTokens(tokensRef.current); setMissingPf(state.missingPf || []);
  };
  const invalidate = () => { epoch.current += 1; abortRef.current?.abort(); busyRef.current = false; };
  useEffect(() => () => { invalidate(); }, []);

  const load = async (id = epoch.current) => {
    const state = await getConsoleState();
    if (id === epoch.current) applyState(state);
    return state;
  };
  const clearTurn = () => { setError(""); setBlocked(null); setDecision(null); setActivePath(""); setAnswer(null); setQuestion(""); setTool(null); setTraces([]); setVisibleCount(0); setRecordedCount(0); setConsoleComplete(false); };
  const unavailableReal = source === "real" && missingPf.length > 0;
  useEffect(() => {
    invalidate(); setBusy(false); clearTurn();
    const id = epoch.current;
    getDiagram("gateway-console").then((value) => { if (id === epoch.current) setDiagram(value); }).catch((e) => { if (id === epoch.current) setError(e.message); });
    load(id).catch((e) => { if (id === epoch.current) setError(e.message); });
  }, [source]);

  const signIn = async () => {
    if (busyRef.current || unavailableReal) return;
    const id = ++epoch.current; abortRef.current?.abort();
    const abort = new AbortController(); abortRef.current = abort;
    busyRef.current = true; setBusy(true); clearTurn();
    try {
      const result = await consoleSignIn(source === "real" ? credentials : {}, abort.signal);
      if (id === epoch.current) { applyState(result); setCredentials({ username: "", password: "" }); }
    } catch (e) { if (id === epoch.current) setError(e.message); }
    finally { if (id === epoch.current) { busyRef.current = false; setBusy(false); } }
  };
  const reset = async () => {
    const id = ++epoch.current; abortRef.current?.abort();
    busyRef.current = true; setBusy(true); clearTurn(); applyState({ signedIn: false, tokens: [], missingPf });
    try {
      const result = await consoleSignOut();
      if (id === epoch.current) applyState(result);
    } catch (e) { if (id === epoch.current) setError(e.message); }
    finally { if (id === epoch.current) { busyRef.current = false; setBusy(false); } }
  };

  const run = async (text, mode = "send") => {
    if (busyRef.current || !signedInRef.current || unavailableReal || !String(text).trim()) {
      if (!signedInRef.current) setError("Sign in before using Console; nothing was sent.");
      return;
    }
    const id = ++epoch.current;
    const abort = new AbortController();
    abortRef.current = abort;
    busyRef.current = true; setBusy(true); clearTurn(); setQuestion(String(text).trim()); setSubmission(mode); setStepping(true); setMessage("");
    const list = [];
    const turnTokens = [...tokensRef.current];
    let turnAnswer = null;
    let turnTool = null;
    let turnBlocked = null;
    let turnDecision = null;
    let turnDone = false;
    let turnError = "";
    try {
      await chatStream(text, (name, payload) => {
        if (id !== epoch.current) return;
        if (name === "trace") {
          list.push(payload); setTraces([...list]); setRecordedCount(list.length);
          const path = payload.path || (payload.kind === "mcp-call" || payload.kind === "mcp-result" ? "console-mcp" : "");
          if (path) list[list.length - 1].path = path;
        } else if (name === "identity-token") {
          const index = turnTokens.findIndex((item) => item.id === payload.id);
          if (index < 0) turnTokens.push(payload); else turnTokens[index] = payload;
        } else if (name === "token") turnAnswer = (turnAnswer || "") + (payload.text || "");
        else if (name === "rendered") { turnAnswer = payload.html || ""; turnTool = payload.tool || null; }
        else if (name === "blocked") turnBlocked = payload;
        else if (name === "decision") turnDecision = payload;
        else if (name === "done") turnDone = true;
        else if (name === "error") turnError = payload.reason || "Console request failed.";
      }, abort.signal, { console: true, scopes });
      const state = id === epoch.current ? await load() : null;
      if (id === epoch.current) {
        // A cancelled/error turn may have changed server-side identity before failing. Reconcile
        // from its snapshot, never from a partial stream buffer left behind by unmount/view change.
        if (state?.tokens) tokensRef.current = state.tokens;
        if (state?.missingPf) setMissingPf(state.missingPf);
        setTokens([...tokensRef.current]); setAnswer(turnAnswer); setTool(turnTool);
        setDecision(turnDone && !turnError ? turnDecision : null);
        setBlocked(turnBlocked); setActivePath(turnBlocked ? "console-blocked" : []);
        if (turnError) setError(turnError);
      }
    } catch (e) {
      if (id === epoch.current) {
        await load().catch(() => {});
        if (id === epoch.current) { setTokens([...tokensRef.current]); setError(turnError || e.message); }
      }
    } finally {
      if (id === epoch.current) {
        busyRef.current = false; setBusy(false);
        setVisibleCount(mode === "send" ? list.length : 0);
        setStepping(mode !== "send" && !turnBlocked);
        if (mode === "send") setActivePath(turnBlocked ? "console-blocked" : [...new Set(list.map((trace) => trace.path).filter(Boolean))]);
        setConsoleComplete(true);
        setAnnounce(list.length ? "Turn complete. Reveal the trace one step at a time or run to end." : "Turn complete. No trace entries were recorded.");
      }
    }
  };

  const prompts = catalog?.prompts?.find((c) => c.key === category)?.prompts || [];
  const starters = category === "access" ? [
    "What are you allowed to do?",
    "What access does bob.reyes have?",
    "Open a ticket to revoke bob.reyes's access to fare-payments-api",
  ] : [];
  const promptChoices = [...starters, ...prompts.filter((prompt) => !starters.includes(prompt))];
  const shown = stepping ? traces.slice(0, visibleCount) : traces;
  const shownCount = shown.length;
  const reveal = (all = false) => {
    const nextCount = all ? recordedCount : Math.min(visibleCount + 1, recordedCount);
    setVisibleCount(nextCount);
    setActivePath([...new Set(traces.slice(0, nextCount).map((trace) => trace.path).filter(Boolean))]);
    if (all || nextCount >= recordedCount) setStepping(false);
  };
  const verdictVisible = decision && consoleComplete && (submission === "send" || !stepping);
  const supporting = (label, children, testId) => <details className="console-support" data-testid={testId}><summary><span>{label}</span><span className="console-support__hint">Show supporting evidence</span></summary><div className="console-support__body">{children}</div></details>;

  return (
    <section aria-labelledby="console-title" className="console-view">
      <div className="console-heading">
        <div><h2 id="console-title">Console</h2><p className="muted">Follow one request from sign-in through delegation. In Real mode, PingFederate tokens stay here and are not sent to the central agent.</p></div>
        <div className="actions"><button type="button" className="btn small" onClick={() => { setScopeDraft(scopes); setSettings(true); }}>Console settings</button><button type="button" className="btn small" onClick={reset}>Reset Console</button></div>
      </div>
      {unavailableReal && <div className="alert" role="alert"><strong>Real Console is not configured.</strong><p>Set {missingPf.join(", ")} in the lab .env and restart. No token exchange or agent request will run until these are configured.</p></div>}
      <div className="console-signin" aria-label="Console sign-in">
        <strong>PingFederate session</strong>
        {!signedIn && source === "real" && <><input aria-label="PingFederate username" autoComplete="username" value={credentials.username} onChange={(e) => setCredentials((c) => ({ ...c, username: e.target.value }))} /><input aria-label="PingFederate password" type="password" autoComplete="current-password" value={credentials.password} onChange={(e) => setCredentials((c) => ({ ...c, password: e.target.value }))} /></>}
        <button type="button" className="btn small" disabled={unavailableReal || (!signedIn && busy && !signedInRef.current)} onClick={signedIn ? reset : signIn}>{signedIn ? "Sign out" : "Sign in"}</button>
        <span className="chip" data-state={signedIn ? "ok" : "warn"}>{signedIn ? "Signed in" : "Sign-in required"}</span>
      </div>
      {error && <p className="alert" role="alert">{error}</p>}
      <div className="console-grid">
        <section className="card console-chat" aria-label="Agent"><h3>Agent</h3><div className="chat-messages">{!question && <p className="muted console-empty-chat">Ask an end-to-end access question or choose a preset prompt.</p>}{question && <p className="console-question">{question}</p>}{answer && <div className="turn turn-agent"><div className="md" data-testid="console-answer" dangerouslySetInnerHTML={{ __html: answer }} />{tool && <div className="tool-cards" dangerouslySetInnerHTML={{ __html: humanToolResult(tool) || "" }} />}</div>}</div>{!busy && recordedCount > 0 && submission === "step" && <div className="console-stepbar"><span>{stepping && shownCount < recordedCount ? `Step ${shownCount + 1} of ${recordedCount}` : `${shownCount} of ${recordedCount} trace entries shown`}</span><button type="button" className="btn small primary" disabled={busy || !stepping || visibleCount >= recordedCount} onClick={() => reveal(false)}>Next step</button><button type="button" className="btn small" disabled={busy || !stepping || visibleCount >= recordedCount} onClick={() => reveal(true)}>Run to end</button></div>}<form className="composer" onSubmit={(e) => { e.preventDefault(); run(message, "send"); }}><textarea aria-label="Console message" rows={1} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Ask an end-to-end access question…" /><button className="btn primary" type="submit" disabled={busy || !signedIn || unavailableReal || !message.trim()}>Send</button><button className="btn" type="button" disabled={busy || !signedIn || unavailableReal || !message.trim()} onClick={() => run(message, "step")}>Step</button></form></section>
        <section className="card console-decision" aria-labelledby="console-decision-title"><h3 id="console-decision-title">Decision</h3><div className="console-decision__body">{verdictVisible ? <Decision decision={decision} /> : <div className="console-decision-empty" data-testid="console-no-decision"><span className="console-decision-empty__mark" aria-hidden="true">—</span><h4>No decision yet</h4><p className="muted">{decision && submission === "step" && stepping ? "The run reported an outcome. Reveal the activity first, then show its decision." : "The decision appears only when the run reports one. No outcome is inferred from an answer."}</p></div>}</div></section>
      </div>
      <div className="console-supporting" aria-label="Supporting Console evidence">
        {supporting("Preset prompts", <><label className="field-inline">Prompt category<select aria-label="Prompt category" value={category} onChange={(e) => setCategory(e.target.value)}>{(catalog?.prompts || []).map((c) => <option value={c.key} key={c.key}>{c.label}</option>)}</select></label><div className="prompt-list">{promptChoices.map((prompt) => <button className="btn small prompt-choice" type="button" key={prompt} disabled={busy || unavailableReal} title="Put this prompt in Chat; choose Send or Step to run it" onClick={() => setMessage(prompt)}>{prompt}</button>)}</div></>, "console-prompt-panel")}
        {supporting("Agent activity", <><div className="console-card-head"><p className="muted">Only hops already revealed in this turn are shown.</p><button type="button" className="btn small" onClick={() => { setTraces([]); setVisibleCount(0); setRecordedCount(0); setConsoleComplete(false); setActivePath(""); }}>Clear</button></div><div className="trace-list"><div className="console-card-body">{shown.map((trace, index) => <TraceRow trace={trace} index={index} key={`${trace.tp || trace.text}-${index}`} />)}{!shown.length && <p className="muted" data-testid="console-empty-trace">{busy ? "Turn recording; use Next step after it completes." : recordedCount && stepping ? "No trace entries shown. Choose Next step or Run to end." : consoleComplete ? "No trace entries were recorded." : "No trace entries yet."}</p>}</div></div></>, "console-activity-panel")}
        {supporting("Token chain", <div className="console-card-body">{tokens.map((item) => <TokenRow item={item} key={item.id} />)}{!tokens.length && <p className="muted" data-testid="console-empty-tokens">Sign in to see the user token. Actor and delegated tokens appear after a turn.</p>}</div>, "console-token-panel")}
        {supporting("Request flow", <><p className="muted">Green shows the request path revealed in Agent activity. The diagram is optional supporting evidence.</p>{blocked && <p className="alert console-blocked" role="alert"><strong>{blocked.policy}</strong>: {blocked.reason}</p>}<FlowDiagram diagram={diagram} activePath={activePath} blocked={Boolean(blocked)} speed={speed} syncEdges /><div className="flow-controls"><label className="field-inline">Simulate speed<select aria-label="Simulate speed" value={speed} onChange={(e) => setSpeed(Number(e.target.value))}><option value={0.5}>0.5×</option><option value={1}>1×</option><option value={2}>2×</option></select></label></div></>, "console-flow-panel")}
      </div>
      <FloatingDialog isOpen={settings} onClose={() => setSettings(false)} title="Console token-exchange settings" className="console-dialog" defaultWidth={520} defaultHeight={430} disablePopOut>
        <p className="muted">Optional requested scopes. Client ids and secrets stay in the server environment.</p>
        <form className="console-settings" onSubmit={(e) => { e.preventDefault(); setScopes({ main: scopeDraft.main.trim(), worker: scopeDraft.worker.trim() }); setSettings(false); }}><label className="field-inline">Main exchange requested scope<input value={scopeDraft.main} onChange={(e) => setScopeDraft((s) => ({ ...s, main: e.target.value }))} /></label><label className="field-inline">Worker exchange requested scope<input value={scopeDraft.worker} onChange={(e) => setScopeDraft((s) => ({ ...s, worker: e.target.value }))} /></label><button className="btn primary" type="submit">Save settings</button></form>
      </FloatingDialog>
      <div aria-live="polite" className="visually-hidden">{announce}</div>
    </section>
  );
}
