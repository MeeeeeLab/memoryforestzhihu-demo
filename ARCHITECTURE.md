# Architecture

## Application shell

The project uses Next.js App Router and React.

- `app/page.tsx` renders the landing page.
- `app/[space]/page.tsx` exposes the two forest spaces: `/forest` and `/my-forest`.
- The forest experience is rendered in an iframe from `/forest-preview/index.html`. This keeps the browser-side forest interface isolated from the Next.js page shell.
- `scripts/prepare-forest-preview.mjs` copies the prototype assets into `public/forest-preview/` before development and production builds.
- `scripts/prepare-standalone.mjs` copies the public and Next.js static assets into the standalone runtime and removes copied environment files.

## Browser-side data

The current demo is browser-local:

- Memory trees, drafts, photos, drawings and resonance relationships are stored in IndexedDB by the forest scripts.
- The first-visit state is kept in localStorage.
- The public forest is populated from curated fictional fixtures in `demo-data.js`.
- There is no user account system, cloud database, or cross-device synchronization in this version.

Browser storage is scoped to the site origin. Changing the browser, device, protocol, hostname or port creates a separate storage space.

## AI request path

1. The user explicitly invites the AI companion, or separately opts in to memory resonance.
2. The browser sends a same-origin `POST /api/memory-cues` request with only the text fields needed for that action. The request omits browser credentials and disables caching.
3. The Netlify Edge Function at `netlify/edge-functions/memory-forest-ai.js` validates the exact HTTPS origin and Netlify's client IP context. Its platform rate limit is 60 requests per 60 seconds, aggregated by IP and domain.
4. The Edge Function overwrites the internal proxy-proof and client-IP headers, removes Authorization and Cookie headers, and forwards the request.
5. The Next.js API route validates the origin, proxy proof, client IP, request size and input shape before calling the configured model provider with the server-side `DEEPSEEK_API_KEY`.

The API uses no-store response headers. If the provider is not configured or the request fails, the interface can continue without AI.

## Data boundaries

- AI companion requests may contain excerpts of the memory text and the answers the user chooses to submit.
- Memory resonance is a separate opt-in and uses ordinary private-memory titles and text excerpts for comparison.
- Photos and drawings remain in the browser and are not sent to the AI endpoint.
- Private memories are not automatically published. The public forest contains only the curated demo stories shipped with the app.

The AI provider receives the text the user chooses to submit. Do not use this demo for highly sensitive personal information.

## Build and runtime

The project requires Node.js 22 or later. The Dockerfile uses Node.js 24. The main scripts are:

- `npm run dev` — local development server.
- `npm run typecheck` — TypeScript validation.
- `npm run test:memory-cues` — server-side API tests.
- `npm run build` — production build, including forest-preview preparation.
- `npm start` — start the Next.js standalone server after a successful build.
