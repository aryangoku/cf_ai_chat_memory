export interface Env {
  AI: any; // Workers AI binding
  MEMORY: DurableObjectNamespace;
  MODEL: string;
  SYSTEM_PROMPT?: string;
}

const HTML = 
`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8"/>
  <meta name="viewport" content="width=device-width, initial-scale=1"/>
  <title>cf_ai_chat_memory</title>
  <style>
    body { font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; margin: 0; padding: 0; background: #0b0c10; color: #f1f1f1; }
    header { padding: 16px; background: #101217; border-bottom: 1px solid #1e2026; }
    main { max-width: 800px; margin: 0 auto; padding: 16px; }
    #log { display: flex; flex-direction: column; gap: 12px; }
    .msg { padding: 12px 14px; border-radius: 10px; line-height: 1.4; white-space: pre-wrap; }
    .user { background: #1c2533; align-self: flex-end; }
    .assistant { background: #151a22; border: 1px solid #242a33; }
    form { display: flex; gap: 8px; position: sticky; bottom: 0; background: #0b0c10; padding: 12px 0; }
    input[type="text"] { flex: 1; padding: 12px; border-radius: 8px; border: 1px solid #2b333f; background: #0f1319; color: #fff; }
    button { padding: 12px 16px; border: 0; border-radius: 8px; background: #3b82f6; color: white; font-weight: 600; cursor: pointer; }
    button:disabled { opacity: 0.6; cursor: not-allowed; }
    small { color: #a0a8b8; }
  </style>
</head>
<body>
  <header>
    <strong>Cloudflare Workers AI Chat</strong>
    <div><small>Model: <span id="modelName"></span></small></div>
  </header>
  <main>
    <div id="log"></div>
    <form id="chat">
      <input id="input" type="text" placeholder="Say something..." autocomplete="off"/>
      <button id="send" type="submit">Send</button>
    </form>
  </main>
  <script>
    const modelName = document.getElementById('modelName');
    fetch('/api/model').then(r=>r.json()).then(j=> modelName.textContent = j.model);

    const log = document.getElementById('log');
    const form = document.getElementById('chat');
    const input = document.getElementById('input');
    const send = document.getElementById('send');

    const add = (role, text) => {
      const el = document.createElement('div');
      el.className = 'msg ' + role;
      el.textContent = text;
      log.appendChild(el);
      log.scrollTop = log.scrollHeight;
    };

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const text = input.value.trim();
      if (!text) return;
      add('user', text);
      input.value = '';
      send.disabled = true;

      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ message: text }),
      });
      const data = await res.json();
      add('assistant', data.reply);
      send.disabled = false;
    });
  </script>
</body>
</html>`;

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);

    if (req.method === 'GET' && url.pathname === '/') {
      return new Response(HTML, { headers: { 'content-type': 'text/html; charset=utf-8' } });
    }

    if (req.method === 'GET' && url.pathname === '/api/model') {
      return Response.json({ model: env.MODEL });
    }

    if (req.method === 'POST' && url.pathname === '/api/chat') {
      // Ensure a session cookie for per-user memory
      const { sessionId, setCookieHeader } = ensureSessionCookie(req);

      // Route the request to the DO instance for this session
      const id = env.MEMORY.idFromName(sessionId);
      const stub = env.MEMORY.get(id);
      const res = await stub.fetch('https://do/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: await req.text() });

      // Attach Set-Cookie if a new session was created
      if (setCookieHeader) {
        const newRes = new Response(res.body, res);
        newRes.headers.set('set-cookie', setCookieHeader);
        return newRes;
      }
      return res;
    }

    return new Response('Not found', { status: 404 });
  }
};

function ensureSessionCookie(req: Request) {
  const url = new URL(req.url);
  const cookie = req.headers.get('cookie') || '';
  const m = /(?:^|;\s*)cfai_session=([^;]+)/.exec(cookie);
  let sessionId = m?.[1];
  let setCookieHeader: string | null = null;

  if (!sessionId) {
    sessionId = crypto.randomUUID();
    const secure = url.protocol === 'https:';
    setCookieHeader = `cfai_session=${sessionId}; Path=/; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;
  }
  return { sessionId, setCookieHeader };
}

export class Memory {
  state: DurableObjectState;
  env: Env;
  constructor(state: DurableObjectState, env: Env) {
    this.state = state;
    this.env = env;
  }

  async fetch(req: Request) {
    const url = new URL(req.url);
    if (req.method === 'POST' && url.pathname === '/session') {
      const body = await req.json();
      const userMsg = String(body?.message ?? '').slice(0, 4000); // rudimentary limit

      // Load history
      const history: Array<{ role: 'system'|'user'|'assistant'; content: string }> =
        (await this.state.storage.get('messages')) || [];

      // Seed system prompt
      if (!history.find(m => m.role === 'system')) {
        history.unshift({ role: 'system', content: this.env.SYSTEM_PROMPT || 'You are a helpful assistant.' });
      }

      history.push({ role: 'user', content: userMsg });

      let reply = '…';
      try {
        // Call Workers AI
        const result = await this.env.AI.run(this.env.MODEL, { messages: history });
        // Result formats can vary; try common shapes
        if (typeof result === 'string') reply = result;
        else if (result?.response) reply = result.response;
        else if (Array.isArray(result?.messages)) {
          const last = result.messages[result.messages.length - 1];
          reply = last?.content ?? 'Okay.';
        } else {
          reply = JSON.stringify(result);
        }
      } catch (err: any) {
        reply = `Error calling AI: ${err?.message || String(err)}`;
      }

      history.push({ role: 'assistant', content: reply });
      await this.state.storage.put('messages', history);

      return Response.json({ reply });
    }

    return new Response('DO not found', { status: 404 });
  }
}
