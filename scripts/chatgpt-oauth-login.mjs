#!/usr/bin/env node
/**
 * LexiScene — 1-Time ChatGPT Subscription OAuth Helper (Method A)
 *
 * Uses OpenAI's official Sign in with ChatGPT dynamic local registration
 * (`client_id=dynamic_agent_client` + loopback `http://127.0.0.1:1455/auth/callback`).
 *
 * Run once on your PC:
 *   npm run chatgpt-login
 *
 * Then copy the printed JSON token bundle and paste it into:
 *   LexiScene app -> 설정 -> ChatGPT 구독 토큰 붙여넣기
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { exec } from 'node:child_process';

const PORT = 1455;
const REDIRECT_URI = `http://127.0.0.1:${PORT}/auth/callback`;
const OIDC_ISSUER = 'https://auth.openai.com';
const RESOURCE = 'https://api.openai.com/v1';
const SCOPES = [
  'openid',
  'profile',
  'email',
  'offline_access',
  'resource.invoke',
  'chatgpt.tokens.use.direct',
].join(' ');

function base64Url(buffer) {
  return buffer
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function openBrowser(url) {
  const platform = process.platform;
  const cmd =
    platform === 'win32'
      ? `start "" "${url}"`
      : platform === 'darwin'
        ? `open "${url}"`
        : `xdg-open "${url}"`;
  exec(cmd, () => {
    // Ignore errors; URL is also printed in terminal
  });
}

async function discoverEndpoints() {
  try {
    const res = await fetch(`${OIDC_ISSUER}/.well-known/openid-configuration`);
    if (res.ok) {
      const doc = await res.json();
      if (doc.authorization_endpoint && doc.token_endpoint) {
        return {
          authorizationEndpoint: doc.authorization_endpoint,
          tokenEndpoint: doc.token_endpoint,
        };
      }
    }
  } catch {
    // Fallback below
  }
  return {
    authorizationEndpoint: 'https://auth.openai.com/api/accounts/authorize',
    tokenEndpoint: 'https://auth.openai.com/api/accounts/oauth/token',
  };
}

function getOrCreateHostId() {
  const hostIdPath = path.join(os.homedir(), '.lexiscene-openai-host-id');
  try {
    const existing = fs.readFileSync(hostIdPath, 'utf8').trim();
    if (existing.startsWith('urn:uuid:')) return existing;
  } catch {
    // Not created yet
  }
  const fresh = `urn:uuid:${crypto.randomUUID()}`;
  try {
    fs.writeFileSync(hostIdPath, fresh, 'utf8');
  } catch {
    // Non-fatal
  }
  return fresh;
}

async function main() {
  const { authorizationEndpoint, tokenEndpoint } = await discoverEndpoints();

  const codeVerifier = base64Url(crypto.randomBytes(32));
  const codeChallenge = base64Url(crypto.createHash('sha256').update(codeVerifier).digest());
  const state = base64Url(crypto.randomBytes(16));
  const nonce = base64Url(crypto.randomBytes(16));
  const hostId = getOrCreateHostId();

  const authParams = new URLSearchParams({
    response_type: 'code',
    client_id: 'dynamic_agent_client',
    redirect_uri: REDIRECT_URI,
    scope: SCOPES,
    resource: RESOURCE,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
    state,
    nonce,
    ext_agent_host_id: hostId,
    agent_name_hint: 'LexiScene',
  });

  const authUrl = `${authorizationEndpoint}?${authParams.toString()}`;

  const server = http.createServer(async (req, res) => {
    try {
      const reqUrl = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);
      if (reqUrl.pathname !== '/auth/callback') {
        res.writeHead(404);
        res.end('Not found');
        return;
      }

      const error = reqUrl.searchParams.get('error');
      const errorDesc = reqUrl.searchParams.get('error_description');
      if (error) {
        res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<h2>ChatGPT 로그인 실패</h2><p>${error}: ${errorDesc || ''}</p>`);
        console.error(`\n[오류] ${error}: ${errorDesc || ''}`);
        server.close();
        process.exit(1);
      }

      const returnedState = reqUrl.searchParams.get('state');
      const code = reqUrl.searchParams.get('code');
      const issuedClientId =
        reqUrl.searchParams.get('client_id') || 'dynamic_agent_client';

      if (!code || returnedState !== state) {
        res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end('<h2>Invalid state or missing code</h2>');
        return;
      }

      const tokenBody = new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: issuedClientId,
        code,
        redirect_uri: REDIRECT_URI,
        code_verifier: codeVerifier,
        resource: RESOURCE,
      });

      const tokenRes = await fetch(tokenEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: tokenBody.toString(),
      });

      const tokenRaw = await tokenRes.text();
      if (!tokenRes.ok) {
        res.writeHead(500, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<h2>토큰 교환 실패 (${tokenRes.status})</h2><pre>${tokenRaw}</pre>`);
        console.error(`\n[토큰 교환 실패 ${tokenRes.status}]\n${tokenRaw}`);
        server.close();
        process.exit(1);
      }

      const tokenJson = JSON.parse(tokenRaw);
      const bundle = {
        accessToken: tokenJson.access_token || '',
        refreshToken: tokenJson.refresh_token || '',
        expiresInSec: Number(tokenJson.expires_in) || 3600,
        scope: tokenJson.scope || '',
        clientId: tokenJson.client_id || issuedClientId,
      };
      const bundleString = JSON.stringify(bundle);

      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html>
<html lang="ko">
<head><meta charset="utf-8"><title>LexiScene ChatGPT 연결 완료</title></head>
<body style="font-family:system-ui,sans-serif;max-width:680px;margin:40px auto;padding:20px;line-height:1.6;">
  <h2>LexiScene ChatGPT 구독 토큰 발급 완료!</h2>
  <p>아래 JSON을 복사해 모바일 LexiScene 앱의 <b>설정 &gt; ChatGPT 구독 토큰 붙여넣기</b> 칸에 넣어주세요.</p>
  <textarea id="tok" style="width:100%;height:160px;font-family:monospace;font-size:12px;padding:10px;">${bundleString}</textarea>
  <button onclick="navigator.clipboard.writeText(document.getElementById('tok').value);this.textContent='복사됨!';"
          style="margin-top:12px;padding:10px 18px;font-size:14px;font-weight:700;background:#3B5BDB;color:#fff;border:none;border-radius:8px;cursor:pointer;">
    토큰 JSON 복사하기
  </button>
</body>
</html>`);

      console.log('\n============================================================');
      console.log('✅ ChatGPT 구독 OAuth 토큰 발급 완료!');
      console.log('아래 한 줄 JSON 전체를 LexiScene 앱 설정에 붙여넣으세요:\n');
      console.log(bundleString);
      console.log('\n============================================================\n');

      setTimeout(() => {
        server.close();
        process.exit(0);
      }, 500);
    } catch (err) {
      res.writeHead(500);
      res.end(String(err));
      console.error(err);
      server.close();
      process.exit(1);
    }
  });

  server.listen(PORT, '127.0.0.1', () => {
    console.log('\n🔐 LexiScene ChatGPT 구독 1회 로그인 도우미를 시작했습니다.');
    console.log(`콜백 대기 중: ${REDIRECT_URI}`);
    console.log('\n브라우저가 자동으로 열리지 않으면 아래 링크를 직접 열어주세요:\n');
    console.log(authUrl + '\n');
    openBrowser(authUrl);
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
