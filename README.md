# Memory Forest | 记忆森林

**A collaborative memory-sharing forest demo.**

记忆森林把回忆变成一棵棵可以阅读、保存和回应的树。你可以写下一段文字、添加照片，或亲手画下难以言说的片段；AI 陪伴可以在你主动邀请时提出追问，帮助补充记忆细节。

- **Live demo:** https://memoryforestzhihu.netlify.app/
- **Repository:** https://github.com/MeeeeeLab/memoryforestzhihu-demo

## What you can try

- **Explore the public forest** — read a small collection of fictional, curated stories and follow the response-tree relationships.
- **Keep a private memory** — write a title and story, optionally add a date and photos, preview it, then plant it in your own forest.
- **Draw freely** — use the in-browser canvas, brush, eraser and undo controls to save a drawing with a memory.
- **AI memory companion** — invite AI to ask follow-up questions. You can answer, skip a question, or finish without AI.
- **Memory resonance** — an optional feature that compares ordinary private memories. It is off until the user explicitly consents.

## Current demo boundaries

This is a prototype, not a production account or cloud-memory service.

- There is no user account system or cloud database. Private memories, drafts, photos, drawings and resonance relationships are stored in the current browser's IndexedDB. They do not automatically sync to another device or browser.
- The public forest contains curated fictional demo stories. Real users cannot publish their private memories to the public forest in this version.
- AI companion requests are sent only after the user chooses to invite AI. Resonance requests require a separate, explicit opt-in. Photos and drawings stay in the browser and are not included in AI requests.
- The app remains usable for writing, drawing, reading and planting memories when the AI service is unavailable.
- Do not enter highly sensitive personal information into this public demo.

## Run locally

Requirements: Node.js 22 or later.

```sh
npm ci
npm run dev
```

Open http://localhost:3000.

For a production build:

```sh
npm run typecheck
npm run test:memory-cues
npm run build
npm start
```

The production server uses Next.js standalone output. The build scripts copy the static forest prototype into the public preview directory and prepare the standalone runtime.

## AI configuration

The browser calls the same-origin `/api/memory-cues` endpoint. In the Netlify deployment, the Edge Function validates the site origin and request context before forwarding to the Next.js API route. The provider key is read only by the server.

Configure these variables in the deployment platform, never in client-side code:

- `DEMO_AI_ORIGIN` — the exact HTTPS origin of the deployed site, without a trailing slash.
- `DEMO_AI_PROXY_SECRET` — a 64-character lowercase hexadecimal secret shared by the trusted Edge proxy and the server function.
- `DEEPSEEK_API_KEY` — the server-side provider key used by the Next.js function.

See [DEPLOYMENT.md](DEPLOYMENT.md) for deployment details. A local Next.js server without the trusted proxy configuration can still be used to explore the non-AI flows; AI requests will be unavailable.

## Project structure

```text
app/                              Next.js App Router pages and API route
netlify/edge-functions/           Trusted Netlify Edge AI gateway
prototype/memory-forest-v0.1/     Forest UI, browser-side logic and original SVG assets
public/                           Static assets and generated forest preview
scripts/                          Build preparation scripts
tests/                            Server-side and browser regression tests
```

See [ARCHITECTURE.md](ARCHITECTURE.md) for the request and storage flow, and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for bundled asset notices.

## License

No project-wide license is granted for the application source in this repository. Unless a file states otherwise, all rights are reserved; public visibility does not by itself grant permission to reuse or redistribute the project code. The bundled LXGW WenKai Lite font is distributed under the SIL Open Font License 1.1; see its accompanying license and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
