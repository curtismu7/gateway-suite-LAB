import { installNetguard } from './netguard.js';

const activeRequests = new Map();

// Mutate the installed guard's one live set rather than replacing its alias. Overlapping
// Real sign-ins/turns release PF only after the last request that needed it has finished.
export async function withConsolePfAccess(source, cfg, run) {
  if (source !== 'real' || !cfg.pfHostname) return run();
  const { allow } = installNetguard(cfg.hostnames);
  const state = activeRequests.get(cfg.pfHostname) || { count: 0, wasAllowed: allow.has(cfg.pfHostname) };
  state.count += 1;
  activeRequests.set(cfg.pfHostname, state);
  allow.add(cfg.pfHostname);
  try { return await run(); }
  finally {
    state.count -= 1;
    if (!state.count) {
      activeRequests.delete(cfg.pfHostname);
      if (!state.wasAllowed) allow.delete(cfg.pfHostname);
    }
  }
}
