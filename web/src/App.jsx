import React, { useCallback, useEffect, useState } from "react";
import ShelfLink from "./components/ShelfLink.jsx";
import VerifyMark from "./components/VerifyMark.jsx";
import { getCatalog, getInfo, requestModeSwitch, resetServer } from "./lib/api.js";
import TopMenu from "./top-menu/TopMenu.jsx";
import HelpDialog from "./help-dialog/HelpDialog.jsx";
import { HELP_SECTIONS } from "./helpContent";
// Opened from Customer Agent LAB (UC-TOOL3 routes here): strip + header Back only. Nothing is preselected.
import ReturnLink from "./return-link/ReturnLink.jsx";
import EndToEndTab from "./tabs/EndToEndTab.jsx";
import ConsoleTab from "./tabs/ConsoleTab.jsx";
import PersonalAgentTab from "./tabs/PersonalAgentTab.jsx";
import TalkTrackTab from "./tabs/TalkTrackTab.jsx";
import ModeModal from "./mode-modal/ModeModal.jsx";

export const TABS = [["end-to-end", "End to End"], ["mcp", "Personal Agent"], ["talk", "Talk track"]];
// The Real-or-mock modal's lines (shared/mode-modal), shortened from the old simulation text. Until /api/info answers (or if it fails) the modal shows nothing (mode null).
export const MODE_LINES = {
  mock: "Simulated: the central agent, AI Guard blocks, MCP tools and LLM answer come from an in-process responder, and nothing leaves this machine. The Personal Agent tab connects only to an MCP server on this machine.",
  real: "Chat is relayed to your configured central agent over A2A; only the answer and any AI Guard block come back, not the hops inside. Console separately signs in and performs token exchanges with your configured PingFederate; its PingFederate tokens are never sent to the central agent. The Personal Agent tab connects to the MCP URL you enter, on loopback or an allowed agent host only.",
};
const read = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, v); } catch { /* not remembered */ } };
const tabFromHash = () => { const id = window.location.hash.replace(/^#\/?/, "").split("?")[0]; return TABS.some(([t]) => t === id) ? id : "end-to-end"; };
const viewFromHash = () => new URLSearchParams(window.location.hash.split("?")[1] || "").get("view") === "classic" ? "classic" : "console";
// Owner 2026-12-07: Console is the standard default; the explicit Classic hash persists across tabs.
const initialView = () => new URLSearchParams(window.location.hash.split("?")[1] || "").has("view") ? viewFromHash() : read("gws.view", "console") === "classic" ? "classic" : "console";
const typing = (t) => !!t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable);

export default function App() {
  const [catalog, setCatalog] = useState(null);
  const [info, setInfo] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [tab, setTab] = useState(tabFromHash);
  const [view, setViewState] = useState(initialView);
  const setView = (next) => { setViewState(next); write("gws.view", next); window.location.hash = `#/end-to-end?view=${next}`; };
  const [helpOpen, setHelpOpen] = useState(false);
  const [theme, setThemeState] = useState(() => (["light", "dark"].includes(read("gws.theme", "")) ? read("gws.theme", "") : "system"));
  const setTheme = (t) => { write("gws.theme", t === "system" ? "" : t); setThemeState(t); };
  const [present, setPresent] = useState(() => read("gws.present", "0") === "1");
  const [announce, setAnnounce] = useState("");

  const [resetEpoch, setResetEpoch] = useState(0);

  const loadAll = useCallback(async () => {
    const [c, i] = await Promise.all([getCatalog(), getInfo()]);
    setCatalog(c); setInfo(i);
    return i;
  }, []);
  useEffect(() => { loadAll().catch((e) => setLoadError(e.message)); }, [loadAll]);
  useEffect(() => { const on = () => { setTab(tabFromHash()); const params = new URLSearchParams(window.location.hash.split("?")[1] || ""); setViewState(params.has("view") ? viewFromHash() : read("gws.view", "console") === "classic" ? "classic" : "console"); }; window.addEventListener("hashchange", on); return () => window.removeEventListener("hashchange", on); }, []);
  useEffect(() => { if (theme === "system") delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = theme; }, [theme]);
  useEffect(() => { if (present) document.documentElement.dataset.present = "1"; else delete document.documentElement.dataset.present; }, [present]);
  useEffect(() => {
    const on = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return;
      if (e.key === "p" || e.key === "P") setPresent((v) => { write("gws.present", v ? "0" : "1"); return !v; });
      else if (e.key === "Escape") setPresent((v) => { if (v) write("gws.present", "0"); return false; });
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);

  const onMode = useCallback(async (next) => {
    try {
      const r = await requestModeSwitch(next);
      setInfo(r);
      setAnnounce(`Mode: ${r.source}.`);
      setCatalog(await getCatalog()); // reload all data after a switch (rule 19)
    } catch (e) { setAnnounce(e.message); }
  }, []);

  const loaded = !loadError && !!catalog;
  const source = info?.source ?? "mock";

  // Standard app shell (STANDALONE-UI-PATTERNS section 1): the Core Dark shell bar first, then <main>; the hand-off strip is its first child.
  // The Real-or-mock modal replaced the old simulation text. Loading and error states keep the same order.
  return (
    <>
      <a className="skip" href="#main">Skip to content</a>
      <header className="shell-bar">
        <span className="shell-brand">
          <span className="shell-logo" aria-hidden="true">GWS</span>
          <h1>AI Gateway Suite LAB</h1>
          {loaded && (source === "real"
            ? <span className="shell-badge shell-badge--real" data-testid="mode-badge">Real</span>
            : <span className="shell-badge" data-testid="mode-badge">Mock</span>)}
        </span>
        <nav className="shell-nav" aria-label="Tabs">
          {TABS.map(([id, label]) => (
            <a key={id} href={`#/${id}${id === "end-to-end" ? `?view=${view}` : ""}`} aria-current={tab === id ? "page" : undefined} onClick={() => setTab(id)} data-testid={`tab-${id}`}>{label}</a>
          ))}
        </nav>
        {loaded && (
          <TopMenu
            mode={{ value: source === "real" ? "real" : "mock", onChange: onMode, realAvailable: info ? info.realAvailable === true : null, realHint: info?.realReason }}
            theme={{ value: theme === "system" ? "auto" : theme, onChange: setTheme }}
            present={{ active: present, onToggle: () => setPresent((v) => { write("gws.present", v ? "0" : "1"); return !v; }), label: "Present" }}
            help={{ onClick: () => setHelpOpen(true), title: "What this lab is, and what is simulated" }}
            version={info?.version || null}
            onReset={async () => { await resetServer(); setResetEpoch((value) => value + 1); setCatalog(await getCatalog()); setAnnounce("Server state reset."); }}
            talkTrack={{ active: tab === "talk", onToggle: () => { if (tab !== "talk") window.location.hash = "#/talk"; } }}
          >
            <ShelfLink />
            <VerifyMark id="gateway-suite-lab" />
            <ReturnLink app="gateway-suite-lab" variant="header" />
          </TopMenu>
        )}
      </header>
      <main className="page" id="main" tabIndex={-1}>
        {loaded && <ReturnLink app="gateway-suite-lab" />}
        {!loaded
          ? (loadError ? <p className="alert" role="alert">Could not reach the lab server: {loadError}</p> : <p className="muted" role="status">Loading the AI Gateway Suite LAB…</p>)
          : tab === "mcp"
            ? <PersonalAgentTab source={source} />
            : tab === "talk"
              ? <TalkTrackTab />
              : <><div className="view-switcher" role="group" aria-label="End to End view"><button type="button" className="btn small" aria-pressed={view === "classic"} onClick={() => setView("classic")}>Classic</button><button type="button" className="btn small" aria-pressed={view === "console"} onClick={() => setView("console")}>Console</button></div>{view === "console" ? <ConsoleTab key={`${source}:${view}:${resetEpoch}`} catalog={catalog} source={source} /> : <EndToEndTab catalog={catalog} source={source} />}</>}
      </main>
      <HelpDialog isOpen={helpOpen} onClose={() => setHelpOpen(false)} sections={HELP_SECTIONS} docsUrl="https://github.com/curtismu7/gateway-suite-LAB#readme" />
      <footer><p className="muted small">{source === "real" ? "Real mode: chat is relayed to the configured central agent." : "Mock mode: every agent, gateway, tool and answer is simulated in-process."}</p></footer>
      <div aria-live="polite" className="visually-hidden">{announce}</div>
      <ModeModal mode={info ? source : null} lines={MODE_LINES} storageKey="gws-mode" />
    </>
  );
}
