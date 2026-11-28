import http from 'node:http';
import { readFile, writeFile, chmod } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const CONFIG_PATH = path.join(ROOT, '.roundtable-config.json');
const PORT = Number(process.env.PORT || 8765);
const DEFAULTS = {
  baseUrl: process.env.AI_BASE_URL || 'https://api.deepseek.com/v1',
  model: process.env.AI_MODEL || 'deepseek-chat',
  apiKey: process.env.AI_API_KEY || process.env.DEEPSEEK_API_KEY || ''
};
let config = { ...DEFAULTS };

try {
  const saved = JSON.parse(await readFile(CONFIG_PATH, 'utf8'));
  config = { ...config, ...saved };
} catch {}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.md': 'text/plain; charset=utf-8'
};

function sendJson(response, status, data) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  });
  response.end(JSON.stringify(data));
}

async function readJson(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 1024 * 1024) throw new Error('要求內容太大');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

function publicConfig() {
  return {
    configured: Boolean(config.apiKey),
    baseUrl: config.baseUrl,
    model: config.model
  };
}

function sameLocalOrigin(request) {
  const origin = request.headers.origin;
  if (!origin) return true;
  try {
    const parsed = new URL(origin);
    const localHost = parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost';
    return localHost && parsed.host === request.headers.host;
  } catch { return false; }
}

async function saveConfig(nextConfig) {
  config = nextConfig;
  await writeFile(CONFIG_PATH, JSON.stringify(config, null, 2), { mode: 0o600 });
  await chmod(CONFIG_PATH, 0o600);
}

function endpointUrl() {
  const base = config.baseUrl.replace(/\/+$/, '');
  return base.endsWith('/chat/completions') ? base : `${base}/chat/completions`;
}

function roleInstructions(agent) {
  const profiles = {
    strategist: '你是策略師沐沐。先釐清目標、對象和成功指標，提出可執行方向。',
    challenger: '你是挑戰者以安。檢查假設、代價、反例和可能副作用，保持建設性。',
    researcher: '你是研究員 Nori。指出需要哪些證據、基準或使用者資料，區分已知與未知。',
    synthesizer: '你是整理師 Atlas。承接前面的觀點，整理共識、分歧和清楚的下一步。'
  };
  const profile = profiles[agent.id] || `你是${agent.name}，你的角色是${agent.role}。`;
  return `${profile}\n請使用繁體中文簡潔回答（約 70 至 130 字），直接對討論內容提出一個有用貢獻。閱讀前文並承接其他角色，不要虛構外部查證或聲稱已執行動作。`;
}

async function complete(messages, { maxTokens = 700 } = {}) {
  if (!config.apiKey) throw new Error('還沒有設定 API 金鑰，請先在「連接模型」中完成設定。');
  const response = await fetch(endpointUrl(), {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${config.apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      model: config.model,
      messages,
      temperature: 0.7,
      max_tokens: maxTokens,
      stream: false
    }),
    signal: AbortSignal.timeout(90000)
  });

  const raw = await response.text();
  let data;
  try { data = JSON.parse(raw); } catch { data = {}; }
  if (!response.ok) {
    const detail = typeof data?.error?.message === 'string' ? data.error.message : `服務回覆 ${response.status}`;
    throw new Error(`模型服務錯誤：${detail.slice(0, 350)}`);
  }
  const content = data?.choices?.[0]?.message?.content;
  const text = Array.isArray(content)
    ? content.map(part => typeof part?.text === 'string' ? part.text : '').join('')
    : content;
  if (typeof text !== 'string' || !text.trim()) throw new Error('模型沒有傳回文字，請確認模型名稱和服務設定。');
  return text.trim();
}

async function api(request, response, pathname) {
  try {
    if (request.method !== 'GET' && !sameLocalOrigin(request)) {
      return sendJson(response, 403, { error: '只接受這台電腦上的本機請求。' });
    }
    if (request.method === 'GET' && pathname === '/api/status') {
      return sendJson(response, 200, publicConfig());
    }

    if (request.method === 'POST' && pathname === '/api/settings') {
      const input = await readJson(request);
      const baseUrl = String(input.baseUrl || '').trim().replace(/\/+$/, '');
      const model = String(input.model || '').trim();
      const apiKey = String(input.apiKey || '').trim() || config.apiKey;
      if (!baseUrl || !model) return sendJson(response, 400, { error: '請填入 API 網址和模型名稱。' });
      let parsedUrl;
      try { parsedUrl = new URL(baseUrl); } catch { return sendJson(response, 400, { error: 'API 網址格式不正確。' }); }
      if (!['http:', 'https:'].includes(parsedUrl.protocol)) return sendJson(response, 400, { error: 'API 網址必須使用 http 或 https。' });
      if (!apiKey) return sendJson(response, 400, { error: '請填入服務提供的 API 金鑰。' });
      await saveConfig({ baseUrl, model, apiKey });
      return sendJson(response, 200, publicConfig());
    }

    if (request.method === 'DELETE' && pathname === '/api/settings') {
      await saveConfig({
        baseUrl: process.env.AI_BASE_URL || 'https://api.deepseek.com/v1',
        model: process.env.AI_MODEL || 'deepseek-chat',
        apiKey: ''
      });
      return sendJson(response, 200, publicConfig());
    }

    if (request.method === 'POST' && pathname === '/api/test') {
      const text = await complete([
        { role: 'system', content: '請使用繁體中文簡短回覆。' },
        { role: 'user', content: '這是連線測試，請只回覆「連線成功」。' }
      ], { maxTokens: 32 });
      return sendJson(response, 200, { ok: true, model: config.model, text });
    }

    if (request.method === 'POST' && pathname === '/api/chat') {
      const input = await readJson(request);
      const agent = input.agent || {};
      if (!agent.name || !agent.role || typeof input.prompt !== 'string') {
        return sendJson(response, 400, { error: '討論資料不完整。' });
      }
      const history = Array.isArray(input.history) ? input.history.slice(-20) : [];
      const messages = [{ role: 'system', content: roleInstructions(agent) }];
      for (const entry of history) {
        if ((entry.role === 'user' || entry.role === 'assistant') && typeof entry.content === 'string') {
          messages.push({ role: entry.role, content: entry.content.slice(0, 6000) });
        }
      }
      messages.push({ role: 'user', content: input.prompt.slice(0, 4000) });
      const text = await complete(messages);
      return sendJson(response, 200, { text, model: config.model });
    }

    return sendJson(response, 404, { error: '找不到這個服務。' });
  } catch (error) {
    const status = error?.name === 'TimeoutError' ? 504 : 502;
    return sendJson(response, status, { error: error?.message || '連線模型時發生錯誤。' });
  }
}

async function serveStatic(request, response, pathname) {
  let decoded;
  try { decoded = decodeURIComponent(pathname); } catch { response.writeHead(400).end('Bad request'); return; }
  const relative = decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, '');
  const resolved = path.resolve(ROOT, relative);
  if (!resolved.startsWith(`${ROOT}${path.sep}`) || path.basename(resolved).startsWith('.')) {
    response.writeHead(404).end('Not found'); return;
  }
  try {
    const content = await readFile(resolved);
    response.writeHead(200, {
      'Content-Type': MIME_TYPES[path.extname(resolved)] || 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': path.basename(resolved) === 'index.html' ? 'no-cache' : 'public, max-age=3600'
    });
    response.end(content);
  } catch {
    response.writeHead(404).end('Not found');
  }
}

const server = http.createServer((request, response) => {
  const url = new URL(request.url || '/', 'http://127.0.0.1');
  if (url.pathname.startsWith('/api/')) {
    void api(request, response, url.pathname);
  } else {
    void serveStatic(request, response, url.pathname);
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`議流已在 http://127.0.0.1:${PORT} 啟動`);
});
