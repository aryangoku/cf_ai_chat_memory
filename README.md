# cf_ai_chat_memory

An AI-powered chat application built on **Cloudflare Workers** that uses **Workers AI** for inference, a **Durable Object** for memory/state, and a minimal in-browser chat UI. It demonstrates:
- **LLM**: Calls a model on Workers AI (configurable via `MODEL`).
- **Workflow / coordination**: Request handling and conversation orchestration in the Worker; persistence in a Durable Object.
- **User input**: Simple web chat UI served by the Worker at `/`.
- **Memory / state**: Conversation history per `session_id` stored in a Durable Object (scoped by a stable session cookie).

> This repo is designed to satisfy Cloudflare’s optional internship assignment requirements. AI-assisted coding was used; prompts are documented in `PROMPTS.md`.

## Demo (local)
https://localhost:8787 (after `wrangler dev`)

## Tech stack
- Cloudflare Workers (modules, TypeScript)
- Workers AI (LLM inference)
- Durable Objects (per-session memory)
- No external NPM deps

## Quick start

1) **Install Wrangler** (if you haven’t):
```bash
npm i -g wrangler
wrangler login
```

2) **Configure account/project**
- Update `name` and `account_id` in `wrangler.toml` if needed.
- Ensure your account has **Workers AI** enabled.

3) **Pick a model**
Set the `MODEL` variable in `wrangler.toml`. Example choices (subject to availability on Workers AI):
- `@cf/meta/llama-3.1-8b-instruct`
- `@cf/openchat/openchat-3.5-0106`
- Or your preferred Workers AI instruct model

> You can also set `SYSTEM_PROMPT` in `wrangler.toml` to customize the assistant persona.

4) **Run locally**
```bash
npm run dev
```
Then open http://localhost:8787

5) **Deploy**
```bash
npm run deploy
```
Copy the deployed URL from Wrangler output.

## How it works

- **Session management**: The Worker sets a `cfai_session` cookie for each browser. That key shards to a **Durable Object** instance named after the session to keep a persistent conversation.
- **Memory**: The Durable Object stores a `messages` array: `[{"role":"system"|"user"|"assistant","content":"..."}]` in its storage. Each new message appends to the array.
- **LLM call**: The Durable Object calls `env.AI.run(model, { messages })` to get the assistant’s reply, saves it, and returns it.
- **UI**: A minimal HTML/JS page posts to `/api/chat` with the user’s message and displays streaming-like updates (simple incremental print).

## Endpoints

- `GET /` — Chat UI.
- `POST /api/chat` — JSON body `{ "message": "hi there" }`. Returns `{ "reply": "...", "session_id": "..." }`.

## Repo requirements

- ✅ Repo name prefixed with `cf_ai_`
- ✅ Contains **README.md** with setup/run instructions
- ✅ Contains **PROMPTS.md** with AI prompts used
- ✅ Deployed or local run instructions included

## Notes
- If using a different model, update `MODEL` in `wrangler.toml`.
- If you want longer-term memory, replace Durable Objects with D1/KV for cross-region reads and DO for coordination.
- This sample intentionally keeps UI minimal for clarity.

---

### License
MIT
