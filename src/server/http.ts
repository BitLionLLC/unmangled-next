import { contact } from "@/config/contact";
import { SetupError } from "./env";

export class RequestError extends Error {
  constructor(
    message: string,
    /** Never 403 or 404: Netlify's proxy can replace those with its own page. */
    readonly status = 400,
  ) {
    super(message);
  }
}

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/** Records which route failed and an error code. Never the request, a key, or a token. */
export function report(route: string, error: unknown) {
  const { name, code, message } = (error ?? {}) as { name?: string; code?: string; message?: string };
  // eslint-disable-next-line no-console
  console.error(`[${route}]`, error instanceof SetupError ? message : `${name ?? "Error"} ${code ?? ""}`.trim());
}

/** The site's own origin. Requests started by other sites are refused. */
export function ownOrigin(request: Request): string {
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (!origin || !URL.canParse(origin) || new URL(origin).host !== host) throw new RequestError("This request didn’t come from the site.", 400);
  return origin;
}

/** An email address typed by a visitor, or null. Strict enough to be safe in a mail header. */
export function readEmail(text: string): string | null {
  const email = text.trim();
  return email.length <= contact.emailChars && /^[^\s@<>(),;:"\\[\]]+@[^\s@<>(),;:"\\[\]]+\.[^\s@<>(),;:"\\[\]]+$/.test(email) ? email : null;
}

/** Wraps a small JSON endpoint whose body may only hold the named text fields. */
export function endpoint<Field extends string>(
  route: string,
  fields: readonly Field[],
  handler: (body: Record<Field, string>, origin: string) => Promise<unknown>,
  maxLength = 4_000,
  /** What the visitor reads when a setting is missing. */
  unready = "Payments aren’t set up on this site yet.",
  /** Fields that may be left out. They arrive as empty text. */
  optional: readonly Field[] = [],
) {
  return async (request: Request) => {
    try {
      const origin = ownOrigin(request);
      const text = await request.text();
      if (text.length > maxLength) throw new RequestError("That request is too long.", 413);
      let body: Record<string, unknown>;
      try {
        body = JSON.parse(text);
      } catch {
        throw new RequestError("That request isn’t valid.");
      }
      const known = body && typeof body === "object" && Object.keys(body).every((k) => (fields as readonly string[]).includes(k));
      if (!known) throw new RequestError("That request isn’t valid.");
      for (const f of optional) body[f] ??= "";
      if (fields.some((f) => typeof body[f] !== "string")) throw new RequestError("That request isn’t valid.");
      return json(await handler(body as Record<Field, string>, origin));
    } catch (error) {
      if (error instanceof RequestError) return json({ error: error.message }, error.status);
      report(route, error);
      if (error instanceof SetupError) return json({ error: unready }, 503);
      return json({ error: "Something went wrong on our side. Try again in a minute." }, 502);
    }
  };
}
