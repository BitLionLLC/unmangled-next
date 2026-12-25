import Link from "next/link";
import { type ReactNode, useId } from "react";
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
