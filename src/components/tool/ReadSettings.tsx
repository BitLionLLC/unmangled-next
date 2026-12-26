"use client";

import type { Delimiter, ReadOptions } from "@/lib/csv/read";
import type { Encoding } from "@/lib/csv/source";
import { encodingNames } from "@/lib/tools/shared";
import type { FileFacts } from "@/lib/tools/types";

const delimiterNames: Record<Delimiter, string> = { ",": "Comma", ";": "Semicolon", "\t": "Tab", "|": "Pipe" };

/** For files where only the text encoding can be in doubt. */
export function EncodingChoice({ encoding, onChange }: { encoding: Encoding; onChange(encoding: Encoding): void }) {
  return (
    <details className="mt-2">
      <summary className="inline-block py-1 text-quiet">
        Read as {encodingNames[encoding]}. <span className="text-action underline underline-offset-3">Change</span>
      </summary>
      <label className="mt-2 block">
        <span className="mb-1 block font-semibold">Text encoding</span>
        <select className="field" value={encoding} onChange={(e) => onChange(e.target.value as Encoding)}>
          {Object.entries(encodingNames).map(([value, name]) => (
            <option key={value} value={value}>{name}</option>
          ))}
        </select>
      </label>
    </details>
  );
}

/** For Excel workbooks, where the sheet is the only thing in doubt. */
export function SheetPicker({ sheets, sheet, onChange }: { sheets: string[]; sheet: string; onChange(sheet: string): void }) {
  if (sheets.length < 2) return <p className="mt-2 py-1 break-words text-quiet">Read from the sheet “{sheet}”.</p>;
  return (
    <label className="mt-2 block">
      <span className="mb-1 block font-semibold">Sheet</span>
      <select className="field max-w-full" value={sheet} onChange={(e) => onChange(e.target.value)}>
        {sheets.map((name) => <option key={name}>{name}</option>)}
      </select>
    </label>
  );
}

export function ReadSettings({
  facts,
  read,
  onChange,
}: {
  facts: FileFacts;
  read: ReadOptions;
  onChange(read: ReadOptions): void;
}) {
  return (
    <details className="mt-2">
      <summary className="inline-block py-1 text-quiet">
        Read as {encodingNames[facts.encoding]}, separated by {delimiterNames[facts.delimiter].toLowerCase()}.{" "}
        <span className="text-action underline underline-offset-3">Change</span>
      </summary>
      <div className="mt-2 flex flex-wrap gap-4">
        <label>
          <span className="mb-1 block font-semibold">Text encoding</span>
          <select
            className="field"
            value={facts.encoding}
            onChange={(e) => onChange({ encoding: e.target.value as Encoding, delimiter: read.delimiter })}
          >
            {Object.entries(encodingNames).map(([value, name]) => (
              <option key={value} value={value}>{name}</option>
            ))}
          </select>
        </label>
        <label>
          <span className="mb-1 block font-semibold">Separator</span>
          <select
            className="field"
            value={facts.delimiter}
            onChange={(e) => onChange({ encoding: read.encoding, delimiter: e.target.value as Delimiter })}
          >
            {Object.entries(delimiterNames).map(([value, name]) => (
              <option key={value} value={value}>{name}</option>
            ))}
          </select>
        </label>
      </div>
    </details>
  );
}
