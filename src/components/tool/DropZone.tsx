"use client";

import { useEffect, useId, useRef, useState } from "react";
import { site } from "@/config/site";
import { formatCount } from "@/lib/format";

export function DropZone({
  onFile,
  onError,
  sample,
  unlocked,
}: {
  onFile(file: File): void;
  onError(message: string): void;
  sample(): File;
  unlocked: boolean;
}) {
  const [over, setOver] = useState(false);
  const [pasting, setPasting] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const text = useRef<HTMLTextAreaElement>(null);
  const id = useId();

  // Catch drops anywhere on the page. Otherwise a near miss makes the browser open the file.
  useEffect(() => {
    let depth = 0;
    const hasFile = (e: DragEvent) => e.dataTransfer?.types.includes("Files");
    const enter = (e: DragEvent) => {
      if (hasFile(e) && ++depth) setOver(true);
    };
    const leave = (e: DragEvent) => {
      if (hasFile(e) && --depth <= 0) setOver(false);
    };
    const hover = (e: DragEvent) => {
      if (hasFile(e)) e.preventDefault();
    };
    const drop = (e: DragEvent) => {
      if (!hasFile(e)) return;
      e.preventDefault();
      depth = 0;
      setOver(false);
      const files = e.dataTransfer!.files;
      if (files.length > 1) onError("Drop one file at a time.");
      else if (files.length === 1) onFile(files[0]);
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragleave", leave);
    window.addEventListener("dragover", hover);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("dragover", hover);
      window.removeEventListener("drop", drop);
    };
  }, [onFile, onError]);

  const usePasted = () => {
    const value = text.current?.value ?? "";
    if (!value.trim()) return onError("Paste some rows first, including the header row.");
    onFile(new File([value], "pasted.csv", { type: "text/csv" }));
  };

  return (
    <div className="p-4 sm:p-6">
      <div
        className={`drop flex min-h-64 flex-col items-center justify-center gap-4 rounded-md border-2 border-dashed px-4 py-8 text-center ${over ? "border-action bg-now-bg" : "border-edge bg-page"}`}
      >
        <p className="text-2xl font-bold">{over ? "Let go to check this file" : "Drop your CSV here"}</p>
        <input
          ref={input}
          id={id}
          type="file"
          accept=".csv,.tsv,.txt,.tab,text/csv,text/plain,text/tab-separated-values"
          className="sr-only"
          tabIndex={-1}
          aria-label="Choose a CSV file"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) onFile(file);
          }}
        />
        <button type="button" className="btn btn-main text-lg" onClick={() => input.current?.click()}>
          Choose a file
        </button>
        <p className="flex flex-wrap justify-center gap-x-6 gap-y-1">
          <button type="button" className="btn-link" aria-expanded={pasting} onClick={() => setPasting(!pasting)}>
            Paste text instead
          </button>
          <button type="button" className="btn-link" onClick={() => onFile(sample())}>
            Try sample data
          </button>
        </p>
      </div>
      {pasting && (
        <div className="mt-4">
          <label htmlFor={`${id}-text`} className="mb-1 block font-semibold">
            Paste your rows, including the header
          </label>
          <textarea
            ref={text}
            id={`${id}-text`}
            rows={6}
            spellCheck={false}
            autoComplete="off"
            className="field w-full py-2 font-mono text-[0.9375rem]"
          />
          <button type="button" className="btn btn-plain mt-2" onClick={usePasted}>
            Check this text
          </button>
        </div>
      )}
      <p className="mt-4 text-quiet">
        Your file stays on this device.{" "}
        {unlocked
          ? "Your license is active, so downloads have no row limit."
          : `Checking and previewing are free for any size, and so are downloads up to ${formatCount(site.freeRows)} rows. Bigger downloads need a $${site.pass.priceUsd} pass.`}
      </p>
    </div>
  );
}
