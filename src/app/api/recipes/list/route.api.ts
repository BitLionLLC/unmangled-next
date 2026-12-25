import { endpoint } from "@/server/http";
import { activeOwner } from "@/server/recipes";
import { store } from "@/server/store";

export const POST = endpoint("recipes-list", ["token"], async ({ token }) => ({ recipes: await store().listRecipes(await activeOwner(token)) }));
