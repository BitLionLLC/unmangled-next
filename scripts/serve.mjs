// Serves the production build locally the way Netlify does: static files from out/, headers
// from netlify.toml, and netlify/functions for /api. Rate limits work only on Netlify. Usage: npm start -- --port 3000
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer as createVite } from "vite";

const root = fileURLToPath(new URL("..", import.meta.url));
const out = join(root, "out");
const portFlag = process.argv.indexOf("--port");
const port = portFlag > 0 ? Number(process.argv[portFlag + 1]) : 3000;
if (!existsSync(out)) throw new Error("Nothing to serve. Run `npm run build` first.");
if (existsSync(join(root, ".env.local"))) process.loadEnvFile(join(root, ".env.local")); // Never overrides what's already set.

export function headerRules(toml) {
  return toml.split("[[headers]]").slice(1).map((block) => ({
    path: /for = "(.*)"/.exec(block)[1],
    values: Object.fromEntries([...block.matchAll(/^\s*([\w-]+) = "(.*)"$/gm)].map((m) => [m[1], m[2]]).filter(([k]) => k !== "for")),
  }));
}
const rules = headerRules(readFileSync(join(root, "netlify.toml"), "utf8")).sort((a, b) => a.path.length - b.path.length);
const covers = (path, pathname) => (path.endsWith("*") ? pathname.startsWith(path.slice(0, -1)) : pathname === path);
const types = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8", ".xml": "application/xml", ".json": "application/json",
  ".png": "image/png", ".ico": "image/x-icon", ".webmanifest": "application/manifest+json",
};
const vite = await createVite({
  root, configFile: false, appType: "custom", logLevel: "error", server: { middlewareMode: true, ws: false, watch: null },
  resolve: { alias: { "@": join(root, "src") } }, optimizeDeps: { noDiscovery: true },
});
const functions = new Map();
for (const name of readdirSync(join(root, "netlify/functions"))) {
  const { default: answer, config } = await vite.ssrLoadModule(`/netlify/functions/${name}`);
  for (const path of [config.path].flat()) functions.set(path, answer);
}
const api = (request) => functions.get(new URL(request.url).pathname)?.(request) ?? new Response("Not found", { status: 404 });

const isFile = (path) => existsSync(path) && statSync(path).isFile();
function find(pathname) {
  const path = join(out, normalize(pathname));
  if (!path.startsWith(out)) return null;
  return [path, `${path}.html`, join(path, "index.html")].find(isFile) ?? null;
}

createServer(async (request, response) => {
  try {
    const url = new URL(request.url, `http://${request.headers.host}`);
    if (url.pathname.startsWith("/api/")) {
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      const answer = await api(new Request(url, { method: request.method, headers: request.headers, body: chunks.length ? Buffer.concat(chunks) : undefined }));
      response.writeHead(answer.status, Object.fromEntries(answer.headers));
      return response.end(Buffer.from(await answer.arrayBuffer()));
    }
    const file = find(decodeURIComponent(url.pathname));
    const path = file ?? join(out, "404.html");
    const headers = Object.assign({}, ...rules.filter((r) => covers(r.path, url.pathname)).map((r) => r.values));
    headers["Content-Type"] = types[extname(path)] ?? "application/octet-stream";
    headers["Cache-Control"] = url.pathname.startsWith("/_next/static/") ? "public, max-age=31536000, immutable" : "public, max-age=0, must-revalidate";
    const body = await readFile(path);
    response.writeHead(file ? 200 : 404, headers).end(body);
  } catch {
    response.writeHead(500).end("Server error");
  }
}).listen(port, () => process.stdout.write(`Serving out/ at http://localhost:${port}\n`));
