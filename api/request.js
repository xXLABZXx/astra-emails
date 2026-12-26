export default async function handler(req, res) {
  if (req.method !== 'POST') { res.status(405).json({ error: 'POST only' }); return; }
  const key = process.env.WAJO_API_KEY;
  if (!key) { res.status(500).json({ error: 'api key not set yet (add env var WAJO_API_KEY in project settings)' }); return; }
  const body = typeof req.body === 'object' && req.body ? req.body : {};
  if (body.passcode !== 'astra19') { res.status(403).json({ error: 'bad passcode' }); return; }
  const note = String(body.note || '').slice(0, 200);
  const base = 'https://mcp.api.wajo.ai/fo';
  const headers = { 'Content-Type': 'application/json', 'Accept': 'application/json, text/event-stream', 'Authorization': 'Bearer ' + key };
  let sessionId = null;
  function parse(text) {
    try { return JSON.parse(text); } catch (e) {}
    const lines = String(text).split('\n');
    for (let i = lines.length - 1; i >= 0; i--) {
      const line = lines[i].trim();
      if (line.startsWith('data:')) {
        const payload = line.slice(5).trim();
        try { return JSON.parse(payload); } catch (e) {}
      }
    }
    return null;
  }
  async function rpc(payload) {
    const h = { ...headers };
    if (sessionId) h['mcp-session-id'] = sessionId;
    const r = await fetch(base, { method: 'POST', headers: h, body: JSON.stringify(payload) });
    const sid = r.headers.get('mcp-session-id');
    if (sid) sessionId = sid;
    const text = await r.text();
    return { status: r.status, data: parse(text), text };
  }
  try {
    const init = await rpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'astra-mail', version: '1.0.0' } } });
    if (init.status !== 200 || !init.data) { res.status(502).json({ error: 'mcp init failed', status: init.status, detail: String(init.text).slice(0, 300) }); return; }
    await rpc({ jsonrpc: '2.0', method: 'notifications/initialized' });
    const tools = await rpc({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} });
    const list = (tools.data && tools.data.result && tools.data.result.tools) || [];
    const pick = list.find(t => /message|task|ask|notify|send|create/i.test(t.name || ''));
    if (!pick) { res.status(502).json({ error: 'no matching tool', count: list.length, names: list.map(t => t.name), detail: String(tools.text).slice(0, 300) }); return; }
    const text = 'Request a new Astra Mail email account (sent from the Astra Mail site)' + (note ? ' - ' + note : '');
    const props = (pick.inputSchema && pick.inputSchema.properties) || {};
    let args = {};
    if ('message' in props) args.message = text;
    else if ('task' in props) args.task = text;
    else if ('text' in props) args.text = text;
    else if ('prompt' in props) args.prompt = text;
    const call = await rpc({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: pick.name, arguments: args } });
    res.status(200).json({ ok: true, tool: pick.name, result: call.data });
  } catch (e) {
    res.status(500).json({ error: String(e).slice(0, 300) });
  }
}
