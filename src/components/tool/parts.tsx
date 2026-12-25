import Link from "next/link";
import { type ReactNode, useId } from "react";
import type { TableOptions } from "@/lib/tools/tables";
import { type ToolId, toolPath, tools } from "@/config/tools";

/** A scrollable table area that keyboard users can reach. */
export function TableFrame({ label, children, tall = true }: { label: string; children: ReactNode; tall?: boolean }) {
  return (
    <div role="region" aria-label={label} tabIndex={0} className={`overflow-auto rounded-md border border-rule ${tall ? "max-h-[28rem]" : ""}`}>
      {children}
    </div>
  );
}

/** Shows line breaks and other invisible characters, so changes can be seen. */
export function Visible({ text }: { text: string }) {
  if (!/[\r\n\t]/.test(text)) return <>{text}</>;
  return (
    <>
      {text.split(/(\r\n|\n|\r|\t)/).map((part, i) =>
        /^(\r\n|\n|\r)$/.test(part) ? (
          <span key={i} className="text-care" title="line break">↵ </span>
        ) : part === "\t" ? (
          <span key={i} className="text-care" title="tab">⇥ </span>
        ) : (
          part
        ),
      )}
    </>
  );
}

export function Choice({
  legend,
  value,
  options,
  onChange,
}: {
  legend: string;
  value: string;
  options: { value: string; label: ReactNode; hint?: string }[];
  onChange(value: string): void;
}) {
  const name = useId();
  return (
    <fieldset>
      <legend className="mb-1 font-semibold">{legend}</legend>
      {options.map((option) => (
        <label key={option.value} className="flex min-h-8 items-start gap-3 py-1">
          <input type="radio" className="mt-1" name={name} checked={value === option.value} onChange={() => onChange(option.value)} />
          <span>
            {option.label}
            {option.hint && <span className="block text-quiet">{option.hint}</span>}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

export function Check({
  checked,
  onChange,
  children,
  hint,
}: {
  checked: boolean;
  onChange(checked: boolean): void;
  children: ReactNode;
  hint?: string;
}) {
  return (
    <label className="flex min-h-8 items-start gap-3 py-1">
      <input type="checkbox" className="mt-1" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>
        {children}
        {hint && <span className="block text-quiet">{hint}</span>}
      </span>
    </label>
  );
}

export const ToolLink = ({ to, children }: { to: ToolId; children?: ReactNode }) => (
  <Link href={toolPath(to)}>{children ?? tools[to].short}</Link>
);

/** Checkboxes for picking columns by position. */
export function ColumnChecks({
  legend,
  hint,
  columns,
  value,
  onChange,
  required = true,
}: {
  legend: string;
  hint?: string;
  columns: { index: number; name: string }[];
  value: number[];
  onChange(value: number[]): void;
  /** Keeps at least one column checked. */
  required?: boolean;
}) {
  return (
    <fieldset className="min-w-0">
      <legend className="mb-1 font-semibold">{legend}</legend>
      {hint && <p className="mb-1 text-quiet">{hint}</p>}
      <div className="flex max-h-64 flex-wrap gap-x-6 overflow-y-auto">
        {columns.map(({ index, name }) => {
          const checked = value.includes(index);
          return (
            <Check
              key={index}
              checked={checked}
              onChange={(on) => {
                const next = on ? [...value, index].sort((a, b) => a - b) : value.filter((i) => i !== index);
                if (next.length || !required) onChange(next);
              }}
            >
              <span className="break-all">{name}</span>
            </Check>
          );
        })}
      </div>
    </fieldset>
  );
}

/** The switch every tool with untrusted cells offers. */
export function FormulaCheck({ rows, exact, onChange, hint }: { rows: string | null; exact: boolean; onChange(exact: boolean): void; hint?: string }) {
  if (!rows) return null;
  return (
    <Check
      checked={!exact}
      onChange={(safe) => onChange(!safe)}
      hint={hint ?? "Adds an apostrophe to cells that a spreadsheet could run as a formula. Turn this off for an exact copy."}
    >
      Make formulas safe in {rows}
    </Check>
  );
}

/** Excel or CSV, for tools that make tables. */
export function FormatChoice<O extends TableOptions>({ options, onChange, many }: { options: O; onChange(options: O): void; many?: boolean }) {
  return (
    <div className="space-y-2">
      <Choice
        legend="Save as"
        value={options.format}
        onChange={(format) => onChange({ ...options, format: format as TableOptions["format"] })}
        options={[
          { value: "xlsx", label: "Excel workbook", hint: many ? "Each table gets its own sheet." : undefined },
          { value: "csv", label: "CSV", hint: many ? "Each table gets its own file." : undefined },
        ]}
      />
      {options.format === "csv" && <FormulaCheck rows="the CSV" exact={options.exact} onChange={(exact) => onChange({ ...options, exact })} />}
    </div>
  );
}

/** The original text, for the "before" side. */
export function Original({ label, text, open = false }: { label: string; text: string; open?: boolean }) {
  return (
    <details open={open} className="mb-4">
      <summary className="w-fit py-1 font-semibold">{label}</summary>
      <pre tabIndex={0} aria-label={label} className="mt-2 max-h-72 overflow-auto rounded-md border border-rule bg-page p-3 font-mono text-[0.9375rem]">{text}</pre>
    </details>
  );
}
