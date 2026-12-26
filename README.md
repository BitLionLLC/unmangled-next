# Unmangled

Fix broken data files in the browser, without uploading them. "Unmangled" is a placeholder name; change it in
[`src/config/site.ts`](src/config/site.ts).

**Status:** all seven build steps are done: 23 tools, payments and licenses, batch files, and saved recipes. Payments
have only run in Stripe's test mode, and the site hasn't been deployed yet.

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
- `src/config/posts.ts`: the blog's articles
- `src/config/questions.ts`: the "Common questions" on each tool's page
- `src/config/cards.ts`: what the share pictures show
- `NEXT_PUBLIC_SITE_URL`: the real domain, used in canonical links and the sitemap
- `NEXT_PUBLIC_CHECKOUT=1`: turns on the buy buttons. Set it once Stripe is ready, then rebuild.
- `.env.example` lists every setting

## How privacy is enforced

1. All file work happens in Web Workers: one for the tools, and one that draws PDF previews. Their scripts are served with `connect-src 'none'`, so the browser blocks every request they try to make.
2. Pages get `default-src 'none'` and may only connect to this site. Only `/about`, which has no file tools, may also load reCAPTCHA. The headers are in `netlify.toml`. `scripts/csp-hashes.mjs` allows only the exact inline scripts in each page.
3. ESLint bans `console` in `src`, and network calls in the processing code.
4. Worker errors are replaced with fixed text, because an original message could quote a cell.
5. Every tool test in the browser runs under `tests/e2e/guard.ts`. It fails if marked data shows up in a URL, header, body, or the console. Tests also leak on purpose to prove that the guard notices.

The only code that sends anything to the server is `src/lib/api.ts`. It accepts a plan, a page address, a checkout
session, a license key, a token, a recipe, or what someone types into the contact form. A recipe is the one thing that says anything about a file: when a Pro
subscriber chooses to save one, its settings, the names of columns and sheets, and any text typed to fill template columns are sent. Rows and file names never are. If that changes,
change the privacy page too.

## How it ships

The production build is a folder of static files (`out/`) that Netlify's CDN serves directly, plus one small function for
payments and saved recipes. Netlify's Next.js runtime is switched off on purpose: it can re-render a page on demand, and a re-rendered page
wouldn't have its strict script policy. API files are named `route.api.ts` so that the static build leaves them out. After
adding one, list it in one of the files in `netlify/functions/`. Never answer with 403 or 404 from an endpoint: Netlify's proxy can replace
those with its own page.

## Stripe

Everything runs in test mode. Live keys are refused unless `STRIPE_ALLOW_LIVE=1`.

1. Copy `.env.example` to `.env.local`.
2. Add the test secret key from the Stripe dashboard as `STRIPE_SECRET_KEY`.
3. Make a signing secret with `openssl rand -base64 32`, and add it as `LICENSE_SECRET`.
4. Run `stripe listen --forward-to localhost:3000/api/stripe-webhook`, and add the secret it prints as `STRIPE_WEBHOOK_SECRET`.
5. Set `NEXT_PUBLIC_CHECKOUT=1` and restart `npm run dev`. Pay with Stripe's test card, 4242 4242 4242 4242.
6. For the "Manage subscription" button, save the customer portal settings once in the Stripe dashboard, with canceling turned on.

Checkout uses the prices set up in Stripe, so the name, description, and image on the payment page come from the Stripe
dashboard. The price IDs, test and live, are in `src/server/prices.ts`; the key decides which pair is used. To change a
price, create a new one in Stripe, then update its ID there and the amount in `src/config/site.ts`. If the two amounts differ,
checkout refuses to start and the server log says why. A price change applies to new purchases only.

How it works:

- When a buyer returns, the server asks Stripe whether they paid, makes a random license key, and returns a signed token. Only the key's hash is stored.
- Every webhook makes the server read the current state from Stripe and store that. Duplicate, late, and out-of-order events are therefore harmless.
- A pass lasts 24 hours from payment. Pro tokens last up to 3 days and renew while online, so a refund or cancellation can take that long to reach a device that stays offline.
- After a failed renewal, Pro works for 3 more days while Stripe retries the card.
- A full refund ends access. A partial refund doesn't. Refunding Pro doesn't cancel the subscription, so cancel it too.

## Emails about sales

`src/server/notify.ts` emails the owner when a pass is bought, a Pro subscription starts or ends, or a payment fails. It
sends through Google Workspace with `SMTP_USER` and `SMTP_PASS`, which should be an app password. The owner's address is at
the top of that file. Emails about test purchases start with `[Test]`.

- A subscription "ends" when access does. Canceling at the end of the month sends the email then, not right away.
- The buyer's name and email address are left out, because the privacy page says only Stripe handles them. The email links to the purchase in Stripe.
- If an email can't be sent, the server log says so and it isn't tried again. Licenses are never held up by it.

## Contact form

`/about` has a contact form, and a button that shows the owner's email address. Both need a reCAPTCHA v2 answer, which
`src/server/recaptcha.ts` checks with Google. The form's email goes to the owner through the same settings as the sales
emails, with the visitor's address as the reply address. The owner's address is never in the page or its scripts.

1. At [google.com/recaptcha/admin](https://www.google.com/recaptcha/admin), make a key of type v2, "I'm not a robot" checkbox, for your domain.
2. Set `NEXT_PUBLIC_RECAPTCHA_SITE_KEY` and `RECAPTCHA_SECRET_KEY`, then rebuild. Without the site key the page says the form isn't set up.

For development, use [Google's public test keys](https://developers.google.com/recaptcha/docs/faq). Never use them on the
live site, because they accept everyone.

Google's script loads only when a visitor starts the form or asks for the address. `/about` has its own security policy, and
`src/components/SeparateAbout.tsx` makes links to and from it load in full, so the script can't stay behind on a tool's page.

## Convex

Convex stores two things. Licenses: what was bought, when it ends, the Stripe IDs, and a hash of each license key. And
saved recipes: a name, settings, and names of columns and sheets, under the ID of the Pro subscription. Files, rows, file names, email
addresses, and card details never go there. The tables are in `convex/schema.ts`.

1. Run `npx convex dev --once`. It adds the deployment's address to `.env.local`.
2. Make a secret with `openssl rand -base64 36`. Add it to `.env.local` as `CONVEX_SERVER_SECRET`.
3. Set the same value on Convex with `npx convex env set CONVEX_SERVER_SECRET`, which asks for it.
4. After changing anything in `convex/`, run `npx convex dev --once` again, or keep `npx convex dev` running.

Convex functions have public addresses, so every function checks that secret (`convex/access.ts`). Only
`src/server/store.ts` calls them. The browser never does, and the security policy would block it. Test and live
purchases are kept apart. The tests don't need Convex: they use a mock of it, or a folder when `STORE_DIR` is set.

## Deploying to Netlify

1. Connect the repository. `netlify.toml` has the build settings.
2. In the Convex dashboard, create the project's production deployment. In its settings, add a new `CONVEX_SERVER_SECRET` (`openssl rand -base64 36`), then generate a production deploy key.
3. In Netlify, add the settings from `.env.example`. Use the production deployment's address and the same `CONVEX_SERVER_SECRET`. Add the deploy key as `CONVEX_DEPLOY_KEY`, for the Production context only.
4. In Stripe, add a webhook for `https://<your domain>/api/stripe-webhook` with the events listed as `webhookEvents` in `src/server/entitlements.ts`. Use its signing secret as `STRIPE_WEBHOOK_SECRET`.
5. Set `NEXT_PUBLIC_SITE_URL` to the same address as the primary domain in Netlify, with or without `www`.
6. After the first deploy, confirm the worker's network block. This must print `connect-src 'none'`:

```bash
curl -s https://<your domain>/ | grep -o '/_next/static/[^"]*\.js' | head -1 | xargs -I{} curl -sI https://<your domain>{} | grep -io "connect-src 'none'"
```

7. Confirm that the About page gets its own policy. Netlify doesn't document which rule wins when two match. This must print one line, and it must mention `recaptcha`. Then send yourself a message.

```bash
curl -sI https://<your domain>/about | grep -i content-security-policy
```

To count visits, use only Netlify's server-side analytics. It reads request logs and adds nothing to the page. Leave Real
User Metrics, snippet injection, and the deploy preview toolbar off. They add scripts, which the security policy is there
to block and which would break the "no trackers" promise. The privacy page describes the visit counts, so change it if
how you count changes. Deploy previews use whichever Convex
deployment their `CONVEX_URL` names, so give them the development one.

## Layout

```
src/lib/csv/      reading, encodings, separators, writing (no UI)
src/lib/json/     reads and repairs JSON
src/lib/bank/     reads OFX, QFX, and QBO files
src/lib/edi/      splits X12 files, and the plain-English labels
src/lib/recipes/  steps that fit other files, the engine that runs them, and saved recipes
src/lib/tools/    one module per tool: analyze, preview, run (no UI)
src/lib/worker/   the worker and its client
src/server/       Stripe, licenses, recipes, storage, reCAPTCHA, and emails
convex/           license and recipe tables, and the functions that read and write them
src/app/api/      small endpoints that use src/server
netlify/functions/          serve those endpoints in production
src/components/tool/   shared interface, plus one small file per tool
src/app/<slug>/   one page per problem
tests/fixtures.ts test files, built in code so line endings and encodings stay exact
```

## Search and sharing

- `pageMetadata` in `src/lib/seo.ts` makes the title, description, canonical link, and share tags. Every page uses it.
- `src/app/share/[file]/route.tsx` draws one 1200 × 630 picture for each entry in `src/config/cards.ts` during the build.
  It isn't an `opengraph-image.tsx`, because the static build saves those without `.png` and Netlify would send them with the wrong type.
- The card fonts come from `@fontsource/*` version 5. Version 6 has no WOFF files, which the card renderer needs.
- The sitemap, the feed at `/blog/feed.xml`, and the links between tools and articles come from the config files.

To add an article, add it to `src/config/posts.ts`, then write `src/app/blog/<slug>/page.tsx` with `PostPage`. Set `updated` only
when the advice changes. `tests/e2e/pages.spec.ts` checks lengths, pictures, links, and accessibility.

## Adding a tool

1. Add its ID, address, and text to `src/config/tools.ts`.
2. Write `src/lib/tools/<name>.ts` with the `Tool` interface from `types.ts`. `analyze` reads the file once, `preview` must be instant, and `run` writes the output and its summary.
3. Register it in `src/lib/worker/handle.ts`. If something can stop a download, say so in `src/lib/tools/blocked.ts`.
4. Describe its interface in `src/components/tool/<Name>Tool.tsx`, pass that to `ToolShell`, and list it in `all.ts`. Add the tool to a group in `toolGroups`.
5. Add its questions to `questions.ts` and its share picture to `cards.ts`. Add its rule to `src/lib/recipes/steps.ts`, so its settings work in batches and recipes. See below.
6. Add the page in `src/app/<slug>/page.tsx` using `ToolPage`.
7. Add fixtures and tests: normal, broken, empty, and large. Add the page to the lists in `tests/e2e/pages.spec.ts` and `privacy.spec.ts`.

A tool that needs several files sets `several` in its interface and reads them from the last argument of `analyze` and
`run`. Its report lists the facts of each file in `each`. See `merge.ts`, `compare.ts`, and `lookup.ts`.

A tool that reads something other than a CSV sets `reads` in its interface, and reports `DocumentFacts`. Tools that make
tables should write them with `tables.ts`, which handles Excel's limits, number formats, and formula-like cells. A tool
that never needs a pass has `free: true` in `src/config/tools.ts` and sets `downloadLabel`.

## Batches and recipes

A step is one tool with its settings, in a form that fits other files. A batch runs one step on up to 100 files, and a
recipe is a saved list of steps. Both use `runSteps` in `src/lib/recipes/run.ts`, which sends its work to the same worker.

Each tool has a rule in `steps.ts` with three parts:

- `save` turns the settings on screen into a step. Columns are saved by name, never by position.
- `fit` turns the step into settings for a new file. If the file raises a question the step doesn't answer, throw a `UserError`. That file is then stopped, nothing is made for it, and the others go on. If something merely works out differently, add a note.
- `describe` says what the step does in plain English.

A pass or Pro unlocks batches. They are free in the two tools that are always free. Recipes need Pro. They are
stored in Convex with the subscription, and hold settings, names of columns and sheets, and text typed to fill template columns, never rows or file names. Each browser keeps a
copy in localStorage under `recipes`, which is what the page shows and runs, so recipes work offline.
`src/lib/recipe-sync.ts` keeps the two together each time the recipes page opens. A recipe that couldn't be sent stays in the
browser and is sent then. If you change the shape of a step, raise `VERSION` in `store.ts` and convert the old ones, both
from localStorage and from the server, or saved recipes will disappear from view.

## Excel workbooks

`src/lib/xlsx/` unzips a workbook and turns one sheet into a CSV, which the CSV tools then read like any other. That happens
in `src/lib/worker/handle.ts`, so the tools don't know about workbooks. The zeros tool refuses them: it repairs what Excel
does to a CSV, and a workbook no longer has what Excel dropped.

## Rate limits

Netlify counts requests for each function, and its free plan allows two limits per site. That's why the API is split into
three files in `netlify/functions/`: `guarded.mts` for anything that reaches Stripe, sends email, or tries a key (30 requests a
minute), `api.mts` for license checks and recipes (200 a minute), and `webhook.mts` for Stripe, without a limit. A test checks
that each endpoint is in exactly one of them.

## Lost licenses and canceling

`src/server/recover.ts` asks Stripe for purchases made with an email address, then emails a new key to that address. For Pro
it adds a link, valid for 24 hours, that opens Stripe's page for canceling. The site answers the same whether or not it found
anything, and a purchase gets at most one email every 10 minutes. The newest five keys of a purchase work.

## EDI labels

`src/lib/edi/labels.ts` holds the plain-English labels for X12 segments and codes. They were written for this site. The
official X12 descriptions are licensed, so don't copy them in. Explain what the value is for in your own words, or leave
the code out: anything without a label is shown to the visitor exactly as it is in the file.

Invoice totals are checked with exact decimal arithmetic. Both ways of rounding are accepted (each line, or only the
total), and prices per 100 or per 1,000 units are handled.

## Decoded files and PDFs

A Base64 file's type comes from its first bytes, never from its name. Images are shown with `<img>`, which can't run
scripts. PDF pages are drawn as pictures by `pdfjs-dist`. HTML, SVG, and other text are shown as plain text only.

## Shopify rules

`src/lib/tools/shopify-rules.ts` holds the rules, the addresses of the Shopify pages they come from, and the date they
were last read (2026-12-24). To update them, read those pages again, then change the rules, the date there, and the date
on the tool's page. Where the pages disagree, the checker says "check" instead of "problem":

- a blank price (one page gives a default of 0.00, another lists it as an error)
- image links that start with `http://`
- the exact headings (one page still shows the older names, and the new names also work)

Corrected product files don't get apostrophes in front of formula-like cells unless the visitor asks, because those would
show up in the store.

## Why there is a custom CSV reader

`csv-parse` took 9 seconds on a 16 MB file. PapaParse is fast, but a single missing quote makes it swallow the
following rows without saying which, and it misreads files with mixed line endings. `src/lib/csv/reader.ts` recovers and
reports line numbers. PapaParse is still used in the tests: the two must agree on 600 random valid files.

## Known limits

- Batches and recipes take up to 100 files at once, and hold all the results in memory until the page is closed or something changes.
- Merging, comparing, and matching two files can't be part of a recipe. Rows picked by hand as duplicates apply to the open file only.
- Recipes belong to one subscription. After subscribing again, they move to the new one only from a browser that still has a copy.
- Stored recipes are kept after a subscription ends, until the subscriber deletes them. Nothing removes them on a schedule.
- Merging takes up to 50 files. Comparing holds a fingerprint of every cell in memory and stops at 80 million cells.
- Matching two files holds the second file in memory and refuses one over 300 MB (`limits.lookupBytes`). The main file is read in pieces.
- Hiding personal data recognizes columns by their headings and by the shape of their values. It can't find names inside text. Rows that don't line up with the header are left out, because a shifted value could show.
- Bank files are OFX 1 and 2 only. Investment and pending transactions are counted and left out. The reader was tested with made-up files, not real downloads.
- Matching a template suggests columns by their names only, with a short list of English synonyms in `template.ts`.
- Older encodings are guessed from the text, and the visitor is asked to check. Garbled text is repaired only for UTF-8 read as Windows-1252.
- Month names are read in English only.
- The Shopify checker has no rules for metafields, Google Shopping columns, or columns from other apps.
- Files over 500 MB, or too big for the browser's storage, aren't saved during checkout. Those buyers pay in a new tab.
- Rate limits count requests per visitor address, and Netlify can take 10 seconds to start blocking. They don't work with `npm start`.
- A lost key can't be shown again, because only a hash is stored. The Pricing page emails a new one to the address used at checkout. That needs the `SMTP_` settings.
- Someone who subscribes in a browser without their license, or with another email address, isn't recognized as a subscriber and can still subscribe twice.
- Excel workbooks (`.xlsx`, `.xlsm`) are read one sheet at a time, up to 200 MB. Cells become plain values: dates as year-month-day, percentages as fractions, and formulas as their last result. Results are saved as CSV. `.xls`, `.xlsb`, `.ods`, and workbooks with a password aren't read.
- The first row is always treated as the header.
- JSON and EDI files stop at 100 MB, and Base64 text at 200 MB, because they are held in memory. XML is read in pieces.
- JSON repair makes a best guess when a mistake has several possible fixes. Those changes are marked for checking.
- XML entities that a file defines for itself aren't supported. The XML preview reads the first million characters.
- PDF previews leave out some rare fonts and JPEG 2000 images. The downloaded file is exact.
- The EDI tools know the common segments and codes only, and don't check a trading partner's own rules. They were tested with made-up files, not real partner files.
- Output text files are always UTF-8.
- Workbooks stop at 4 million cells, because the XLSX library builds them in memory. Canceling during that last step responds at once, but the work finishes in the background.
- A quoted cell over 1 million characters is treated as a missing closing quote.
- The free row limit is enforced in the browser and can be bypassed.
- Browser tests run in Chromium only.
