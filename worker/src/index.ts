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
}

const MAX_BACKUP_BYTES = 900 * 1024; // Keep safely below Cloudflare D1 1MB row limit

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
