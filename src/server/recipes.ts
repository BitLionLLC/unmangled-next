import { licenseSecret } from "./env";
import { RequestError } from "./http";
import { readToken, refusal } from "./license";
import { store } from "./store";

/** Whose recipes a token may touch: the ID of its Pro subscription. */
export function recipeOwner(token: string): string {
  const body = readToken(token, licenseSecret());
  if (!body) throw new RequestError("This license has expired. Enter your license key again.", 410);
  if (body.plan !== "pro") throw new RequestError("Saved recipes are part of Pro.", 422);
  return body.ref;
}

/** The same, for things that need a subscription that is still paid for. */
export async function activeOwner(token: string): Promise<string> {
  const ref = recipeOwner(token);
  const reason = refusal(await store().getPurchase(ref));
  if (reason) throw new RequestError(reason, 410);
  return ref;
}

export const isRecipeId = (id: string) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id);
