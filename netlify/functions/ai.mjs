const json = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

async function responsesText(response) {
  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('text/event-stream')) {
    const data = await response.json();
    if (data.error || data.status === 'failed' || data.status === 'incomplete') throw new Error('模型返回失败或内容不完整');
    return data.output_text || (data.output || []).flatMap(item => item.content || []).map(item => item.text || '').join('');
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '', text = '', completed = false, finalText = '';
  function event(block) {
    const data = block.split(/\r?\n/).filter(line => line.startsWith('data:')).map(line => line.slice(5).trimStart()).join('\n');
    if (!data || data === '[DONE]') return;
    const message = JSON.parse(data);
    if (message.type === 'response.output_text.delta') text += message.delta || '';
    if (message.type === 'error' || message.type === 'response.failed' || message.type === 'response.incomplete') throw new Error('模型返回失败或内容不完整');
    if (message.type === 'response.completed') {
      completed = true;
      finalText = message.response?.output_text || (message.response?.output || []).flatMap(item => item.content || []).map(item => item.text || '').join('');
    }
  }
  while (true) {
    const { value, done } = await reader.read();
    buffer += decoder.decode(value, { stream: !done });
    const blocks = buffer.split(/\r?\n\r?\n/); buffer = blocks.pop() || '';
    for (const block of blocks) event(block);
    if (done) break;
  }
  if (buffer.trim()) event(buffer);
  if (!completed) throw new Error('模型响应流意外中断');
  return text || finalText;
}

export default async function handler(request) {
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  const key = process.env.AI_API_KEY?.trim();
  const model = process.env.AI_MODEL?.trim();
  const configuredUrl = process.env.AI_BASE_URL?.trim();
  if (!key || !model || !configuredUrl) return json({ error: '服务端尚未配置 AI_API_KEY、AI_MODEL 或 AI_BASE_URL' }, 503);
  let base;
  try {
    const url = new URL(configuredUrl);
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) throw new Error();
    base = url.toString().replace(/\/+$/, '').replace(/\/(?:chat\/completions|responses)$/i, '');
  } catch { return json({ error: '服务端 AI_BASE_URL 配置无效' }, 503); }
  let input;
  try { input = await request.json(); } catch { return json({ error: '请求格式无效' }, 400); }
  if (typeof input.prompt !== 'string' || !input.prompt.trim() || input.prompt.length > 30000 || typeof input.expectJson !== 'boolean') return json({ error: '请求内容无效' }, 400);
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${key.replace(/^Bearer\s+/i, '')}`, 'User-Agent': 'codex_cli_rs', originator: 'codex_cli_rs' };
  const instruction = input.expectJson ? 'You are a meal planning assistant. Return only valid JSON with no markdown.' : 'You are a meal planning assistant.';
  const signal = AbortSignal.timeout(55000);
  const sendResponses = () => fetch(`${base}/responses`, { method: 'POST', headers, signal, body: JSON.stringify({ model, instructions: instruction, input: input.prompt, reasoning: { effort: 'low' }, stream: true }) });
  try {
    const directResponses = /\/responses\/?$/i.test(configuredUrl);
    let upstream = directResponses ? await sendResponses() : await fetch(`${base}/chat/completions`, { method: 'POST', headers, signal, body: JSON.stringify({ model, messages: [{ role: 'system', content: instruction }, { role: 'user', content: input.prompt }], ...(input.expectJson ? { response_format: { type: 'json_object' } } : {}) }) });
    let useResponses = directResponses;
    if (!upstream.ok) {
      const body = await upstream.text();
      if (!directResponses && upstream.status === 400 && body.includes('chat_completions_disabled')) { upstream = await sendResponses(); useResponses = true; }
      else { console.error('AI upstream error', upstream.status); return json({ error: `模型服务请求失败（HTTP ${upstream.status}）` }, 502); }
    }
    if (!upstream.ok) { console.error('AI responses error', upstream.status); return json({ error: `模型服务请求失败（HTTP ${upstream.status}）` }, 502); }
    const text = useResponses ? await responsesText(upstream) : (await upstream.json()).choices?.[0]?.message?.content;
    if (typeof text !== 'string' || !text.trim()) throw new Error('模型返回空内容');
    return json({ text });
  } catch (error) {
    console.error('AI request failed', error.name, error.message);
    return json({ error: '模型服务请求失败或超时，请检查服务端配置和日志' }, 502);
  }
}
