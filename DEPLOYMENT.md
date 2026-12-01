# Deployment

## Netlify deployment

1. Connect this repository to a Netlify site.
2. Use `main` as the production branch.
3. Set the build command to `npm run build`. Let Netlify use its Next.js runtime integration; do not set a static publish directory for this Next.js app.
4. Netlify discovers the Edge Function in `netlify/edge-functions/memory-forest-ai.js`.
5. Configure the environment variables below, then trigger a new deploy.

### Environment variables

| Variable | Where it is read | Configuration |
| --- | --- | --- |
| `DEMO_AI_ORIGIN` | Edge Function and Next.js Function | Exact public HTTPS origin, with no trailing slash. Example: `https://your-site.netlify.app`. |
| `DEMO_AI_PROXY_SECRET` | Edge Function and Next.js Function | The same 64-character lowercase hexadecimal secret in both runtimes. Generate with `openssl rand -hex 32`. |
| `DEEPSEEK_API_KEY` | Next.js Function only | Provider key injected at runtime. Never use a `NEXT_PUBLIC_` prefix. |

Set the first two variables for both Edge Functions and Functions/Runtime in Netlify. Set `DEEPSEEK_API_KEY` only for the server-side Functions runtime. Do not put secret values in Git, client-side code, build arguments or public logs.

After changing variables, redeploy so the functions receive the new runtime configuration.

## Local development

Use Node.js 22 or later:

```sh
npm ci
npm run dev
```

Open http://localhost:3000.

The local Next.js server does not run Netlify's Edge Function automatically. The forest, local storage, writing, drawing and reading flows can be explored without AI. AI requests require a trusted proxy that supplies the expected origin, client-IP and proxy-proof headers; do not expose the API route directly to the public internet.

## Production build

```sh
npm run typecheck
npm run test:memory-cues
npm run build
npm start
```

The build prepares the forest preview and produces Next.js standalone output.

## Docker

The included Dockerfile builds and runs the Next.js application with Node.js 24:

```sh
docker build -t memory-forest .
docker run --rm -p 127.0.0.1:3000:3000 memory-forest
```

The Docker image does not run Netlify Edge Functions. Keep AI unavailable unless you deploy a separately reviewed trusted reverse proxy that validates the HTTPS origin and overwrites the internal proxy-proof and client-IP headers. Never forward client-supplied versions of those headers.

## Deployment checks

- Confirm the production URL uses HTTPS and `DEMO_AI_ORIGIN` matches its origin exactly.
- Confirm `DEMO_AI_PROXY_SECRET` is present in both the Edge and server function runtimes and has 64 lowercase hexadecimal characters.
- Confirm `DEEPSEEK_API_KEY` is available only to the server function.
- Test normal writing, drawing, reading and deletion with AI unavailable.
- Test AI companion and resonance with fictional test content, verifying that resonance requires explicit consent.
- Confirm that photos and drawings are not sent to the AI endpoint.
- Check that API responses are not cached and that request bodies, cookies, authorization headers and secret values are not written to logs.

The Edge rate limit is 60 requests per 60 seconds per IP and domain. The Next.js route also applies request-size, input, per-process rate and concurrency checks. These controls are not a global spend cap; configure provider-side usage limits and monitor costs separately.
