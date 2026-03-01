/**
 * GitHub App Webhook Worker
 * Cloudflare Workers + Hono
 * 
 * PRがオープンされたら「レビューします！」とコメントする
 */

import { Hono } from 'hono';

const app = new Hono();

// Environment bindings (set via wrangler secret)
// GITHUB_APP_ID - App ID
// GITHUB_APP_PRIVATE_KEY - PEM format private key
// WEBHOOK_SECRET - (optional) for signature verification

const COMMENT_MESSAGE = `## 🎋 レビューします！

ありがとうございます。確認いたしますね。

---
*このコメントは GitHub App によって自動送信されました*`;

// Simple logger
function log(level, message, data = null) {
  const timestamp = new Date().toISOString();
  console.log(`[${timestamp}] [${level}] ${message}`);
  if (data) {
    console.log(JSON.stringify(data, null, 2));
  }
}

// Base64URL encode
function base64UrlEncode(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

// Create JWT for GitHub App authentication
async function createJWT(appId, privateKeyPem) {
  const now = Math.floor(Date.now() / 1000);
  
  const header = { alg: 'RS256', typ: 'JWT' };
  const payload = {
    iat: now,
    exp: now + (10 * 60), // 10 minutes
    iss: appId
  };
  
  // Encode header and payload
  const encoder = new TextEncoder();
  const headerB64 = base64UrlEncode(encoder.encode(JSON.stringify(header)));
  const payloadB64 = base64UrlEncode(encoder.encode(JSON.stringify(payload)));
  const signingInput = `${headerB64}.${payloadB64}`;
  
  // Parse PEM private key
  const pemContents = privateKeyPem
    .replace(/-----BEGIN RSA PRIVATE KEY-----/g, '')
    .replace(/-----END RSA PRIVATE KEY-----/g, '')
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\s/g, '');
  
  const binaryKey = atob(pemContents);
  const keyBytes = new Uint8Array(binaryKey.length);
  for (let i = 0; i < binaryKey.length; i++) {
    keyBytes[i] = binaryKey.charCodeAt(i);
  }
  
  // Import private key
  const privateKey = await crypto.subtle.importKey(
    'pkcs8',
    keyBytes.buffer,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );
  
  // Sign
  const signature = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    privateKey,
    encoder.encode(signingInput)
  );
  
  const signatureB64 = base64UrlEncode(signature);
  return `${signingInput}.${signatureB64}`;
}

// Get installation access token
async function getInstallationToken(appId, privateKey, installationId) {
  const jwt = await createJWT(appId, privateKey);
  
  const response = await fetch(
    `https://api.github.com/app/installations/${installationId}/access_tokens`,
    {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${jwt}`,
        'Accept': 'application/vnd.github+json',
        'User-Agent': 'GitHub-App-Worker'
      }
    }
  );
  
  if (!response.ok) {
    throw new Error(`Failed to get installation token: ${response.status}`);
  }
  
  const data = await response.json();
  return data.token;
}

// Post comment to PR
async function postComment(owner, repo, issueNumber, token) {
  const response = await fetch(
    `https://api.github.com/repos/${owner}/${repo}/issues/${issueNumber}/comments`,
    {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Accept': 'application/vnd.github+json',
        'User-Agent': 'GitHub-App-Worker',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ body: COMMENT_MESSAGE })
    }
  );
  
  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Failed to post comment: ${response.status} - ${error}`);
  }
  
  return await response.json();
}

// Health check
app.get('/', (c) => {
  return c.json({ 
    status: 'ok', 
    message: 'GitHub App webhook worker is running',
    appId: c.env.GITHUB_APP_ID || 'not-configured',
    features: ['pr-comment-on-open']
  });
});

// Webhook endpoint
app.post('/webhook', async (c) => {
  const event = c.req.header('x-github-event');
  const delivery = c.req.header('x-github-delivery');
  
  const body = await c.req.text();
  let payload;
  
  try {
    payload = JSON.parse(body);
  } catch (e) {
    log('ERROR', 'Invalid JSON payload');
    return c.text('Invalid JSON', 400);
  }
  
  log('INFO', `Received webhook`, { event, delivery });
  
  try {
    if (event === 'pull_request') {
      await handlePullRequest(payload, c.env);
    } else {
      log('INFO', `Unhandled event type: ${event}`);
    }
    
    return c.text('OK', 200);
  } catch (error) {
    log('ERROR', 'Error processing webhook', { error: error.message });
    return c.text('Internal Server Error', 500);
  }
});

// Handle pull request events
async function handlePullRequest(payload, env) {
  const { action, pull_request, repository, sender, installation } = payload;
  
  log('INFO', 'Pull request event received', {
    action,
    repo: repository.full_name,
    prNumber: pull_request.number,
    prTitle: pull_request.title,
    sender: sender.login
  });
  
  // Only comment on newly opened PRs
  if (action !== 'opened') {
    log('INFO', `Ignoring action: ${action}`);
    return;
  }
  
  // Check if we have the required environment variables
  if (!env.GITHUB_APP_ID || !env.GITHUB_APP_PRIVATE_KEY) {
    log('ERROR', 'Missing GITHUB_APP_ID or GITHUB_APP_PRIVATE_KEY');
    return;
  }
  
  if (!installation) {
    log('ERROR', 'No installation info in payload');
    return;
  }
  
  try {
    // Get installation token
    const token = await getInstallationToken(
      env.GITHUB_APP_ID,
      env.GITHUB_APP_PRIVATE_KEY,
      installation.id
    );
    
    log('INFO', 'Got installation token');
    
    // Post comment
    const [owner, repo] = repository.full_name.split('/');
    await postComment(owner, repo, pull_request.number, token);
    
    log('INFO', 'Comment posted successfully', {
      repo: repository.full_name,
      pr: pull_request.number
    });
  } catch (error) {
    log('ERROR', 'Failed to post comment', { error: error.message });
    throw error;
  }
}

export default app;
