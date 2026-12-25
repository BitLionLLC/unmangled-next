"use client";

import { useSyncExternalStore } from "react";
import { limits } from "@/config/site";
import { describeStep, repeatable, type Step } from "./steps";

/** Kept in this browser only. Holds settings and column names, and nothing from the rows. */
export interface Recipe {
  id: string;
  name: string;
  steps: Step[];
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

function snapshot(): Recipe[] {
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

export const useRecipes = () => useSyncExternalStore(subscribe, snapshot, () => none);

function store(recipes: Recipe[]): boolean {
  try {
    if (recipes.length) localStorage.setItem(NAME, JSON.stringify({ version: VERSION, recipes }));
    else localStorage.removeItem(NAME);
  } catch {
    return false;
  }
  listeners.forEach((listener) => listener());
  return true;
}

/** Returns why it couldn't be saved, or null. */
export function saveRecipe(name: string, steps: Step[]): string | null {
  const recipes = snapshot();
  if (recipes.length >= limits.recipes) return `This browser already holds ${limits.recipes} recipes. Delete one first.`;
  if (recipes.some((r) => r.name.toLowerCase() === name.toLowerCase())) return "You already have a recipe with this name. Choose another.";
  return store([...recipes, { id: crypto.randomUUID(), name, steps }]) ? null : "This browser has no room to save the recipe.";
}

export const deleteRecipe = (id: string) => store(snapshot().filter((r) => r.id !== id));
export const deleteAllRecipes = () => store([]);
