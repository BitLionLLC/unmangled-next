import { endpoint, RequestError } from "@/server/http";
import { isRecipeId, recipeOwner } from "@/server/recipes";
import { store } from "@/server/store";

/** Takes IDs separated by commas. Works after a subscription ends too, so nobody has to pay to delete their data. */
export const POST = endpoint(
  "recipes-delete",
  ["token", "ids"],
  async ({ token, ids }) => {
    const list = ids.split(",");
    if (!list.every(isRecipeId)) throw new RequestError("That request isn’t valid.");
    await store().deleteRecipes(recipeOwner(token), list);
    return {};
  },
  12_000,
);
