import { UserError } from "./errors";

/**
 * The only place the site sends anything to a server. Values are limited to a plan, a page
 * address, a checkout session, a license key, a token, or a recipe the visitor chose to
 * save, which holds settings and column names. The contact form also sends what the visitor
 * typed into it, and the form for lost keys sends an email address. Nothing here may hold rows or a file name.
 */
export type ApiCall =
  | { path: "checkout"; body: { plan: "pass" | "pro"; from: string; token: string } }
  | { path: "license/claim"; body: { session: string } }
  | { path: "license/activate"; body: { key: string } }
  | { path: "license/recover"; body: { email: string } }
  | { path: "license/refresh"; body: { token: string } }
  | { path: "contact"; body: { name: string; email: string; topic: string; message: string; captcha: string } }
  | { path: "contact/email"; body: { captcha: string } }
  | { path: "portal"; body: { token: string } }
  | { path: "recipes/list"; body: { token: string } }
  | { path: "recipes/save"; body: { token: string; id: string; name: string; body: string } }
  | { path: "recipes/delete"; body: { token: string; ids: string } };

export class ApiError extends UserError {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export async function call<T>({ path, body }: ApiCall): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new ApiError("Couldn’t reach the site. Check your connection and try again.", 0);
  }
  // Netlify answers this one itself, so there's no message of ours in it.
  if (response.status === 429) throw new ApiError("That’s too many tries in a short time. Wait a minute, then try again.", 429);
  const data = (await response.json().catch(() => ({}))) as { error?: string };
  if (!response.ok) throw new ApiError(data.error ?? "Something went wrong. Try again in a minute.", response.status);
  return data as T;
}
