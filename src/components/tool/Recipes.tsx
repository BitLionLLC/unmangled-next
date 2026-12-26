"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { limits, site } from "@/config/site";
import { formatCount, plural } from "@/lib/format";
import { useLicense } from "@/lib/license";
import { deleteRecipes, STILL_STORED, syncRecipes } from "@/lib/recipe-sync";
import { type Recipe, useRecipes } from "@/lib/recipes/store";
import { type Kind, opensWorkbooks, reads } from "@/lib/recipes/steps";
import { warmWorker } from "@/lib/worker/client";
import { headlineFor, uiFor } from "./all";
import { acceptFor } from "./DropZone";
import { RunBusy, RunResults } from "./RunResults";
import { StepList } from "./SaveRecipe";
import { useRun } from "./useRun";

const kindName: Record<Kind, string> = { csv: "CSV", json: "JSON", xml: "XML", edi: "EDI", text: "Base64", bank: "bank" };

/** The recipes stored with the license, each with a place to run it. */
export function Recipes() {
  const recipes = useRecipes();
  const license = useLicense();
  const pro = Boolean(license?.active && license.plan === "pro");
  const [open, setOpen] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);

  // Runs again if a license is entered in another tab.
  useEffect(() => {
    let left = false;
    void syncRecipes().then((problem) => {
      if (left) return;
      setSyncing(false);
      setNotice(problem && `Your recipes couldn’t be updated from your license. ${problem}`);
    });
    return () => void (left = true);
  }, [pro]);

  // So a recipe still runs if the connection drops.
  useEffect(() => void warmWorker(), []);

  const message = <p role="status" className={notice ? "mb-4 max-w-[68ch]" : undefined}>{notice}</p>;
  if (!recipes.length)
    return pro && syncing ? (
      <p role="status">Getting your recipes…</p>
    ) : (
      <>
        {message}
        <div className="rounded-lg border border-edge bg-sheet p-5 sm:p-6">
          <h2 className="text-xl">No recipes saved yet</h2>
          <p className="mt-2 max-w-[60ch]">
            {pro ? (
              <>Use any tool, download the result, and choose <strong>Save recipe</strong> below it. <Link href="/#tools">Choose a tool</Link>.</>
            ) : (
              <>Saving recipes is part of Pro, ${site.pro.priceUsd} per month. You can try every step for free first. <Link href="/pricing">See Pro</Link>.</>
            )}
          </p>
        </div>
      </>
    );
  return (
    <>
      {message}
      {!pro && (
        <p className="mb-4 max-w-[68ch] border-l-4 border-care bg-care-bg px-3 py-2 text-care">
          Running recipes needs an active Pro license. Yours are kept. <Link href="/pricing">Subscribe or enter a key</Link>.
        </p>
      )}
      <ul className="space-y-5" aria-label="Saved recipes">
        {recipes.map((recipe) => (
          <li key={recipe.id} className="rounded-lg border border-edge bg-sheet p-5 sm:p-6">
            <OneRecipe recipe={recipe} pro={pro} open={open === recipe.id} onlyHere={pro && !syncing && !recipe.account} onOpen={(on) => setOpen(on ? recipe.id : null)} onNotice={setNotice} />
          </li>
        ))}
      </ul>
    </>
  );
}

function OneRecipe({ recipe, pro, open, onlyHere, onOpen, onNotice }: { recipe: Recipe; pro: boolean; open: boolean; onlyHere: boolean; onOpen(open: boolean): void; onNotice(notice: string | null): void }) {
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);
  const remove = async () => {
    setBusy(true);
    const { problem, onlyHere } = await deleteRecipes([recipe.id]);
    setBusy(false);
    onNotice(problem ?? (onlyHere ? STILL_STORED : null));
  };
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
        <h2 className="min-w-0 text-xl break-words">{recipe.name}</h2>
        {deleting ? (
          <span className="flex flex-wrap gap-4">
            <button type="button" className="btn-link" disabled={busy} onClick={() => void remove()}>Yes, delete this recipe</button>
            <button type="button" className="btn-link" onClick={() => setDeleting(false)}>Keep it</button>
          </span>
        ) : (
          <button type="button" className="btn-link" aria-label={`Delete ${recipe.name}`} onClick={() => setDeleting(true)}>Delete</button>
        )}
      </div>
      <div className="mt-2"><StepList steps={recipe.steps} /></div>
      {onlyHere && <p className="mt-2 text-quiet">Saved in this browser only. It isn’t stored with your license yet.</p>}
      {pro && !open && (
        <button type="button" className="btn btn-main mt-4" aria-label={`Run ${recipe.name}`} onClick={() => onOpen(true)}>
          Run on files
        </button>
      )}
      {pro && open && <RunRecipe recipe={recipe} onClose={() => onOpen(false)} />}
    </>
  );
}

function RunRecipe({ recipe, onClose }: { recipe: Recipe; onClose(): void }) {
  const run = useRun();
  const [names, setNames] = useState<string[]>([]);
  const [over, setOver] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const first = recipe.steps[0].tool;
  const kind = kindName[reads[first]];
  useEffect(() => button.current?.focus(), []);

  const start = (files: File[]) => {
    if (!files.length || run.busy) return;
    if (files.length > limits.batchFiles) return setError(`A recipe takes up to ${limits.batchFiles} files at once.`);
    setError(null);
    setNames(files.map((f) => f.name));
    void run.start(files.map((file) => ({ file })), recipe.steps);
  };
  // Catch near misses too. Otherwise the browser would open the file.
  useEffect(() => {
    const stop = (e: DragEvent) => e.dataTransfer?.types.includes("Files") && e.preventDefault();
    window.addEventListener("dragover", stop);
    window.addEventListener("drop", stop);
    return () => {
      window.removeEventListener("dragover", stop);
      window.removeEventListener("drop", stop);
    };
  }, []);

  return (
    <div className="mt-5 border-t border-rule pt-5">
      {run.busy && <div className="mb-5"><RunBusy busy={run.busy} names={names} onCancel={run.stop} /></div>}
      {run.results && (
        <RunResults
          run={run}
          results={run.results}
          name="recipe-results"
          headline={headlineFor}
          extra={<button type="button" className="btn btn-plain" onClick={run.clear}>Run on other files</button>}
        />
      )}
      {!run.busy && !run.results && (
        <div
          className={`flex min-h-48 flex-col items-center justify-center gap-4 rounded-md border-2 border-dashed px-4 py-8 text-center ${over ? "border-action bg-now-bg" : "border-edge bg-page"}`}
          onDragOver={() => setOver(true)}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            start([...e.dataTransfer.files]);
          }}
        >
          <p className="text-xl font-bold">{over ? "Let go to start" : `Drop ${kind} files here`}</p>
          <input
            ref={input}
            type="file"
            multiple
            accept={acceptFor(uiFor(first)?.reads, opensWorkbooks(first))}
            className="sr-only"
            tabIndex={-1}
            aria-label={`Choose files for ${recipe.name}`}
            onChange={(e) => {
              const files = [...(e.target.files ?? [])];
              e.target.value = "";
              start(files);
            }}
          />
          <button ref={button} type="button" className="btn btn-main" onClick={() => input.current?.click()}>Choose files</button>
          <p className="text-quiet">Up to {formatCount(limits.batchFiles)} files. They stay on this device, and {plural(recipe.steps.length, "step")} will run on each one.</p>
          <button type="button" className="btn-link" onClick={onClose}>Close</button>
        </div>
      )}
      {(error ?? run.error) && <p role="alert" className="mt-3 text-was">{error ?? run.error}</p>}
    </div>
  );
}
