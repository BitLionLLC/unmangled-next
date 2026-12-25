// Runs after `next build`. Adds a strict Content-Security-Policy <meta> to every
// prerendered page, allowing only the exact inline scripts that page contains.
import { createHash } from "node:crypto";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const root = join(process.cwd(), "out");
const MARK = 'data-csp="hashed"';
const files = (await readdir(root, { recursive: true })).filter((f) => f.endsWith(".html"));
if (files.length === 0) throw new Error("No prerendered pages found. Run `next build` first.");

for (const file of files) {
  const path = join(root, file);
  const html = await readFile(path, "utf8");
  if (html.includes(MARK)) continue;
  const hashes = new Set();
  for (const [, attrs, body] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
    if (/\ssrc=/.test(attrs) || /type="application\/(ld\+)?json"/.test(attrs)) continue;
    hashes.add(`'sha256-${createHash("sha256").update(body).digest("base64")}'`);
  }
  // The same addresses as recaptchaScripts in security-headers.ts.
  const recaptcha = file === "about.html" ? " https://www.google.com/recaptcha/ https://www.gstatic.com/recaptcha/" : "";
  const csp = `script-src 'self'${recaptcha} ${[...hashes].join(" ")}; object-src 'none'; base-uri 'none'`;
  const out = html.replace(/<head>/, `<head><meta ${MARK} http-equiv="Content-Security-Policy" content="${csp}"/>`);
  if (out === html) throw new Error(`Could not find <head> in ${file}`);
  await writeFile(path, out);
}
process.stdout.write(`Strict script policy added to ${files.length} pages.\n`);
