import { formatBytes, formatCount, plural } from "@/lib/format";
import type { OutputFile, Summary } from "@/lib/tools/types";

/** A finished file with an address it can be downloaded from. */
export type Ready = OutputFile & { url: string };

export const countsOf = (summary: Summary): [label: string, rows: number][] =>
  summary.counts ?? [
    ["Rows read", summary.read],
    ["Rows changed", summary.changed],
    ["Rows removed", summary.removed],
    ["Rows skipped", summary.skipped],
    ["Rows written", summary.written],
  ];

export const summaryLines = (summary: Summary) => [
  ...countsOf(summary).map(([label, rows]) => `${label}: ${formatCount(rows)}`),
  ...summary.notes.map((note) => `- ${note}`),
];

export const fileLine = (file: OutputFile) => `${file.name}: ${file.rows === null ? formatBytes(file.blob.size) : plural(file.rows, "row")}`;

export function save({ url, name }: { url: string; name: string }) {
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
}

export function SaveSummary({ text, name }: { text: string; name: string }) {
  const saveText = () => {
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    save({ url, name });
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };
  return (
    <button type="button" className="btn btn-plain" onClick={saveText}>
      Save this summary
    </button>
  );
}

export function FileLinks({ files }: { files: Ready[] }) {
  return (
    <ul className="mt-4 max-h-72 divide-y divide-rule overflow-y-auto rounded-md border border-rule">
      {files.map((file) => (
        <li key={file.name} className="flex flex-wrap items-baseline justify-between gap-x-4 px-4 py-2">
          <a href={file.url} download={file.name} className="min-w-0 py-1 break-all font-mono">
            {file.name}
          </a>
          <span className="text-quiet">
            {file.rows !== null && `${plural(file.rows, "row")}, `}
            {formatBytes(file.blob.size)}
          </span>
        </li>
      ))}
    </ul>
  );
}
