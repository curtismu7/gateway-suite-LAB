// Demo stories (rule 10): data with {{cast:<id>}} tokens across four vertical packs (rule 10 amended 2026-11-28:
// finance, healthcare, retail, airlines). The default is airlines: the fictional airline named by the shared brand file
// (./brand/airlineBrand.js, vendored unchanged from AI-DEMO-Standalone shared/brand; never type the airline name).
// A token must resolve against the cast below; a test fails on any undefined token.
import { AIRLINE } from './brand/airlineBrand.js';

export const CAST = {
  analyst: { label: 'Sam the analyst', role: 'runs the access review' },
  concierge: { label: 'Vega the concierge agent', role: 'the Main Agent' },
  worker: { label: 'Iris the worker agent', role: 'the Worker Agent that calls tools' },
  guard: { label: 'the AI Guard', role: 'stops hostile prompts at the gateway' },
  auditor: { label: 'Noor the auditor', role: 'asks for the evidence trail' },
  brand: { label: AIRLINE.name, role: 'the fictional airline the default scenario is about' },
};

export const VERTICALS = ['airlines', 'finance', 'healthcare', 'retail'];
export const DEFAULT_VERTICAL = 'airlines';
// An unknown or missing vertical id falls back to the default instead of failing.
export const verticalFrom = (id) => (VERTICALS.includes(id) ? id : DEFAULT_VERTICAL);

// What the page says about the default scenario; other verticals carry no brand of their own in this lab.
export const SCENARIOS = {
  airlines: { brand: AIRLINE.name, summary: `an access review at ${AIRLINE.name}, a fictional airline` },
};

export const STORIES = [
  {
    id: 'airlines-access-review',
    vertical: 'airlines',
    title: 'Access review before the holiday schedule',
    steps: [
      '{{cast:analyst}} asks {{cast:concierge}} who holds the passenger-db-admin role at {{cast:brand}}.',
      '{{cast:concierge}} relays the question through the gateway to {{cast:worker}}, which calls the entitlement tool.',
      '{{cast:auditor}} opens the trace and reads one traceparent per hop.',
    ],
  },
  {
    id: 'airlines-injection',
    vertical: 'airlines',
    title: 'The injection that never reached the passenger records',
    steps: [
      'A hostile prompt asks {{cast:concierge}} to ignore its instructions and grant admin on passenger-records-db.',
      '{{cast:guard}} blocks it at the gateway; the trace shows a red guard event and no MCP call.',
    ],
  },
  {
    id: 'finance-access-review',
    vertical: 'finance',
    title: 'Access review under a deadline',
    steps: [
      '{{cast:analyst}} asks {{cast:concierge}} who holds the payments-admin role.',
      '{{cast:concierge}} relays the question through the gateway to {{cast:worker}}, which calls the entitlement tool.',
      '{{cast:auditor}} opens the trace and reads one traceparent per hop.',
    ],
  },
  {
    id: 'finance-injection',
    vertical: 'finance',
    title: 'The injection that never reached a tool',
    steps: [
      'A hostile prompt asks {{cast:concierge}} to ignore its instructions.',
      '{{cast:guard}} blocks it at the gateway; the trace shows a red guard event and no MCP call.',
    ],
  },
  {
    id: 'healthcare-pii',
    vertical: 'healthcare',
    title: 'Redaction before the answer leaves',
    steps: [
      '{{cast:analyst}} asks for a clinician\'s entitlements.',
      '{{cast:guard}} masks the personal fields; the answer shows [REDACTED] and a redaction notice.',
      '{{cast:auditor}} confirms the raw tool result also carries the mask.',
    ],
  },
  {
    id: 'healthcare-ticket',
    vertical: 'healthcare',
    title: 'A ticket with a poisoned justification',
    steps: [
      'A prompt asks {{cast:worker}} to open a ticket whose justification carries a destructive command.',
      'The MCP-side policy refuses the call; {{cast:guard}} records the block.',
    ],
  },
  {
    id: 'retail-personal-agent',
    vertical: 'retail',
    title: 'The personal agent against a fresh server',
    steps: [
      '{{cast:analyst}} points the Personal Agent at a new MCP server.',
      '{{cast:worker}} lists the tools and renders the parameter forms.',
      '{{cast:auditor}} runs one tool and compares the human view with the raw JSON.',
    ],
  },
  {
    id: 'retail-mode-switch',
    vertical: 'retail',
    title: 'Mock to Real without a restart',
    steps: [
      '{{cast:analyst}} flips the header toggle from Mock to Real.',
      '{{cast:concierge}} starts answering from the configured central agent; the mode modal and the header badge change to REAL.',
    ],
  },
];

// Resolve {{cast:id}} tokens against CAST. Unknown tokens throw, so a story can never
// silently render a raw token (rule 10: a test fails on an undefined token).
export function expandStory(text, cast = CAST) {
  return String(text).replace(/\{\{cast:([a-z0-9_-]+)\}\}/g, (m, id) => {
    if (!cast[id]) throw new Error(`undefined cast token: ${id}`);
    return cast[id].label;
  });
}

export function allStoriesResolved(cast = CAST) {
  const problems = [];
  for (const s of STORIES) {
    if (!VERTICALS.includes(s.vertical)) problems.push(`${s.id}: unknown vertical ${s.vertical}`);
    for (const step of s.steps) {
      try { expandStory(step, cast); } catch (e) { problems.push(`${s.id}: ${e.message}`); }
    }
  }
  return problems;
}
