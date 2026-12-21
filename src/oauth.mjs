import crypto from 'node:crypto';
import fs from 'node:fs';
import express from 'express';
import { renderConsentPage } from './consent-page.mjs';

function randToken(n = 32) {
  return crypto.randomBytes(n).toString('base64url');
}

function sha256b64url(s) {
  return crypto.createHash('sha256').update(s).digest('base64url');
}

function tokenFingerprint(t) {
  return crypto.createHash('sha256').update(t).digest('hex').slice(0, 12);
}

function maskSecret(t) {
  const s = String(t || '');
  if (s.length <= 10) return '****';
  return `${s.slice(0, 4)}…${s.slice(-4)}`;
}

export function publicBase(req) {
  const xfProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim();
  const isLocalHost = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i.test(host);
  const proto = xfProto || (req.secure || !isLocalHost ? 'https' : 'http');
  return `${proto}://${host}`;
}

export function createOAuthManager({ config, log, onEvent }) {
  const emit = (kind, title, detail) => {
    if (typeof onEvent === 'function') onEvent({ kind, title, detail });
  };
  const authCodes = new Map(); // in-memory, short lived (5 min)
  let oauth = { clients: {}, access: {}, refresh: {} };
  let saveTimer = null;

  function load() {
    try {
      if (fs.existsSync(config.oauthFile)) {
        const loaded = JSON.parse(fs.readFileSync(config.oauthFile, 'utf8'));
        oauth = {
          clients: loaded.clients || {},
          access: loaded.access || {},
          refresh: loaded.refresh || {},
        };
      }
    } catch (e) {
      log(`[oauth] failed to load state: ${e?.message || e}`);
    }
  }
  load();

  function saveNow() {
    try {
      const tmp = `${config.oauthFile}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(oauth, null, 2), 'utf8');
      fs.renameSync(tmp, config.oauthFile);
    } catch (e) {
      log(`[oauth] failed to save state: ${e?.message || e}`);
    }
  }

  function scheduleSave() {
    if (saveTimer) return;
    saveTimer = setTimeout(() => {
      saveTimer = null;
      saveNow();
    }, 1000);
    if (saveTimer.unref) saveTimer.unref();
  }

  function pruneExpired() {
    const now = Date.now();
    let changed = false;
    for (const [k, v] of Object.entries(oauth.access)) {
      if (!v || v.exp < now) {
        delete oauth.access[k];
        changed = true;
      }
    }
    for (const [k, v] of Object.entries(oauth.refresh)) {
      if (!v || v.exp < now) {
        delete oauth.refresh[k];
        changed = true;
      }
    }
    for (const [k, v] of authCodes.entries()) {
      if (!v || v.exp < now) authCodes.delete(k);
    }
    if (changed) saveNow();
  }

  function issueTokens(clientId, rec) {
    const access = randToken(32);
    const refresh = randToken(32);
    const now = Date.now();
    oauth.access[access] = {
      client_id: clientId,
      scope: rec.scope || 'mcp',
      resource: rec.resource || '',
      created_at: now,
      last_used_at: now,
      exp: now + 3600 * 1000,
    };
    oauth.refresh[refresh] = {
      client_id: clientId,
      scope: rec.scope || 'mcp',
      resource: rec.resource || '',
      created_at: now,
      last_used_at: now,
      exp: now + 30 * 24 * 3600 * 1000,
    };
    pruneExpired();
    saveNow();
    return { access, refresh };
  }

  function isValidAccessToken(token) {
    const rec = oauth.access[token];
    if (!rec || rec.exp <= Date.now()) return false;
    rec.last_used_at = Date.now();
    scheduleSave();
    return true;
  }

  function getCounts() {
    pruneExpired();
    return {
      clients: Object.keys(oauth.clients).length,
      accessTokens: Object.keys(oauth.access).length,
      refreshTokens: Object.keys(oauth.refresh).length,
    };
  }

  function getAdminView() {
    pruneExpired();
    const accessCounts = {};
    const refreshCounts = {};

    const accessTokens = Object.entries(oauth.access)
      .map(([tok, v]) => {
        accessCounts[v.client_id] = (accessCounts[v.client_id] || 0) + 1;
        return {
          id: tokenFingerprint(tok),
          preview: maskSecret(tok),
          client_id: v.client_id,
          client_name: oauth.clients[v.client_id]?.client_name || '',
          scope: v.scope || 'mcp',
          exp: v.exp,
          last_used_at: v.last_used_at || v.created_at || null,
        };
      })
      .sort((a, b) => (b.exp || 0) - (a.exp || 0));

    const refreshTokens = Object.entries(oauth.refresh)
      .map(([tok, v]) => {
        refreshCounts[v.client_id] = (refreshCounts[v.client_id] || 0) + 1;
        return {
          id: tokenFingerprint(tok),
          preview: maskSecret(tok),
          client_id: v.client_id,
          client_name: oauth.clients[v.client_id]?.client_name || '',
          scope: v.scope || 'mcp',
          exp: v.exp,
          last_used_at: v.last_used_at || v.created_at || null,
        };
      })
      .sort((a, b) => (b.exp || 0) - (a.exp || 0));

    const clients = Object.values(oauth.clients)
      .map((c) => ({
        client_id: c.client_id,
        client_name: c.client_name || '',
        redirect_uris: c.redirect_uris || [],
        token_endpoint_auth_method: c.token_endpoint_auth_method || 'none',
        scope: c.scope || 'mcp',
        created_at: c.created_at || null,
        activeAccess: accessCounts[c.client_id] || 0,
        activeRefresh: refreshCounts[c.client_id] || 0,
      }))
      .sort((a, b) => (b.created_at || 0) - (a.created_at || 0));

    return { clients, accessTokens, refreshTokens };
  }

  function revokeClient(clientId) {
    if (!oauth.clients[clientId]) return { removedTokens: 0 };
    delete oauth.clients[clientId];
    let removedTokens = 0;
    for (const [k, v] of Object.entries(oauth.access)) {
      if (v.client_id === clientId) {
        delete oauth.access[k];
        removedTokens++;
      }
    }
    for (const [k, v] of Object.entries(oauth.refresh)) {
      if (v.client_id === clientId) {
        delete oauth.refresh[k];
        removedTokens++;
      }
    }
    saveNow();
    log(`[oauth] revoked client ${clientId} (${removedTokens} tokens removed)`);
    return { removedTokens };
  }

  function revokeTokenById(type, id) {
    const bucket = type === 'refresh' ? oauth.refresh : oauth.access;
    for (const key of Object.keys(bucket)) {
      if (tokenFingerprint(key) === id) {
        delete bucket[key];
        saveNow();
        log(`[oauth] revoked ${type} token ${id}`);
        return true;
      }
    }
    return false;
  }

  function revokeAllTokensOnly() {
    const removedTokens =
      Object.keys(oauth.access).length + Object.keys(oauth.refresh).length;
    oauth.access = {};
    oauth.refresh = {};
    authCodes.clear();
    saveNow();
    log(`[oauth] revoked all tokens (${removedTokens})`);
    return removedTokens;
  }

  function revokeAll() {
    const removedClients = Object.keys(oauth.clients).length;
    const removedTokens =
      Object.keys(oauth.access).length + Object.keys(oauth.refresh).length;
    oauth = { clients: {}, access: {}, refresh: {} };
    authCodes.clear();
    saveNow();
    log(`[oauth] revoked all clients (${removedClients}) and tokens (${removedTokens})`);
    return { removedClients, removedTokens };
  }

  function authParams(src) {
    const pick = (k, d = '') => (typeof src[k] === 'string' ? src[k] : d);
    return {
      response_type: pick('response_type'),
      client_id: pick('client_id'),
      redirect_uri: pick('redirect_uri'),
      code_challenge: pick('code_challenge'),
      code_challenge_method: pick('code_challenge_method'),
      state: pick('state'),
      scope: pick('scope', 'mcp'),
      resource: pick('resource'),
    };
  }

  function redirectWithError(res, redirect_uri, state, error, desc) {
    const u = new URL(redirect_uri);
    u.searchParams.set('error', error);
    if (desc) u.searchParams.set('error_description', desc);
    if (state) u.searchParams.set('state', state);
    res.redirect(302, u.toString());
  }

  function checkAuthorizeParams(p) {
    const client = p.client_id ? oauth.clients[p.client_id] : null;
    if (!client) {
      return {
        error: 'unknown_client',
        status: 400,
        text: '未知的 client_id，请从 Gemini 重新发起连接。',
      };
    }
    if (!p.redirect_uri || !client.redirect_uris.includes(p.redirect_uri)) {
      return {
        error: 'invalid_redirect_uri',
        status: 400,
        text: 'redirect_uri 未在客户端注册。',
      };
    }
    if (p.response_type !== 'code') {
      return {
        client,
        oauthError: 'unsupported_response_type',
        desc: 'only response_type=code',
      };
    }
    if (p.code_challenge_method !== 'S256' || !p.code_challenge) {
      return {
        client,
        oauthError: 'invalid_request',
        desc: 'PKCE with S256 is required',
      };
    }
    return { client };
  }

  function clientAuth(req, b) {
    let id = b.client_id;
    let secret = b.client_secret;
    const h = req.headers.authorization || '';
    if (/^Basic\s+/i.test(h)) {
      const raw = Buffer.from(h.replace(/^Basic\s+/i, ''), 'base64').toString('utf8');
      const i = raw.indexOf(':');
      if (i >= 0) {
        id = decodeURIComponent(raw.slice(0, i));
        secret = decodeURIComponent(raw.slice(i + 1));
      }
    }
    const client = id ? oauth.clients[id] : null;
    if (!client) return { error: 'invalid_client' };
    if (client.client_secret) {
      const a = Buffer.from(secret || '');
      const c = Buffer.from(client.client_secret);
      if (a.length !== c.length || !crypto.timingSafeEqual(a, c)) {
        return { error: 'invalid_client' };
      }
    }
    return { client };
  }

  function mountRoutes(app) {
    const protectedResourceMetadata = (req, res) => {
      const base = publicBase(req);
      const m = /^\/\.well-known\/oauth-protected-resource(\/t\/[^/?#]+\/mcp)/i.exec(req.originalUrl || req.url || '');
      const resourcePath = m ? m[1] : '/mcp';
      res.json({
        resource: `${base}${resourcePath}`,
        authorization_servers: [base],
        scopes_supported: ['mcp'],
        bearer_methods_supported: ['header'],
      });
    };
    app.get(
      ['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp'],
      protectedResourceMetadata
    );
    app.get('/.well-known/oauth-protected-resource/*splat', protectedResourceMetadata);

    const asMetadata = (req, res) => {
      const base = publicBase(req);
      res.json({
        issuer: base,
        authorization_endpoint: `${base}/authorize`,
        token_endpoint: `${base}/token`,
        registration_endpoint: `${base}/register`,
        revocation_endpoint: `${base}/revoke`,
        response_types_supported: ['code'],
        grant_types_supported: ['authorization_code', 'refresh_token'],
        token_endpoint_auth_methods_supported: ['none', 'client_secret_post', 'client_secret_basic'],
        revocation_endpoint_auth_methods_supported: ['none', 'client_secret_post', 'client_secret_basic'],
        code_challenge_methods_supported: ['S256'],
        scopes_supported: ['mcp'],
        authorization_response_iss_parameter_supported: true,
      });
    };
    app.get(
      [
        '/.well-known/oauth-authorization-server',
        '/.well-known/oauth-authorization-server/mcp',
        '/.well-known/oauth-authorization-server/*splat',
        '/.well-known/openid-configuration',
        '/.well-known/openid-configuration/mcp',
        '/.well-known/openid-configuration/*splat',
      ],
      asMetadata
    );

    // RFC 7591 dynamic client registration
    app.post('/register', (req, res) => {
      const b = req.body || {};
      const redirectUris = Array.isArray(b.redirect_uris)
        ? b.redirect_uris.filter((x) => typeof x === 'string' && /^https?:\/\//i.test(x))
        : [];
      if (!redirectUris.length) {
        return res
          .status(400)
          .json({ error: 'invalid_redirect_uri', error_description: 'redirect_uris is required' });
      }
      const authMethod = ['none', 'client_secret_post', 'client_secret_basic'].includes(
        b.token_endpoint_auth_method
      )
        ? b.token_endpoint_auth_method
        : 'none';
      const client_id = 'cli_' + randToken(12);
      const client_secret = authMethod === 'none' ? undefined : 'sec_' + randToken(24);
      const rec = {
        client_id,
        client_secret,
        client_name: typeof b.client_name === 'string' ? b.client_name.slice(0, 200) : '',
        redirect_uris: redirectUris,
        token_endpoint_auth_method: authMethod,
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        scope: typeof b.scope === 'string' ? b.scope.slice(0, 200) : 'mcp',
        created_at: Date.now(),
      };
      oauth.clients[client_id] = rec;
      saveNow();
      log(`oauth register ${client_id} ${rec.client_name || '(unnamed)'} ${redirectUris.join(',')}`);
      emit('auth', `新客户端注册：${rec.client_name || '未命名客户端'}`, client_id);
      const out = {
        client_id,
        client_id_issued_at: Math.floor(Date.now() / 1000),
        redirect_uris: redirectUris,
        client_name: rec.client_name,
        token_endpoint_auth_method: authMethod,
        grant_types: rec.grant_types,
        response_types: rec.response_types,
        scope: rec.scope,
      };
      if (client_secret) {
        out.client_secret = client_secret;
        out.client_secret_expires_at = 0;
      }
      res.status(201).json(out);
    });

    app.get('/authorize', (req, res) => {
      const p = authParams(req.query);
      const v = checkAuthorizeParams(p);
      if (v.text) return res.status(v.status).type('text/plain').send(v.text);
      if (v.oauthError) return redirectWithError(res, p.redirect_uri, p.state, v.oauthError, v.desc);
      res.type('html').send(
        renderConsentPage({
          params: p,
          client: v.client,
          error: null,
          root: config.root,
          allowWrite: config.allowWrite,
          tokenFile: config.tokenFile,
        })
      );
    });

    app.post('/authorize', express.urlencoded({ extended: false, limit: '32kb' }), (req, res) => {
      const src = req.body || {};
      const p = authParams(src);
      const v = checkAuthorizeParams(p);
      if (v.text) return res.status(v.status).type('text/plain').send(v.text);
      if (v.oauthError) return redirectWithError(res, p.redirect_uri, p.state, v.oauthError, v.desc);

      const given = Buffer.from(typeof src.passcode === 'string' ? src.passcode.trim() : '');
      const expected = Buffer.from(config.token);
      const ok = given.length === expected.length && crypto.timingSafeEqual(given, expected);
      if (!ok) {
        log('oauth authorize: wrong passcode');
        return res.status(401).type('html').send(
          renderConsentPage({
            params: p,
            client: v.client,
            error: '口令不正确，请再试一次。',
            root: config.root,
            allowWrite: config.allowWrite,
            tokenFile: config.tokenFile,
          })
        );
      }

      const code = randToken(24);
      authCodes.set(code, {
        client_id: p.client_id,
        redirect_uri: p.redirect_uri,
        code_challenge: p.code_challenge,
        scope: p.scope || 'mcp',
        resource: p.resource,
        exp: Date.now() + 5 * 60 * 1000,
      });
      log(`oauth authorize: code issued for ${p.client_id}`);
      const u = new URL(p.redirect_uri);
      u.searchParams.set('code', code);
      if (p.state) u.searchParams.set('state', p.state);
      u.searchParams.set('iss', publicBase(req));
      res.redirect(302, u.toString());
    });

    app.post('/token', express.urlencoded({ extended: false, limit: '32kb' }), (req, res) => {
      const b = req.body || {};
      const { client, error } = clientAuth(req, b);
      if (error) return res.status(401).json({ error });
      const grant = b.grant_type;
      if (grant === 'authorization_code') {
        const rec = authCodes.get(b.code);
        if (!rec || rec.exp < Date.now() || rec.client_id !== client.client_id) {
          return res.status(400).json({ error: 'invalid_grant' });
        }
        if ((b.redirect_uri || '') !== rec.redirect_uri) {
          return res
            .status(400)
            .json({ error: 'invalid_grant', error_description: 'redirect_uri mismatch' });
        }
        if (sha256b64url(b.code_verifier || '') !== rec.code_challenge) {
          return res
            .status(400)
            .json({ error: 'invalid_grant', error_description: 'code_verifier mismatch' });
        }
        authCodes.delete(b.code);
        const { access, refresh } = issueTokens(client.client_id, rec);
        log(`oauth token issued for ${client.client_id}`);
        emit('auth', `Gemini 授权成功（${client.client_name || 'OAuth 客户端'}）`, '已签发访问令牌与刷新令牌');
        return res.json({
          access_token: access,
          token_type: 'Bearer',
          expires_in: 3600,
          refresh_token: refresh,
          scope: rec.scope || 'mcp',
        });
      }
      if (grant === 'refresh_token') {
        const rec = oauth.refresh[b.refresh_token];
        if (!rec || rec.exp < Date.now() || rec.client_id !== client.client_id) {
          return res.status(400).json({ error: 'invalid_grant' });
        }
        delete oauth.refresh[b.refresh_token];
        const { access, refresh } = issueTokens(client.client_id, rec);
        log(`oauth refresh for ${client.client_id}`);
        emit('auth', `令牌自动续期（${client.client_name || 'OAuth 客户端'}）`, '会话保持在线');
        return res.json({
          access_token: access,
          token_type: 'Bearer',
          expires_in: 3600,
          refresh_token: refresh,
          scope: rec.scope || 'mcp',
        });
      }
      res.status(400).json({ error: 'unsupported_grant_type' });
    });

    app.post('/revoke', express.urlencoded({ extended: false, limit: '16kb' }), (req, res) => {
      const t = req.body?.token;
      if (t) {
        delete oauth.access[t];
        delete oauth.refresh[t];
        saveNow();
      }
      res.json({ ok: true });
    });
  }

  return {
    mountRoutes,
    isValidAccessToken,
    getCounts,
    getAdminView,
    revokeClient,
    revokeTokenById,
    revokeAllTokensOnly,
    revokeAll,
  };
}
