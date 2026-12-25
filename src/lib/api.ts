import { UserError } from "./errors";

/**
 * The only place the site sends anything to a server. Values are limited to a plan, a page
 * address, a checkout session, a license key, or a token. Nothing here can hold a file.
 */
export type ApiCall =
  | { path: "checkout"; body: { plan: "pass" | "pro"; from: string } }
  | { path: "license/claim"; body: { session: string } }
  | { path: "license/activate"; body: { key: string } }
  | { path: "license/refresh"; body: { token: string } }
  | { path: "portal"; body: { token: string } };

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
  const data = (await response.json().catch(() => ({}))) as { error?: string };
  if (!response.ok) throw new ApiError(data.error ?? "Something went wrong. Try again in a minute.", response.status);
  return data as T;
}
