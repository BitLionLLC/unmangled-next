"use client";

import { useSyncExternalStore } from "react";
import { limits } from "@/config/site";
import { describeStep, repeatable, type Step } from "./steps";

/**
 * Holds settings and column names, and nothing from the rows. This browser keeps a copy so
 * that recipes run without a connection. src/lib/recipe-sync.ts stores them with the license.
 */
export interface Recipe {
  id: string;
  name: string;
  steps: Step[];
  /** The subscription this recipe is stored with. Missing while it's only in this browser. */
  account?: string;
}

const NAME = "recipes";
const VERSION = 1;
const none: Recipe[] = [];
const listeners = new Set<() => void>();
let cache: { raw: string | null; recipes: Recipe[] } = { raw: null, recipes: none };

/** Leaves out anything this version can't read, so one bad entry can't break the page. */
export function readRecipes(raw: string | null): Recipe[] {
  try {
    const saved = JSON.parse(raw ?? "null") as { version: number; recipes: Recipe[] } | null;
    if (saved?.version !== VERSION || !Array.isArray(saved.recipes)) return none;
    return saved.recipes.filter((recipe) => {
      try {
        return typeof recipe.id === "string" && typeof recipe.name === "string" && recipe.steps.length > 0 && recipe.steps.every((s) => repeatable(s.tool) && describeStep(s));
      } catch {
        return false;
      }
    });
  } catch {
    return none;
  }
}

/** The steps in the form the server keeps. */
export const toBody = ({ steps }: Recipe) => JSON.stringify({ version: VERSION, steps });

/** Reads what the server sent, leaving out anything this version can't use. */
export function fromServer(stored: { id: string; name: string; body: string }[], account: string): Recipe[] {
  const recipes = stored.flatMap(({ id, name, body }) => {
    try {
      const { version, steps } = JSON.parse(body) as { version: number; steps: Step[] };
      return version === VERSION ? [{ id, name, steps, account }] : [];
    } catch {
      return [];
    }
  });
  return readRecipes(JSON.stringify({ version: VERSION, recipes }));
}

export function currentRecipes(): Recipe[] {
  const raw = localStorage.getItem(NAME);
  if (raw !== cache.raw) cache = { raw, recipes: readRecipes(raw) };
  return cache.recipes;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

export const useRecipes = () => useSyncExternalStore(subscribe, currentRecipes, () => none);

/** False when the browser has no room. */
export function keepRecipes(recipes: Recipe[]): boolean {
  try {
    if (recipes.length) localStorage.setItem(NAME, JSON.stringify({ version: VERSION, recipes }));
    else localStorage.removeItem(NAME);
  } catch {
    return false;
  }
  listeners.forEach((listener) => listener());
  return true;
}

/** Adds a recipe to this browser. Returns the problem as text if it can't be saved. */
export function addRecipe(name: string, steps: Step[]): Recipe | string {
  const recipes = currentRecipes();
  if (recipes.length >= limits.recipes) return `You already have ${limits.recipes} recipes. Delete one first.`;
  if (recipes.some((r) => r.name.toLowerCase() === name.toLowerCase())) return "You already have a recipe with this name. Choose another.";
  const recipe = { id: crypto.randomUUID(), name, steps };
  return keepRecipes([...recipes, recipe]) ? recipe : "This browser has no room to save the recipe.";
}
