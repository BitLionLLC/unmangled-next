"use client";

import { useEffect, useId, useState } from "react";
import { formatBytes, formatCount, plural } from "@/lib/format";
import { warmPdf } from "@/lib/pdf";
import { type Base64Options, type Base64Preview, type Base64Report, type Follow, withArticle } from "@/lib/tools/base64";
import { Check, Original } from "./parts";
import { PdfPages } from "./PdfPages";
import { type Next, type SettingsProps, ToolShell, type ToolUi } from "./ToolShell";

/** A small picture of a folder, drawn for this sample. */
const sample = () => {
  const canvas = document.createElement("canvas");
  canvas.width = 240;
  canvas.height = 160;
  const draw = canvas.getContext("2d")!;
  draw.fillStyle = "#0b5d3b";
  draw.fillRect(20, 24, 90, 30);
  draw.fillRect(20, 40, 200, 100);
  draw.fillStyle = "#ddf2e4";
  draw.fillRect(36, 60, 168, 64);
  draw.fillStyle = "#0b5d3b";
  draw.font = "bold 28px sans-serif";
  draw.fillText("Hello", 82, 102);
  return new File([canvas.toDataURL("image/png")], "sample-image.txt");
};

function Settings({ report, options, setOptions }: SettingsProps<Base64Report, Base64Options, Base64Preview>) {
  const id = useId();
  return (
    <div className="space-y-4">
      <div>
        <label htmlFor={id} className="mb-1 block font-semibold">File name</label>
        <input id={id} className="field w-full max-w-md" value={options.name} spellCheck={false} autoComplete="off" onChange={(e) => setOptions({ ...options, name: e.target.value })} />
        <p className="mt-1 text-quiet">The ending .{report.kind.extension} matches what’s inside, so your computer opens it with the right program.</p>
      </div>
      {report.stray > 0 && (
        <Check checked={options.skipStray} onChange={(skipStray) => setOptions({ ...options, skipStray })} hint="If something was lost or changed there, the file may be damaged. Check the preview.">
          Leave out {plural(report.stray, "character")} that can’t be Base64, and use the rest
        </Check>
      )}
    </div>
  );
}

/** An <img> can't run scripts, and the page's policy stops it loading anything else. */
function Picture({ blob }: { blob: Blob }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <p>This image can’t be shown here. It may be damaged or cut short. You can still download it.</p>;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- The picture exists only in memory.
    <img
      ref={(element) => {
        if (!element) return;
        const url = URL.createObjectURL(blob);
        element.src = url;
        return () => URL.revokeObjectURL(url);
      }}
      alt="The decoded image"
      data-testid="picture"
      onError={() => setFailed(true)}
      className="max-h-96 max-w-full rounded-md border border-rule bg-white"
    />
  );
}

function Preview({ report, preview }: { report: Base64Report; preview: Base64Preview }) {
  // The content never changes with the settings, so keep the first copy and don't draw it again.
  const [blob] = useState(preview.blob);
  return (
    <>
      <Original label="Before: the Base64 text" text={`${preview.before}${report.facts.bytes > preview.before.length ? "…" : ""}`} />
      <h3 className="mb-2 text-lg">After: {report.kind.name}</h3>
      {blob && report.kind.show === "image" && <Picture blob={blob} />}
      {blob && report.kind.show === "pdf" && <PdfPages blob={blob} />}
      {preview.text !== null && (
        <>
          <pre tabIndex={0} aria-label="Decoded text" data-testid="decoded" className="max-h-96 overflow-auto rounded-md border border-rule bg-page p-3 font-mono text-[0.9375rem]">{preview.text}</pre>
          <p className="mt-2 text-quiet">Shown as plain text, up to 3,000 characters. Nothing in it is run.</p>
        </>
      )}
      {report.kind.show === "none" && <p>This type of file can’t be previewed here. Download it to open it.</p>}
    </>
  );
}

const follow: Record<Follow, Pick<Next<Base64Options>, "to" | "text">> = {
  csv: { to: "columns", text: "The file is a CSV. Check that every row has the right number of columns." },
  json: { to: "json", text: "The file is JSON. Check that it’s valid." },
  xml: { to: "xml", text: "The file is XML. Turn it into a table." },
  edi850: { to: "edi850", text: "The file is an EDI purchase order. Read it in plain English." },
  edi855: { to: "edi855", text: "The file is an EDI order acknowledgment. See what the seller accepted." },
  edi856: { to: "edi856", text: "The file is an EDI ship notice. See what’s in each carton." },
  edi997: { to: "edi997", text: "The file is an EDI functional acknowledgment. See what was accepted." },
  edi810: { to: "edi810", text: "The file is an EDI invoice. Read it and check the total." },
};

export const base64Ui: ToolUi<Base64Report, Base64Options, Base64Preview> = {
  id: "base64",
  sample,
  reads: { name: "Base64 text", accept: ".txt,.b64,.base64,.pem,.eml,.json,text/plain", paste: "Paste the Base64 text, or a whole data: address", pastedAs: "pasted.txt" },
  initialOptions: (r, previous) => previous ?? { name: `decoded.${r.kind.extension}`, skipStray: false },
  headline: (r) => `This is ${withArticle(r.kind.name)}, ${formatBytes(r.size)}.`,
  findings: (r) => [
    ...(r.cutShort ? [{ tone: "problem" as const, text: "The text stops partway through, so the end of the file is missing. Copy the whole text again if you can." }] : []),
    ...(r.stray
      ? [{ tone: "problem" as const, text: `${plural(r.stray, "character")} can’t be part of Base64. The first is at line ${formatCount(r.strayAt!.line)}, column ${formatCount(r.strayAt!.column)}.` }]
      : []),
    ...(!r.cutShort && !r.stray ? [{ tone: "ok" as const, text: "The Base64 text is complete and has no stray characters." }] : []),
    ...(r.claims ? [{ tone: "care" as const, text: `The text says it holds ${r.claims}, but the content is ${withArticle(r.kind.name)}. The content decides the file type here.` }] : []),
    ...(r.kind.risky ? [{ tone: "care" as const, text: "This kind of file can run code when you open it. Only open it if you trust where the text came from." }] : []),
    ...(r.urlSafe ? [{ tone: "ok" as const, text: "It uses the web address version of Base64, with - and _ in place of + and /. That was handled." }] : []),
  ],
  settingsTitle: "Name the file",
  Settings,
  Preview,
  outputRows: () => 0,
  rowsNoun: "",
  downloadLabel: (r) => `Download the ${r.kind.name}`,
  next: (r) => (r.kind.follow ? { ...follow[r.kind.follow], pass: "result" } : null),
};

export function Base64Tool() {
  useEffect(() => {
    const timer = setTimeout(() => void warmPdf().catch(() => {}), 300);
    return () => clearTimeout(timer);
  }, []);
  return <ToolShell ui={base64Ui} />;
}
