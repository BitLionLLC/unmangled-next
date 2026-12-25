import { ApiError, call } from "./api";
import { proLicense } from "./license";
import type { Step } from "./recipes/steps";
import { addRecipe, currentRecipes, fromServer, keepRecipes, type Recipe, toBody } from "./recipes/store";

/*
 * Recipes are stored with the Pro license, so they're there on every device that uses it.
 * Each browser also keeps a copy, which is what the page shows and runs. A recipe that
 * couldn't be sent has no `account` and is sent the next time the recipes page opens.
 */

/** One at a time, so a slow answer can't bring back a recipe that was just deleted. */
let last: Promise<unknown> = Promise.resolve();
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const next = last.then(work);
  last = next.catch(() => {});
  return next;
}

const messageOf = (error: unknown) => (error instanceof ApiError ? error.message : "Something went wrong. Try again in a minute.");

async function send(recipe: Recipe, { token, account }: { token: string; account: string }) {
  await call({ path: "recipes/save", body: { token, id: recipe.id, name: recipe.name, body: toBody(recipe) } });
  keepRecipes(currentRecipes().map((r) => (r.id === recipe.id ? { ...r, account } : r)));
}

/** `problem` means it wasn't saved at all. `onlyHere` says why it's in this browser only. */
export function saveRecipe(name: string, steps: Step[]): Promise<{ problem?: string; onlyHere?: string }> {
  return inTurn(async () => {
    const recipe = addRecipe(name, steps);
    if (typeof recipe === "string") return { problem: recipe };
    const license = proLicense();
    if (!license) return { onlyHere: "There’s no Pro license on this device." };
    try {
      await send(recipe, license);
      return {};
    } catch (error) {
      return { onlyHere: messageOf(error) };
    }
  });
}

/** Brings this browser and the license's stored recipes together. Returns a problem, or null. */
export function syncRecipes(): Promise<string | null> {
  return inTurn(async () => {
    const license = proLicense();
    if (!license?.active) return null;
    try {
      const { recipes } = await call<{ recipes: Parameters<typeof fromServer>[0] }>({ path: "recipes/list", body: { token: license.token } });
      const stored = fromServer(recipes, license.account);
      // One marked as stored that the server no longer has was deleted on another device.
      const unsent = currentRecipes().filter((r) => r.account !== license.account && !stored.some((s) => s.id === r.id));
      if (!keepRecipes([...stored, ...unsent])) return "This browser has no room for your recipes.";
      for (const recipe of unsent) await send(recipe, license);
      return null;
    } catch (error) {
      return messageOf(error);
    }
  });
}

/**
 * Deletes recipes here and from the server. If the server can't be reached, nothing is
 * deleted. `onlyHere` means a stored copy remains, because its license isn't on this device.
 */
export function deleteRecipes(ids: string[]): Promise<{ problem?: string; onlyHere?: boolean }> {
  return inTurn(async () => {
    const license = proLicense();
    const stored = currentRecipes().filter((r) => ids.includes(r.id) && r.account);
    const mine = stored.filter((r) => r.account === license?.account).map((r) => r.id);
    let onlyHere = mine.length < stored.length;
    if (license && mine.length) {
      try {
        await call({ path: "recipes/delete", body: { token: license.token, ids: mine.join() } });
      } catch (error) {
        // Too old a license to prove whose recipes these are.
        if (!(error instanceof ApiError && error.status === 410)) return { problem: `Nothing was deleted. ${messageOf(error)}` };
        onlyHere = true;
      }
    }
    keepRecipes(currentRecipes().filter((r) => !ids.includes(r.id)));
    return { onlyHere };
  });
}

export const STILL_STORED = "Deleted from this browser. A copy is still stored with the license it was saved under. To delete that too, use that license here, then delete the recipe.";
