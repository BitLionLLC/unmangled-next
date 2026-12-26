"use client";

import Link from "next/link";
import { useState } from "react";
import { limits, site } from "@/config/site";
import { tools } from "@/config/tools";
import { useLicense } from "@/lib/license";
import { saveRecipe } from "@/lib/recipe-sync";
import { describeStep, type Step } from "@/lib/recipes/steps";

export function StepList({ steps }: { steps: Step[] }) {
  return (
    <ol className="list-decimal space-y-1 pl-6">
      {steps.map((step, i) => (
        <li key={i} className="break-words">
          <strong>{tools[step.tool].short}:</strong> {describeStep(step)}
        </li>
      ))}
    </ol>
  );
}

/** Offered once the work is done. Saving is part of Pro. */
export function SaveRecipe({ steps }: { steps: Step[] }) {
  const license = useLicense();
  const [saved, setSaved] = useState<{ onlyHere?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pro = license?.active && license.plan === "pro";
  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = String(new FormData(event.currentTarget).get("recipe") ?? "").trim();
    if (!name) return setError("Give the recipe a name first.");
    setBusy(true);
    const { problem, onlyHere } = await saveRecipe(name, steps);
    setBusy(false);
    setError(problem ?? null);
    if (!problem) setSaved({ onlyHere });
  };
  return (
    <div className="mt-6 border-t border-rule pt-5" data-testid="save-recipe">
      <h3 className="text-lg">Doing this again?</h3>
      {!pro ? (
        <p className="mt-1 max-w-[60ch]">
          Pro saves {steps.length > 1 ? `these ${steps.length} steps` : "these settings"} as a recipe you can run on new files, for ${site.pro.priceUsd} per month. <Link href="/pricing">See Pro</Link>.
        </p>
      ) : saved ? (
        <p role="status" className="mt-1">
          {saved.onlyHere ? `Saved in this browser only, for now. ${saved.onlyHere} It’s sent again when you open your recipes.` : "Saved with your license."} <Link href="/recipes">Go to your recipes</Link>.
        </p>
      ) : (
        <form onSubmit={(e) => void submit(e)} className="mt-1">
          <p className="mb-3 max-w-[60ch]">Save {steps.length > 1 ? "these steps" : "this step"} as a recipe, and run {steps.length > 1 ? "them" : "it"} on new files.</p>
          <StepList steps={steps} />
          <div className="mt-3 flex flex-wrap items-end gap-3">
            <label>
              <span className="mb-1 block font-semibold">Recipe name</span>
              <input name="recipe" maxLength={limits.recipeName} autoComplete="off" className="field w-72 max-w-full" aria-describedby={error ? "recipe-error" : undefined} />
            </label>
            <button type="submit" className="btn btn-plain" disabled={busy}>{busy ? "Saving…" : "Save recipe"}</button>
          </div>
          <p className="mt-2 max-w-[60ch] text-quiet">The name, settings, and names of columns and sheets, and any text you typed to fill columns, are stored on our server with your license, so you can use the recipe on your other devices. Your rows and file names aren’t sent.</p>
          {error && <p id="recipe-error" role="alert" className="mt-2 text-was">{error}</p>}
        </form>
      )}
    </div>
  );
}
