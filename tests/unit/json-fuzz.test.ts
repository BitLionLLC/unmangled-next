import { describe, expect, it } from "vitest";
import { quietContext } from "@/lib/csv/source";
import { JsonObject, type JsonValue, LongNumber, readLoose, relayout } from "@/lib/json/loose";

/** A small repeatable random generator, so a failure can be run again. */
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TEXTS = ["", "a", "Desk lamp", 'say "hi", ok', "it's", "a,b}]", "// not a comment", "line\nbreak", "tab\t", "back\\slash", "é 東京 😀", "007", "null", ": ,", "#1", "\u0001"];

function make(next: () => number, depth = 0): unknown {
  const pick = next();
  if (depth > 3 || pick < 0.5) {
    if (pick < 0.25) return TEXTS[Math.floor(next() * TEXTS.length)];
    if (pick < 0.4) return Math.round((next() - 0.5) * 1e6) / (next() < 0.5 ? 1 : 100);
    return [true, false, null][Math.floor(next() * 3)];
  }
  const size = Math.floor(next() * 5);
  if (pick < 0.75) return Array.from({ length: size }, () => make(next, depth + 1));
  return Object.fromEntries(Array.from({ length: size }, (_, i) => [`${TEXTS[Math.floor(next() * TEXTS.length)]}${i}`, make(next, depth + 1)]));
}

const plain = (value: JsonValue): unknown =>
  value instanceof JsonObject ? Object.fromEntries(value.keys.map((k, i) => [k, plain(value.values[i])])) : Array.isArray(value) ? value.map(plain) : value instanceof LongNumber ? Number(value.raw) : value;

const apply = (text: string, edits: { start: number; end: number; text: string }[]) => {
  let out = "";
  let at = 0;
  for (const e of edits) {
    expect(e.start).toBeGreaterThanOrEqual(at);
    out += text.slice(at, e.start) + e.text;
    at = e.end;
  }
  return out + text.slice(at);
};

describe("JSON reader against the browser's own parser", () => {
  it("never changes valid JSON, and reads the same values", async () => {
    const next = random(1);
    for (let n = 0; n < 4000; n++) {
      const value = [make(next)];
      const text = JSON.stringify(value, null, n % 3);
      const result = await readLoose(text, quietContext);
      expect(result.edits, text).toEqual([]);
      expect(result.values.map(plain)[0]).toEqual(value);
      let out = "";
      await relayout(text, n % 2 === 0, (part) => (out += part), quietContext);
      expect(JSON.parse(out)).toEqual(value);
    }
  });

  it("restores the original values after common damage", async () => {
    const next = random(2);
    const damage: [string, (json: string) => string][] = [
      ["trailing commas", (s) => s.replace(/([^\s[{,])(\s*\n\s*[}\]])/g, "$1,$2")],
      ["comments", (s) => s.replace(/,\n/g, ", // note, \"x\": 1\n").replace(/\[\n/g, "[ /* it's */\n")],
      ["unquoted keys", (s) => s.replace(/"([a-z]\d)":/g, "$1:")],
      ["single quotes", (s) => s.replace(/"([A-Za-z0-9 ]*)"/g, "'$1'")],
      ["missing commas", (s) => s.replace(/,\n/g, "\n")],
      ["cut short", (s) => s.replace(/[\s}\]]+$/, "")],
    ];
    for (const [name, break_] of damage)
      for (let n = 0; n < 600; n++) {
        // Awkward text is tested above; here it would make the damage itself ambiguous.
        const value = JSON.parse(JSON.stringify([make(next), { a1: "x", b2: [1, "y"] }]).replaceAll(/\\.|[,}\]:#/](?=[^"[\]{}]*"[,}\]:])/g, "_").replace(/^.*$/s, (s) => { try { JSON.parse(s); return s; } catch { return '[{"a1":"x","b2":[1,"y"]}]'; } }));
        const text = break_(JSON.stringify(value, null, 2));
        const { edits, stuck } = await readLoose(text, quietContext);
        expect(stuck, `${name}: ${text}`).toBeNull();
        expect(JSON.parse(apply(text, edits)), `${name}: ${text}`).toEqual(value);
      }
  });

  it("always finishes, and never overlaps changes, whatever the text", async () => {
    const next = random(3);
    const bits = ['"', "'", "{", "}", "[", "]", ",", ":", "\n", " ", "a", "1", "0", "-", ".", "\\", "//", "/*", "*/", "#", "null", "True", "“", "”", "=", ";", "(", ")", "…", "```"];
    let repaired = 0;
    for (let n = 0; n < 20_000; n++) {
      const text = `{${Array.from({ length: 1 + Math.floor(next() * 14) }, () => bits[Math.floor(next() * bits.length)]).join("")}`;
      const { edits, stuck } = await readLoose(text, quietContext);
      const out = apply(text, edits);
      if (stuck !== null) continue;
      repaired++;
      expect(() => JSON.parse(out), `${JSON.stringify(text)} became ${JSON.stringify(out)}`).not.toThrow();
    }
    expect(repaired).toBeGreaterThan(5000);
  });
});
