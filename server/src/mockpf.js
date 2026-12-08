// A dependency-free port of pingfederate-LAB's mock token exchange. It speaks only the endpoints Console
// needs; the tests host it on loopback so the exact Real client and pi.flow branch are exercised.
export const unsignedJwt = (claims) => `${Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url')}.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.MOCK-SIGNATURE`;
const response = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

export function createMockPf({ userToken = unsignedJwt, issuer = '', now = () => Math.floor(Date.now() / 1000) } = {}) {
  const flows = new Map();
  const tokens = new Map();
  const clients = new Set(['portal', 'main', 'main-exchange', 'worker', 'worker-exchange']);
  const issue = (claims) => { const raw = userToken({ iss: issuer, iat: now(), exp: now() + 300, ...claims }); tokens.set(raw, claims); return raw; };
  const auth = (req, form) => {
    const basic = /^Basic (.+)$/.exec(req.headers.get('authorization') || '');
    const id = basic ? decodeURIComponent(Buffer.from(basic[1], 'base64').toString().split(':')[0]) : form.get('client_id');
    return clients.has(id) ? id : null;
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
      if (!body.username || !body.password) return response(400, { error: 'CREDENTIAL_VALIDATION_FAILED' });
      return response(200, { id: 'mock-flow-123456', status: 'COMPLETED', authorizeResponse: { code: 'stub-code', state: flow.state } });
    }
    if (url.pathname !== '/as/token.oauth2') return response(404, { error: 'not_found' });
    const form = new URLSearchParams(await req.text());
    const client = auth(req, form); if (!client) return response(401, { error: 'invalid_client' });
    const grant = form.get('grant_type');
    if (grant === 'authorization_code') {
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
  return { fetchImpl };
}
