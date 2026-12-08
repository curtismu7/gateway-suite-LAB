// A dependency-free port of pingfederate-LAB's mock token exchange. It speaks only the endpoints Console
// needs; the tests host it on loopback so the exact Real client and pi.flow branch are exercised.
import { createHash } from 'node:crypto';

export const unsignedJwt = (claims) => `${Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url')}.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.MOCK-SIGNATURE`;
const response = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

// Stub-only credentials demonstrate failures without creating or contacting a real IdP account.
export function createMockPf({ userToken = unsignedJwt, issuer = '', now = () => Math.floor(Date.now() / 1000), username = 'demo', password = 'stub-only', clientSecret = 'stub-secret', issueToken } = {}) {
  const flows = new Map();
  const codes = new Map();
  const tokens = new Map();
  const issued = [];
  const clients = new Set(['portal', 'main', 'main-exchange', 'worker', 'worker-exchange']);
  const issue = (claims) => {
    const complete = { iss: issuer, iat: now(), exp: now() + 300, ...claims };
    const raw = userToken(complete);
    tokens.set(raw, complete);
    const chosen = issueToken?.(complete, raw) || raw;
    if (chosen !== raw) {
      try { tokens.set(chosen, JSON.parse(Buffer.from(chosen.split('.')[1], 'base64url').toString('utf8'))); } catch { /* malformed stub tokens are rejected by the strict client token checks */ }
    }
    issued.push(chosen);
    return chosen;
  };
  const auth = (req, form) => {
    const basic = /^Basic (.+)$/.exec(req.headers.get('authorization') || '');
    const credentials = basic ? Buffer.from(basic[1], 'base64').toString().split(':').map(decodeURIComponent) : [form.get('client_id'), ''];
    const [id, secret] = credentials;
    return clients.has(id) && secret === clientSecret ? id : null;
  };
  async function fetchImpl(input) {
    const url = new URL(input.url);
    const req = input;
    if (url.pathname === '/.well-known/openid-configuration') {
      const origin = issuer.replace(/\/$/, '');
      return response(200, { issuer: origin, authorization_endpoint: `${origin}/as/authorization.oauth2`, token_endpoint: `${origin}/as/token.oauth2` });
    }
    if (url.pathname === '/as/authorization.oauth2') {
      if (url.searchParams.get('response_mode') !== 'pi.flow' || !clients.has(url.searchParams.get('client_id'))) return response(400, { error: 'invalid_request' });
      const id = 'mock-flow-123456'; flows.set(id, Object.fromEntries(url.searchParams));
      return response(200, { id, status: 'USERNAME_PASSWORD_REQUIRED', _links: { checkUsernamePassword: { href: 'flow' } } });
    }
    if (url.pathname.startsWith('/pf-ws/authn/flows/')) {
      const flow = flows.get(url.pathname.split('/').pop());
      if (!flow || req.method !== 'POST') return response(404, { error: 'flow_gone' });
      const body = await req.json();
      if (body.username !== username || body.password !== password) return response(400, { error: 'CREDENTIAL_VALIDATION_FAILED' });
      const code = 'stub-code'; codes.set(code, flow);
      return response(200, { id: 'mock-flow-123456', status: 'COMPLETED', authorizeResponse: { code, state: flow.state } });
    }
    if (url.pathname !== '/as/token.oauth2') return response(404, { error: 'not_found' });
    const form = new URLSearchParams(await req.text());
    const client = auth(req, form); if (!client) return response(401, { error: 'invalid_client' });
    const grant = form.get('grant_type');
    if (grant === 'authorization_code') {
      if (client !== 'portal') return response(401, { error: 'invalid_client' });
      const flow = codes.get(form.get('code')); codes.delete(form.get('code'));
      const challenge = form.get('code_verifier') ? createHash('sha256').update(form.get('code_verifier')).digest('base64url') : '';
      if (!flow || flow.client_id !== client || form.get('redirect_uri') !== flow.redirect_uri || challenge !== flow.code_challenge) return response(400, { error: 'invalid_grant' });
      const raw = issue({ sub: 'demo.user', client_id: client, scope: 'openid profile' });
      return response(200, { access_token: raw, token_type: 'Bearer', expires_in: 300 });
    }
    if (grant === 'client_credentials') return response(200, { access_token: issue({ sub: client, client_id: client, scope: form.get('scope') || '' }), token_type: 'Bearer', expires_in: 300 });
    if (grant === 'urn:ietf:params:oauth:grant-type:token-exchange') {
      const actor = tokens.get(form.get('actor_token'));
      const subject = tokens.get(form.get('subject_token'));
      if (!actor || !subject || !form.get('subject_token_type') || !form.get('actor_token_type')) return response(400, { error: 'invalid_request' });
      const act = { sub: actor.sub, ...(subject.act ? { act: subject.act } : {}) };
      const raw = issue({ sub: subject.sub, client_id: client, act, scope: form.get('scope') || '' });
      return response(200, { access_token: raw, token_type: 'Bearer', expires_in: 300 });
    }
    return response(400, { error: 'unsupported_grant_type' });
  }
  return { fetchImpl, issued };
}
