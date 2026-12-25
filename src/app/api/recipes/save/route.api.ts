import { limits } from "@/config/site";
import { endpoint, RequestError } from "@/server/http";
import { activeOwner, isRecipeId } from "@/server/recipes";
import { store } from "@/server/store";

/** Whether this is a list of steps with a format version. The browser checks each step when it reads them. */
function isBody(text: string): boolean {
  try {
    const body = JSON.parse(text) as { version?: unknown; steps?: unknown } | null;
    return typeof body?.version === "number" && Array.isArray(body.steps) && body.steps.length > 0;
  } catch {
    return false;
  }
}

/** Safe to repeat: the same ID is stored once. */
export const POST = endpoint(
  "recipes-save",
  ["token", "id", "name", "body"],
  async ({ token, id, name, body }) => {
    if (!isRecipeId(id) || !name.trim() || name.length > limits.recipeName || !isBody(body)) throw new RequestError("That recipe isn’t valid.");
    if (body.length > limits.recipeChars) throw new RequestError("This recipe has too many settings to store with your license.", 413);
    const saved = await store().saveRecipe(await activeOwner(token), { id, name, body }, limits.recipes);
    if (!saved) throw new RequestError(`Your license already holds ${limits.recipes} recipes. Delete one first.`, 409);
    return {};
  },
  // Quotes inside the recipe are escaped once more on the way here.
  limits.recipeChars * 2 + 4_000,
);
