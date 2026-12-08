import { randomUUID } from 'node:crypto';
import { unsignedJwt } from './mockpf.js';

export const PF_VARIABLES = [
  'GWS_PF_ISSUER', 'GWS_PF_SIGNIN_CLIENT_ID', 'GWS_PF_SIGNIN_CLIENT_SECRET',
  'GWS_PF_MAIN_ACTOR_CLIENT_ID', 'GWS_PF_MAIN_ACTOR_CLIENT_SECRET',
  'GWS_PF_MAIN_EXCHANGE_CLIENT_ID', 'GWS_PF_MAIN_EXCHANGE_CLIENT_SECRET',
  'GWS_PF_WORKER_ACTOR_CLIENT_ID', 'GWS_PF_WORKER_ACTOR_CLIENT_SECRET',
  'GWS_PF_WORKER_EXCHANGE_CLIENT_ID', 'GWS_PF_WORKER_EXCHANGE_CLIENT_SECRET',
];
const ACCESS = 'urn:ietf:params:oauth:token-type:access_token';
const EXCHANGE = 'urn:ietf:params:oauth:grant-type:token-exchange';
const token = (label, raw, mock = false) => ({ id: randomUUID(), label, raw, mock, header: decode(raw, 0), claims: decode(raw, 1), checks: jwtChecks(raw) });
function decode(raw, part) {
  try { return JSON.parse(Buffer.from(String(raw).split('.')[part], 'base64url').toString('utf8')); } catch { return null; }
}
function jwtChecks(raw) {
  const claims = decode(raw, 1);
  return [
    { name: 'is a JWT access token', ok: Boolean(claims) },
    { name: 'has not expired', ok: Number(claims?.exp || 0) * 1000 > Date.now() },
  ];
}
function delegatedToken(label, raw, mock, userSub, actor, mainActor = null) {
  const shown = token(label, raw, mock);
  const claims = decode(raw, 1) || {};
  const actorId = decode(actor, 1)?.client_id || decode(actor, 1)?.sub;
  shown.actChain = [claims.act?.sub, claims.act?.act?.sub].filter(Boolean);
  shown.checks.push(
    { name: 'keeps the user as subject', ok: claims.sub === userSub },
    { name: 'act.sub names the current agent', ok: claims.act?.sub === actorId },
    ...(workerLabel(label) ? [{ name: 'act.act.sub names the main agent (nested chain)', ok: claims.act?.act?.sub === mainActor }] : []),
  );
  return shown;
}
const workerLabel = (label) => /final delegated/i.test(label);

export class ConsoleError extends Error {
  constructor(code, reason, status = 409) { super(reason); this.code = code; this.reason = reason; this.status = status; }
}

// Ported from pingfederate-LAB's oauth/piflow engine, reduced to Console's sign-in and two exchanges.
function realSettings(env) {
  return {
    issuer: env.GWS_PF_ISSUER || '', redirectUri: env.GWS_PF_REDIRECT_URI || 'http://127.0.0.1/callback',
    signin: { id: env.GWS_PF_SIGNIN_CLIENT_ID || '', secret: env.GWS_PF_SIGNIN_CLIENT_SECRET || '' },
    mainActor: { id: env.GWS_PF_MAIN_ACTOR_CLIENT_ID || '', secret: env.GWS_PF_MAIN_ACTOR_CLIENT_SECRET || '' },
    mainExchange: { id: env.GWS_PF_MAIN_EXCHANGE_CLIENT_ID || '', secret: env.GWS_PF_MAIN_EXCHANGE_CLIENT_SECRET || '' },
    workerActor: { id: env.GWS_PF_WORKER_ACTOR_CLIENT_ID || '', secret: env.GWS_PF_WORKER_ACTOR_CLIENT_SECRET || '' },
    workerExchange: { id: env.GWS_PF_WORKER_EXCHANGE_CLIENT_ID || '', secret: env.GWS_PF_WORKER_EXCHANGE_CLIENT_SECRET || '' },
  };
}
export function missingPfSettings(env = {}) { return PF_VARIABLES.filter((name) => !env[name]); }

export function createPf({ settings, fetchImpl = globalThis.fetch, timeoutMs = 5000, signal: outerSignal } = {}) {
  const origin = () => {
    const url = new URL(settings.issuer);
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname))) throw new ConsoleError('invalid_issuer', 'GWS_PF_ISSUER must be HTTPS (HTTP is permitted only for a loopback test stub)');
    return url.origin;
  };
  async function call(route, init = {}) {
    const signals = [AbortSignal.timeout(timeoutMs), ...(outerSignal ? [outerSignal] : [])];
    const signal = signals.length === 1 ? signals[0] : AbortSignal.any(signals);
    let response;
    let text;
    try {
      response = await fetchImpl(`${origin()}${route}`, { ...init, redirect: 'manual', signal });
      text = await response.text(); // the same timeout covers a stalled response body
    } catch (error) {
      if (outerSignal?.aborted) throw new ConsoleError('request_cancelled', 'The Console session or mode changed; this request was stopped.', 409);
      throw new ConsoleError(error?.name === 'TimeoutError' || error?.name === 'AbortError' ? 'pf_timeout' : 'pf_unreachable', error?.name === 'TimeoutError' ? 'PingFederate timed out; the turn stopped fail closed.' : 'PingFederate is unreachable; the turn stopped fail closed.', 502);
    }
    let json = null; try { json = JSON.parse(text); } catch { /* HTML errors are not shown as JSON */ }
    if (response.status >= 300 && response.status < 400) throw new ConsoleError('pf_redirect', 'PingFederate redirected; redirects are not followed.', 502);
    return { status: response.status, ok: response.ok, json, cookies: response.headers.getSetCookie?.() || [] };
  }
  async function discover() {
    const r = await call('/.well-known/openid-configuration', { headers: { accept: 'application/json' } });
    if (!r.ok || r.json?.issuer?.replace(/\/$/, '') !== settings.issuer.replace(/\/$/, '')) throw new ConsoleError('discovery_failed', `PingFederate discovery failed (HTTP ${r.status}).`, 502);
    for (const field of ['authorization_endpoint', 'token_endpoint']) {
      if (!r.json?.[field] || new URL(r.json[field]).origin !== origin()) throw new ConsoleError('discovery_invalid', `PingFederate discovery has an invalid ${field}.`, 502);
    }
    return r.json;
  }
  async function form(metadata, client, params) {
    const body = new URLSearchParams(Object.fromEntries(Object.entries(params).filter(([, value]) => value !== '' && value != null)));
    const headers = { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' };
    if (client.secret) headers.authorization = `Basic ${Buffer.from(`${encodeURIComponent(client.id)}:${encodeURIComponent(client.secret)}`).toString('base64')}`;
    else body.set('client_id', client.id);
    const route = new URL(metadata.token_endpoint).pathname;
    const result = await call(route, { method: 'POST', headers, body: body.toString() });
    return { ...result, params: Object.fromEntries(body) };
  }
  return { call, discover, form };
}

async function realSignin(session, settings, credentials, pfOptions, emit, assertActive = () => {}) {
  if (!credentials?.username || !credentials?.password) return { signedIn: false, credentialsRequired: true, message: 'Enter the PingFederate username and password. They are used only for pi.flow sign-in and are never stored.' };
  assertActive();
  const pf = createPf({ settings, ...pfOptions });
  const metadata = await pf.discover();
  assertActive();
  const verifier = randomUUID() + randomUUID();
  const challenge = (await import('node:crypto')).createHash('sha256').update(verifier).digest('base64url');
  const state = randomUUID();
  const query = new URLSearchParams({ response_type: 'code', client_id: settings.signin.id, redirect_uri: settings.redirectUri, scope: envScope(settings.signin.scope), state, nonce: randomUUID(), code_challenge: challenge, code_challenge_method: 'S256', response_mode: 'pi.flow' });
  const opened = await pf.call(`/as/authorization.oauth2?${query}`, { headers: { accept: 'application/json' } });
  assertActive();
  const flow = opened.json;
  if (!opened.ok || !/^[A-Za-z0-9_-]{6,128}$/.test(flow?.id || '')) throw new ConsoleError('signin_failed', 'PingFederate did not open a pi.flow sign-in.', 502);
  const cookie = (headers) => (headers.cookies || []).map((line) => line.split(';')[0]).join('; ');
  const jar = cookie(opened);
  const answered = await pf.call(`/pf-ws/authn/flows/${flow.id}`, { method: 'POST', headers: { accept: 'application/json', 'content-type': 'application/vnd.pingidentity.checkUsernamePassword+json', 'x-xsrf-header': 'PingFederate', cookie: jar }, body: JSON.stringify({ username: credentials.username, password: credentials.password }) });
  assertActive();
  if (!answered.ok || answered.json?.status !== 'COMPLETED' || !answered.json?.authorizeResponse?.code) throw new ConsoleError('signin_refused', 'PingFederate refused the sign-in credentials or did not complete pi.flow.', 502);
  if (answered.json.authorizeResponse.state !== state) throw new ConsoleError('signin_state_mismatch', 'PingFederate sign-in state did not match.', 502);
  const redeemed = await pf.form(metadata, settings.signin, { grant_type: 'authorization_code', code: answered.json.authorizeResponse.code, redirect_uri: settings.redirectUri, code_verifier: verifier });
  if (!redeemed.ok || !redeemed.json?.access_token) throw new ConsoleError('signin_refused', 'PingFederate refused the sign-in code exchange.', 502);
  const value = redeemed.json.access_token;
  const shown = token('User access token', value);
  if (!decode(value, 1)) throw new ConsoleError('opaque_token', 'PingFederate returned an opaque access token. Configure a JWT access token manager for the sign-in client.');
  assertActive();
  session.tokens = { user: value };
  session.signedIn = true;
  emit('identity-token', shown);
  return { signedIn: true, token: shown };
}
const envScope = (value) => value || 'openid profile';

export function createConsoleChain({ mockScenario = '', pfTimeoutMs = 5000, pfFetch } = {}) {
  const signIn = async ({ source, session, env, credentials, emit = () => {}, assertActive, signal }) => {
    if (source === 'mock') {
      const raw = mockScenario === 'opaque-user' ? 'MOCK-OPAQUE-USER' : unsignedJwt({ iss: 'mock-pingfederate', sub: 'demo.user', client_id: 'mock-portal', scope: 'openid profile', exp: Math.floor(Date.now() / 1000) + (mockScenario === 'expired-user' ? -60 : 3600) });
      session.tokens = { user: raw }; session.signedIn = true;
      const shown = token(mockScenario === 'opaque-user' ? 'MOCK opaque user token' : 'MOCK user access token', raw, true); emit('identity-token', shown);
      return { signedIn: true, token: shown };
    }
    return realSignin(session, realSettings(env), credentials, { timeoutMs: pfTimeoutMs, fetchImpl: pfFetch, signal }, emit, assertActive);
  };

  async function mockExchange(session, user, emit, scopes, worker) {
    const who = worker ? 'worker' : 'main';
    const label = worker ? 'MOCK worker actor token' : 'MOCK main actor token';
    const client = worker ? 'mock-worker-agent' : 'mock-main-agent';
    if (mockScenario === `${who}-actor-refused`) {
      emit('trace', { kind: 'actor', text: `PingFederate refused the ${who} actor token`, status: 'failed', detail: { error: 'invalid_client', reason: `PingFederate refused the ${who} actor token (HTTP 401 invalid_client).` } });
      throw new ConsoleError('actor_token_refused', `PingFederate refused the ${who} actor token (HTTP 401 invalid_client).`, 502);
    }
    const actor = unsignedJwt({ iss: 'mock-pingfederate', sub: client, client_id: client, exp: Math.floor(Date.now() / 1000) + 300 });
    emit('identity-token', token(label, actor, true));
    emit('trace', { kind: 'actor', text: `${worker ? 'Worker' : 'Main'} agent received its own token`, status: 'ok' });
    if (mockScenario === `${who}-exchange-refused`) {
      emit('trace', { kind: 'exchange', text: `PingFederate refused ${worker ? 'exchange 2' : 'exchange 1'}`, status: 'failed', detail: { error: 'invalid_target', reason: `PingFederate refused ${worker ? 'exchange 2' : 'exchange 1'} (HTTP 400 invalid_target).` } });
      throw new ConsoleError('exchange_refused', `PingFederate refused ${worker ? 'exchange 2' : 'exchange 1'} (HTTP 400 invalid_target).`, 502);
    }
    const subject = decode(user, 1);
    const act = { sub: client, ...(subject.act ? { act: subject.act } : {}) };
    const raw = unsignedJwt({ iss: 'mock-pingfederate', sub: subject.sub, aud: `${who}-agent`, scope: scopes[worker ? 'worker' : 'main'] || '', act, exp: Math.floor(Date.now() / 1000) + 300 });
    const shown = delegatedToken(worker ? 'MOCK final delegated access token' : 'MOCK main delegated access token', raw, true, subject.sub, actor, decode(user, 1)?.act?.sub);
    emit('identity-token', shown);
    emit('trace', { kind: 'exchange', text: worker ? 'Exchange 2 delegated to the worker agent' : 'Exchange 1 delegated to the main agent', status: 'ok', path: worker ? 'console-worker' : 'console-main', detail: { requestedScope: scopes[worker ? 'worker' : 'main'] || '', scopeParameterSent: Boolean(scopes[worker ? 'worker' : 'main']) } });
    return raw;
  }

  async function realExchange(session, user, which, settings, metadata, pf, scope, emit, assertActive) {
    const actorClient = settings[`${which}Actor`];
    assertActive();
    const actorResult = await pf.form(metadata, actorClient, { grant_type: 'client_credentials' });
    assertActive();
    emit('trace', { kind: 'actor', text: `${which === 'main' ? 'Main' : 'Worker'} actor token requested from PingFederate`, status: actorResult.ok ? 'ok' : 'failed', detail: { status: actorResult.status, error: actorResult.json?.error || null } });
    if (!actorResult.ok || !actorResult.json?.access_token) throw new ConsoleError('actor_token_refused', `PingFederate refused the ${which} actor token: ${actorResult.json?.error || `HTTP ${actorResult.status}`}`, 502);
    const actor = actorResult.json.access_token;
    const actorClaims = decode(actor, 1);
    if (!actorClaims || !token('', actor).checks.every((check) => check.ok) || !(actorClaims.sub || actorClaims.client_id)) throw new ConsoleError('invalid_actor_token', `PingFederate returned an invalid or opaque ${which} actor token; no exchange or agent request was made.`, 502);
    emit('identity-token', token(`${which === 'main' ? 'Main' : 'Worker'} actor token`, actor));
    assertActive();
    const exchanged = await pf.form(metadata, settings[`${which}Exchange`], { grant_type: EXCHANGE, subject_token: user, subject_token_type: ACCESS, actor_token: actor, actor_token_type: ACCESS, requested_token_type: ACCESS, scope });
    assertActive();
    if (!exchanged.ok || !exchanged.json?.access_token) {
      emit('trace', { kind: 'exchange', text: `${which === 'main' ? 'Exchange 1' : 'Exchange 2'} refused by PingFederate`, status: 'failed', detail: { status: exchanged.status, error: exchanged.json?.error || null, requestedScope: scope || '', scopeParameterSent: Boolean(scope) } });
      throw new ConsoleError('exchange_refused', `PingFederate refused ${which === 'main' ? 'exchange 1' : 'exchange 2'}: ${exchanged.json?.error || `HTTP ${exchanged.status}`}`, 502);
    }
    const raw = exchanged.json.access_token;
    const shown = delegatedToken(which === 'worker' ? 'Final delegated access token' : 'Main delegated access token', raw, false, decode(user, 1)?.sub ?? decode(user, 1)?.Username, actor, decode(user, 1)?.act?.sub);
    if (shown.checks.some((check) => !check.ok)) throw new ConsoleError('invalid_delegated_token', `PingFederate returned an invalid ${which} delegated token; the identity chain failed its checks and no agent request was made.`, 502);
    emit('trace', { kind: 'exchange', text: `${which === 'main' ? 'Exchange 1' : 'Exchange 2'} accepted by PingFederate`, status: 'ok', path: which === 'worker' ? 'console-worker' : 'console-main', detail: { status: exchanged.status, requestedScope: scope || '', scopeParameterSent: Boolean(scope) } });
    emit('identity-token', shown);
    return raw;
  }

  async function exchange({ source, env, session, subject = session.tokens?.user, scopes = {}, worker = false, emit, assertActive = () => {}, signal }) {
    if (!session.signedIn || !session.tokens?.user) throw new ConsoleError('signin_required', 'Sign in before using Console; nothing was sent.');
    const user = worker ? subject : session.tokens.user;
    const claims = decode(user, 1);
    if (!claims) throw new ConsoleError('opaque_token', 'The user access token is opaque. A JWT access token manager is needed for the sign-in client.');
    if (Number(claims.exp || 0) * 1000 <= Date.now()) throw new ConsoleError('expired_user_token', 'The PingFederate user token has expired. Sign in again; nothing was sent to the agent.');
    assertActive();
    if (source === 'mock') return mockExchange(session, user, emit, scopes, worker);
    const settings = realSettings(env);
    const pf = createPf({ settings, timeoutMs: pfTimeoutMs, fetchImpl: pfFetch, signal });
    const metadata = await pf.discover();
    assertActive();
    return realExchange(session, user, worker ? 'worker' : 'main', settings, metadata, pf, scopes[worker ? 'worker' : 'main'] || '', emit, assertActive);
  }
  return { signIn, exchange };
}
