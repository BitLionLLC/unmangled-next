/** Rough shape of a value. Used to tell a broken line from a genuinely short row. */
export type Kind = "number" | "date" | "email" | "url" | "code" | "text";

export function kindOf(value: string): Kind | null {
  const v = value.trim();
  if (!v) return null;
  if (/^[+-]?[$€£]?\d[\d,]*(\.\d+)?%?$/.test(v)) return "number";
  if (/^\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}([ T].*)?$/.test(v)) return "date";
  if (/^\S+@\S+\.\S+$/.test(v)) return "email";
  if (/^https?:\/\//i.test(v)) return "url";
  if (/^\S*\d\S*$/.test(v)) return "code";
  return "text";
}

/** The kind most values in each column share, or null when there is no clear winner. */
export function columnKinds(rows: string[][], columns: number): (Kind | null)[] {
  return Array.from({ length: columns }, (_, i) => {
    const counts = new Map<Kind, number>();
    let filled = 0;
    for (const row of rows) {
      const kind = kindOf(row[i] ?? "");
      if (!kind) continue;
      filled++;
      counts.set(kind, (counts.get(kind) ?? 0) + 1);
    }
    const [kind, count] = [...counts].sort((a, b) => b[1] - a[1])[0] ?? [null, 0];
    return filled > 0 && count / filled >= 0.8 ? kind : null;
  });
}
