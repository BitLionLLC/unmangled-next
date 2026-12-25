# Unmangled

Fix broken data files in the browser, without uploading them. "Unmangled" is a placeholder name; change it in
[`src/config/site.ts`](src/config/site.ts).

**Status:** build steps 1, 2, and 4 are done (shared file handling; tools 1, 2, and 5; payments and licenses). The other
12 tools, batch files, and saved recipes are not built yet.

## Setup

Needs Node 22 or later.

```bash
npm install
npx playwright install chromium   # once, for the browser tests
npm run dev
```

| Command | What it does |
| --- | --- |
| `npm run build` | Production build, then adds the strict script policy to each page |
| `npm start` | Serves the production build locally, with Netlify's headers |
| `npm run check` | Types, lint, unit tests, and browser tests |
| `npm run build:e2e` then `E2E_PREBUILT=1 npm run test:e2e` | Browser tests without building again |

The browser tests make their own build with test settings. If you deploy from your computer, run `npm run build` again first.

## Settings

- `src/config/site.ts`: name, prices, free row limit, technical limits
- `src/config/tools.ts`: page addresses, titles, and descriptions
- `NEXT_PUBLIC_SITE_URL`: the real domain, used in canonical links and the sitemap
- `NEXT_PUBLIC_CHECKOUT=1`: turns on the buy buttons. Set it once Stripe is ready, then rebuild.
- `.env.example` lists every setting

## How privacy is enforced

1. All file work happens in one Web Worker. Its script is served with `connect-src 'none'`, so the browser blocks every request it tries to make.
2. Pages get `default-src 'none'` and may only connect to this site. The headers are in `netlify.toml`. `scripts/csp-hashes.mjs` allows only the exact inline scripts in each page.
3. ESLint bans `console` in `src`, and network calls in the processing code.
4. Worker errors are replaced with fixed text, because an original message could quote a cell.
5. Every tool test in the browser runs under `tests/e2e/guard.ts`. It fails if marked data shows up in a URL, header, body, or the console. Tests also leak on purpose to prove that the guard notices.

The only code that sends anything to the server is `src/lib/api.ts`. It accepts a plan, a page address, a checkout
session, a license key, or a token.

## How it ships

The production build is a folder of static files (`out/`) that Netlify's CDN serves directly, plus one small function for
payments. Netlify's Next.js runtime is switched off on purpose: it can re-render a page on demand, and a re-rendered page
wouldn't have its strict script policy. API files are named `route.api.ts` so that the static build leaves them out. After
adding one, list it in `netlify/functions/api.mts`. Never answer with 403 or 404 from an endpoint: Netlify's proxy can replace
those with its own page.

## Stripe

Everything runs in test mode. Live keys are refused unless `STRIPE_ALLOW_LIVE=1`.

1. Copy `.env.example` to `.env.local`.
2. Add the test secret key from the Stripe dashboard as `STRIPE_SECRET_KEY`.
3. Make a signing secret with `openssl rand -base64 32`, and add it as `LICENSE_SECRET`.
4. Run `stripe listen --forward-to localhost:3000/api/stripe-webhook`, and add the secret it prints as `STRIPE_WEBHOOK_SECRET`.
5. Set `NEXT_PUBLIC_CHECKOUT=1` and restart `npm run dev`. Pay with Stripe's test card, 4242 4242 4242 4242.
6. For the "Manage subscription" button, save the customer portal settings once in the Stripe dashboard, with canceling turned on.

You don't need to create products. Prices come from `src/config/site.ts`. A price change applies to new purchases only.

How it works:

- When a buyer returns, the server asks Stripe whether they paid, makes a random license key, and returns a signed token. Only the key's hash is stored.
- Every webhook makes the server read the current state from Stripe and store that. Duplicate, late, and out-of-order events are therefore harmless.
- A pass lasts 24 hours from payment. Pro tokens last up to 3 days and renew while online, so a refund or cancellation can take that long to reach a device that stays offline.
- After a failed renewal, Pro works for 3 more days while Stripe retries the card.
- A full refund ends access. A partial refund doesn't. Refunding Pro doesn't cancel the subscription, so cancel it too.

## Deploying to Netlify

1. Connect the repository. `netlify.toml` has the build settings.
2. Add the settings from `.env.example`, except `KV_DIR`. Licenses are kept in Netlify Blobs, which needs no setup.
3. In Stripe, add a webhook for `https://<your domain>/api/stripe-webhook` with the events listed as `webhookEvents` in `src/server/entitlements.ts`. Use its signing secret as `STRIPE_WEBHOOK_SECRET`.
4. Set `NEXT_PUBLIC_SITE_URL` to the same address as the primary domain in Netlify, with or without `www`.
5. After the first deploy, confirm the worker's network block. This must print `connect-src 'none'`:

```bash
curl -s https://<your domain>/ | grep -o '/_next/static/[^"]*\.js' | head -1 | xargs -I{} curl -sI https://<your domain>{} | grep -io "connect-src 'none'"
```

Leave Netlify's own analytics, snippet injection, and deploy preview toolbar off. The security policy blocks them, and
they would break the "no trackers" promise. Deploy previews share license data with the main site in the same Stripe mode.

## Layout

```
src/lib/csv/      reading, encodings, separators, writing (no UI)
src/lib/tools/    one module per tool: analyze, preview, run (no UI)
src/lib/worker/   the worker and its client
src/server/       Stripe, licenses, and storage
src/app/api/      small endpoints that use src/server
netlify/functions/api.mts   serves those endpoints in production
src/components/tool/   shared interface, plus one small file per tool
src/app/<slug>/   one page per problem
tests/fixtures.ts test files, built in code so line endings and encodings stay exact
```

## Adding a tool

1. Add its ID, address, and text to `src/config/tools.ts`.
2. Write `src/lib/tools/<name>.ts` with the `Tool` interface from `types.ts`. `analyze` reads the file once, `preview` must be instant, and `run` writes the output and its summary.
3. Register it in `src/lib/worker/tool.worker.ts`.
4. Describe its interface in `src/components/tool/<Name>Tool.tsx`, and pass that to `ToolShell`.
5. Add the page in `src/app/<slug>/page.tsx` using `ToolPage`.
6. Add fixtures and tests: normal, broken, empty, and large. Add the page to the lists in `tests/e2e/pages.spec.ts` and `privacy.spec.ts`.

## Why there is a custom CSV reader

`csv-parse` took 9 seconds on a 16 MB file. PapaParse is fast, but a single missing quote makes it swallow the
following rows without saying which, and it misreads files with mixed line endings. `src/lib/csv/reader.ts` recovers and
reports line numbers. PapaParse is still used in the tests: the two must agree on 600 random valid files.

## Known limits

- One file at a time. Batch files aren't built yet, so the offers don't mention them.
- Files over 500 MB, or too big for the browser's storage, aren't saved during checkout. Those buyers pay in a new tab.
- There is no rate limit on the checkout endpoint.
- Lost license keys can't be recovered, because only a hash is stored. The receipt page can make up to 5 keys per purchase.
- The first row is always treated as the header.
- Input is CSV or similar text. Output text files are always UTF-8.
- Workbooks stop at 4 million cells, because the XLSX library builds them in memory. Canceling during that last step responds at once, but the work finishes in the background.
- A quoted cell over 1 million characters is treated as a missing closing quote.
- The free row limit is enforced in the browser and can be bypassed.
- Browser tests run in Chromium only.
