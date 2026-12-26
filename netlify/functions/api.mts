import { POST as refresh } from "../../src/app/api/license/refresh/route.api";
import { POST as deleteRecipes } from "../../src/app/api/recipes/delete/route.api";
import { POST as listRecipes } from "../../src/app/api/recipes/list/route.api";
import { POST as saveRecipe } from "../../src/app/api/recipes/save/route.api";
import { serve } from "../../src/server/routes";

/** Requests the site makes by itself for someone with a license. */
export default serve({ "license/refresh": refresh, "recipes/delete": deleteRecipes, "recipes/list": listRecipes, "recipes/save": saveRecipe });

export const config = {
  path: ["/api/license/refresh", "/api/recipes/delete", "/api/recipes/list", "/api/recipes/save"],
  // For each visitor. Opening the recipes page can send 100 recipes, one after another.
  rateLimit: { windowLimit: 200, windowSize: 60, aggregateBy: ["ip", "domain"] },
};
