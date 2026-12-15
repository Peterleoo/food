type D1PreparedStatement = {
  bind: (...values: unknown[]) => D1PreparedStatement;
  first: <T>() => Promise<T | null>;
  run: () => Promise<unknown>;
};

type D1Database = {
  prepare: (query: string) => D1PreparedStatement;
};

export interface Env {
  DB: D1Database;
  ALLOWED_ORIGIN?: string;
  AI_API_KEY?: string;
  AI_BASE_URL?: string;
  AI_MODEL?: string;
}

const MAX_BACKUP_BYTES = 900 * 1024; // Keep safely below Cloudflare D1 1MB row limit
const MODEL_CACHE_TTL_MS = 3 * 60 * 1000;
const NON_CHAT_MODEL_PATTERN = /(embedding|embed|tts|whisper|audio|speech|transcribe|dall-e|image|imagen|midjourney|flux|video|suno|ocr|rerank|moderation|realtime|live)/i;

let cachedModelsData: { cacheKey: string; models: string[]; recommended: string; fetchedAt: number } | null = null;

function corsHeaders(env: Env, request: Request) {
  const origin = request.headers.get('Origin') || '';
  const allowedOrigin = env.ALLOWED_ORIGIN || '*';
  return {
    'Access-Control-Allow-Origin': allowedOrigin === '*' ? '*' : (origin === allowedOrigin ? origin : allowedOrigin),
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    'Access-Control-Max-Age': '86400'
  };
}

function json(data: unknown, env: Env, request: Request, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...corsHeaders(env, request),
      'Content-Type': 'application/json;charset=utf-8'
    }
  });
}

function isValidSyncId(value: unknown) {
  return typeof value === 'string' && /^MEAL-[A-Z0-9-]{16,40}$/.test(value);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, { headers: corsHeaders(env, request) });
    }

    const url = new URL(request.url);

    if (request.method === 'GET' && url.pathname === '/api/ai/models') {
      return handleAiModels(request, env, url.searchParams.get('refresh') === '1');
    }

    if (request.method === 'POST' && url.pathname === '/api/ai') {
      return handleAi(request, env);
    }

    if (request.method === 'GET' && url.pathname === '/api/sync/health') {
      return json({ ok: true }, env, request);
    }

    if (request.method === 'GET' && url.pathname.startsWith('/api/sync/pull/')) {
      const syncId = decodeURIComponent(url.pathname.replace('/api/sync/pull/', '')).trim().toUpperCase();
      if (!isValidSyncId(syncId)) return json({ error: 'Invalid restore code' }, env, request, 400);

      const backup = await env.DB.prepare(
        'SELECT data_json, updated_at FROM backups WHERE sync_id = ?'
      ).bind(syncId).first<{ data_json: string; updated_at: string }>();

      if (!backup) return json({ data: null, updatedAt: null }, env, request);
      return json({ data: JSON.parse(backup.data_json), updatedAt: backup.updated_at }, env, request);
    }

    if (request.method === 'POST' && url.pathname === '/api/sync/push') {
      const rawText = await request.text();
      if (new TextEncoder().encode(rawText).byteLength > MAX_BACKUP_BYTES) {
        return json({ error: 'Backup payload exceeds 900KB limit' }, env, request, 413);
      }

      let body: { syncId?: string; data?: unknown } | null = null;
      try {
        body = JSON.parse(rawText);
      } catch {
        return json({ error: 'Invalid JSON payload' }, env, request, 400);
      }

      const syncId = body?.syncId?.trim().toUpperCase();
      if (!isValidSyncId(syncId)) return json({ error: 'Invalid restore code' }, env, request, 400);
      if (!body?.data || typeof body.data !== 'object') return json({ error: 'Invalid backup data' }, env, request, 400);

      const serialized = JSON.stringify(body.data);
      if (new TextEncoder().encode(serialized).byteLength > MAX_BACKUP_BYTES) {
        return json({ error: 'Backup data exceeds 900KB limit' }, env, request, 413);
      }

      const updatedAt = new Date().toISOString();
      await env.DB.prepare(`
        INSERT INTO backups (sync_id, data_json, updated_at)
        VALUES (?, ?, ?)
        ON CONFLICT(sync_id) DO UPDATE SET
          data_json = excluded.data_json,
          updated_at = excluded.updated_at
      `).bind(syncId, serialized, updatedAt).run();

      return json({ ok: true, updatedAt }, env, request);
    }

    return json({ error: 'Not found' }, env, request, 404);
  }
};

function resolveAiBaseUrl(configuredUrl?: string): string | null {
  const raw = configuredUrl?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) return null;
    return url.toString().replace(/\/+$/, '').replace(/\/(?:chat\/completions|responses|models)$/i, '');
  } catch {
    return null;
  }
}

function isUsableChatModel(id: string) {
  return Boolean(id) && !NON_CHAT_MODEL_PATTERN.test(id);
}

function scoreChatModel(id: string, preferredModel?: string) {
  if (preferredModel && id === preferredModel) return 1000;
  let score = 0;
  if (/(flash|mini|turbo|lite)/i.test(id)) score += 30;
  if (/(gpt|gemini|claude|deepseek|qwen)/i.test(id)) score += 20;
  if (/(chat|plus)/i.test(id)) score += 10;
  if (/(pro|max|preview|thinking|reasoner)/i.test(id)) score -= 5;
  return score;
}

function rankChatModels(rawIds: string[], preferredModel?: string) {
  const unique = Array.from(new Set(rawIds.map(item => String(item || '').trim()).filter(Boolean)));
  const usable = unique.filter(isUsableChatModel);
  const candidates = usable.length ? usable : unique;
  return [...candidates].sort((a, b) => scoreChatModel(b, preferredModel) - scoreChatModel(a, preferredModel) || a.localeCompare(b));
}

function extractModelIds(payload: any): string[] {
  const list = Array.isArray(payload?.data)
    ? payload.data
    : Array.isArray(payload?.models)
      ? payload.models
      : Array.isArray(payload)
        ? payload
        : [];
  return list
    .map((item: any) => typeof item === 'string' ? item : String(item?.id || item?.name || '').trim())
    .filter(Boolean);
}

async function fetchUpstreamModels(base: string, key: string, preferredModel?: string, forceRefresh = false) {
  const cleanKey = key.replace(/^Bearer\s+/i, '');
  const cacheKey = `${base}|${preferredModel || ''}`;
  if (!forceRefresh && cachedModelsData && cachedModelsData.cacheKey === cacheKey && Date.now() - cachedModelsData.fetchedAt < MODEL_CACHE_TTL_MS) {
    return { models: cachedModelsData.models, recommended: cachedModelsData.recommended };
  }

  let models: string[] = [];
  try {
    const response = await fetch(`${base}/models`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${cleanKey}`,
        Accept: 'application/json'
      },
      signal: AbortSignal.timeout(12000)
    });
    if (response.ok) {
      const payload = await response.json().catch(() => null);
      models = rankChatModels(extractModelIds(payload), preferredModel);
    }
  } catch {}

  if (!models.length && preferredModel) {
    models = [preferredModel];
  }

  const recommended = models[0] || preferredModel || '';
  if (models.length) {
    cachedModelsData = { cacheKey, models, recommended, fetchedAt: Date.now() };
  }
  return { models, recommended };
}

async function handleAiModels(request: Request, env: Env, forceRefresh = false): Promise<Response> {
  const key = env.AI_API_KEY?.trim();
  const configuredUrl = env.AI_BASE_URL?.trim();
  const base = resolveAiBaseUrl(configuredUrl);
  if (!key || !configuredUrl) return json({ error: '模型服务尚未配置' }, env, request, 503);
  if (!base) return json({ error: '模型服务地址无效' }, env, request, 503);

  const result = await fetchUpstreamModels(base, key, env.AI_MODEL?.trim(), forceRefresh);
  return json(result, env, request);
}

async function handleAi(request: Request, env: Env): Promise<Response> {
  const key = env.AI_API_KEY?.trim(), configuredModel = env.AI_MODEL?.trim(), configuredUrl = env.AI_BASE_URL?.trim();
  if (!key || !configuredUrl) return json({ error: '模型服务尚未配置' }, env, request, 503);
  const base = resolveAiBaseUrl(configuredUrl);
  if (!base) return json({ error: '模型服务地址无效' }, env, request, 503);
  let body: { prompt?: unknown; expectJson?: unknown; model?: unknown };
  try { body = await request.json(); } catch { return json({ error: '请求格式无效' }, env, request, 400); }
  if (typeof body.prompt !== 'string' || !body.prompt.trim() || body.prompt.length > 30000 || typeof body.expectJson !== 'boolean') return json({ error: '请求内容无效' }, env, request, 400);
  const requestedModel = typeof body.model === 'string' && body.model.trim() && body.model.trim().length <= 120 && !/\s/.test(body.model.trim())
    ? body.model.trim()
    : '';
  const model = requestedModel || (await fetchUpstreamModels(base, key, configuredModel)).recommended || configuredModel || '';
  if (!model) return json({ error: '未找到可用模型' }, env, request, 503);
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${key.replace(/^Bearer\s+/i, '')}`, 'User-Agent': 'codex_cli_rs', originator: 'codex_cli_rs' };
  const instruction = body.expectJson ? 'You are a meal planning assistant. Return only valid JSON with no markdown.' : 'You are a meal planning assistant.';
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(240000)]);
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const emit = (data: unknown) => controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));
      emit({ type: 'start' });
      try {
        const responses = () => fetch(`${base}/responses`, { method: 'POST', headers, signal, body: JSON.stringify({ model, instructions: instruction, input: body.prompt, reasoning: { effort: 'low' }, stream: true }) });
        let useResponses = /\/responses\/?$/i.test(configuredUrl);
        let upstream = useResponses ? await responses() : await fetch(`${base}/chat/completions`, { method: 'POST', headers, signal, body: JSON.stringify({ model, messages: [{ role: 'system', content: instruction }, { role: 'user', content: body.prompt }], ...(body.expectJson ? { response_format: { type: 'json_object' } } : {}) }) });
        if (!upstream.ok) {
          const error = await upstream.text();
          if (!useResponses && upstream.status === 400 && error.includes('chat_completions_disabled')) { useResponses = true; upstream = await responses(); }
          else throw new Error(`模型服务请求失败（HTTP ${upstream.status}）`);
        }
        if (!upstream.ok) throw new Error(`模型服务请求失败（HTTP ${upstream.status}）`);
        if (!useResponses || !upstream.headers.get('content-type')?.includes('text/event-stream')) {
          const data: any = await upstream.json();
          if (data.error || data.status === 'failed' || data.status === 'incomplete') throw new Error('模型返回失败或不完整');
          const text = useResponses ? (data.output_text || (data.output || []).flatMap((item: any) => item.content || []).map((item: any) => item.text || '').join('')) : data.choices?.[0]?.message?.content;
          if (typeof text !== 'string' || !text) throw new Error('模型返回空内容');
          emit({ type: 'delta', text }); emit({ type: 'done' });
        } else {
          if (!upstream.body) throw new Error('模型未返回数据流');
          const reader = upstream.body.getReader(), decoder = new TextDecoder();
          let buffer = '', completed = false, received = false;
          const event = (block: string) => {
            const data = block.split(/\r?\n/).filter(line => line.startsWith('data:')).map(line => line.slice(5).trimStart()).join('\n');
            if (!data || data === '[DONE]') return;
            const msg = JSON.parse(data);
            if (msg.type === 'response.output_text.delta' && typeof msg.delta === 'string') { received = true; emit({ type: 'delta', text: msg.delta }); }
            if (['error', 'response.failed', 'response.incomplete'].includes(msg.type)) throw new Error('模型生成失败或不完整');
            if (msg.type === 'response.completed') {
              completed = true;
              if (!received) { const text = msg.response?.output_text || (msg.response?.output || []).flatMap((item: any) => item.content || []).map((item: any) => item.text || '').join(''); if (text) { received = true; emit({ type: 'delta', text }); } }
            }
          };
          while (true) { const { value, done } = await reader.read(); buffer += decoder.decode(value, { stream: !done }); const blocks = buffer.split(/\r?\n\r?\n/); buffer = blocks.pop() || ''; for (const block of blocks) event(block); if (done) break; }
          if (buffer.trim()) event(buffer);
          if (!completed || !received) throw new Error('模型响应中断或内容为空');
          emit({ type: 'done' });
        }
      } catch (error) { if (!request.signal.aborted) emit({ type: 'error', error: error instanceof Error ? error.message : '模型服务请求失败' }); }
      finally { controller.close(); }
    }
  });
  return new Response(stream, { headers: { ...corsHeaders(env, request), 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store' } });
}

