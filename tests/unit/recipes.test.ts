import { describe, expect, it } from "vitest";
import type { ToolId } from "@/config/tools";
import { toolList } from "@/config/tools";
import { quietContext } from "@/lib/csv/source";
import { CancelledError } from "@/lib/errors";
import { type Ask, type Job, runSteps } from "@/lib/recipes/run";
import { readRecipes } from "@/lib/recipes/store";
import { describeStep, findColumn, repeatable, type Step, toStep } from "@/lib/recipes/steps";
import type { AnalyzeOptions } from "@/lib/tools/types";
import { createHandler } from "@/lib/worker/handle";
import { fixtures, invoice, order, x12 } from "../fixtures";

const asker = (): Ask => {
  const handle = createHandler();
  return async <T,>(request: Parameters<typeof handle>[0]) => (await handle(request, quietContext)) as T;
};
const file = (name: string, content: string | Uint8Array) => new File([content as BlobPart], name);
const textOf = async (blob: Blob) => new TextDecoder("utf-8", { ignoreBOM: true }).decode(await blob.arrayBuffer());

/** Makes a step the way a visitor does: open a file, then adjust the settings. */
async function step(tool: ToolId, from: File, read: AnalyzeOptions, options: unknown, pass?: number): Promise<Step> {
  const report = await asker()({ op: "analyze", tool, files: [from], read });
  return toStep(tool, report, read, typeof options === "function" ? options(report) : options, pass);
}
async function run(steps: Step[], files: (File | Job)[]) {
  const results = await runSteps(asker(), files.map((f) => (f instanceof File ? { file: f } : f)), steps, () => {});
  return Promise.all(results.map(async (r) => ({ ...r, out: Object.fromEntries(await Promise.all(r.outputs.map(async (o) => [o.name, await textOf(o.blob)] as const))) })));
}

const dedupe = { keep: "first", picks: { 0: 1 }, exact: false };
const iso = { style: "iso", order: {}, shortYears: "50", serials: "leave", exact: false };
const january = file("january.csv", "sku,name,added\nA1,Lamp,03/04/2026\nA1,Lamp again,03/04/2026\nB2,Shelf,25/12/2026\n");

describe("the recipe from the brief", () => {
  const make = async () => {
    const first = await step("duplicates", january, { columns: [0], trim: true }, dedupe);
    const second = await step("dates", january, { columns: [2] }, { ...iso, order: { 2: "dmy" } });
    const third = await step("split", january, {}, { by: "rows", rowsPerFile: 2, mbPerFile: 1, exact: false, bom: false });
    return [first, second, third];
  };
  it("removes duplicates by SKU, fixes dates, and splits, on files with other columns in another order", async () => {
    const february = file("february.csv", "added,qty,sku\n05/02/2026,1,C3\n06/02/2026,2, C3\n28/02/2026,3,D4\n01/02/2026,4,E5\n");
    const [r] = await run(await make(), [february]);
    expect(r.problem).toBeNull();
    expect(r.out).toEqual({
      "february-removed-rows.csv": expect.stringContaining("06/02/2026"),
      "february-part-1.csv": "added,qty,sku\n2026-02-05,1,C3\n2026-02-28,3,D4\n",
      "february-part-2.csv": "added,qty,sku\n2026-02-01,4,E5\n",
    });
    expect(r.steps.map((s) => s.summary.written)).toEqual([3, 3, 3]);
  });
  it("describes every step in plain English", async () => {
    expect((await make()).map(describeStep)).toEqual([
      "match by sku, keep the first row",
      "write added as 2026-03-04, read unclear dates in added as day first",
      "2 rows in each file",
    ]);
  });
  it("stops a file without the column, and still does the others", async () => {
    const results = await run(await make(), [file("odd.csv", "item,added\nX,01/01/2026\n"), january]);
    expect(results[0]).toMatchObject({ problem: { tool: "duplicates", message: "This file has no “sku” column, which the settings use." }, outputs: [], steps: [] });
    expect(results[1].problem).toBeNull();
  });
  it("keeps nothing from a file that stops at a later step", async () => {
    const [r] = await run(await make(), [file("late.csv", "sku,when\nA,1\nA,1\n")]);
    expect(r).toMatchObject({ problem: { tool: "dates" }, outputs: [], look: null });
  });
});

describe("dates are never guessed", () => {
  it("stops when a file raises a question the settings don't answer", async () => {
    const clear = file("clear.csv", "id,day\n1,25/12/2026\n");
    const saved = await step("dates", clear, {}, iso);
    const [r] = await run([saved], [file("unclear.csv", "id,day\n1,03/04/2026\n")]);
    expect(r.problem?.message).toContain("unclear dates in day");
  });
  it("stops when the file's own dates contradict the saved answer", async () => {
    const saved = await step("dates", january, { columns: [2] }, { ...iso, order: { 2: "dmy" } });
    const [r] = await run([saved], [file("us.csv", "sku,added\n1,03/04/2026\n2,12/25/2026\n")]);
    expect(r.problem?.message).toContain("are month first");
  });
});

describe("settings that adapt, and say so", () => {
  it("finds columns by name, however they are spelled, and tells repeated names apart", () => {
    expect(findColumn(["b", "a", "a"], { name: "a", nth: 1 })).toBe(2);
    expect(findColumn(["Order ID", "x"], { name: "order_id", nth: 0 })).toBe(0);
    expect(findColumn(["Order ID", "order-id"], { name: "order_id", nth: 0 })).toBeNull();
    expect(findColumn(["a"], { name: "a", nth: 1 })).toBeNull();
    expect(findColumn(["###"], { name: "!!!", nth: 0 })).toBeNull();
  });
  it("mentions a column it matched by a similar name", async () => {
    const saved = await step("duplicates", january, { columns: [0] }, dedupe);
    const [r] = await run([saved], [file("x.csv", "SKU,n\nA,1\nA,2\n")]);
    expect(r.steps[0].notes).toEqual(["Used the column “SKU” for “sku”."]);
  });
  it("keeps a new column with leading zeros as text, but respects one left as a number", async () => {
    const from = file("a.csv", "zip,code\n02134,007\n");
    const saved = await step("zeros", from, {}, { textColumns: [0] });
    const ask = asker();
    const seen: unknown[] = [];
    const spy: Ask = (request, progress) => {
      if (request.op === "run") seen.push(request.options);
      return ask(request, progress);
    };
    const [r] = await runSteps(spy, [{ file: file("b.csv", "code,sku,zip\n008,00412,02134\n") }], [saved], () => {});
    expect(seen).toEqual([{ textColumns: [1, 2] }]);
    expect(r.steps[0].notes.join()).toContain("Also kept as text, because Excel would change it: sku");
  });
  it("uses a chosen encoding only for files that don't say their own", async () => {
    const saved = await step("encoding", file("old.csv", fixtures.windows1252), { encoding: "windows-1252" }, { repair: true, bom: false, exact: false });
    const [old, modern] = await run([saved], [file("old.csv", fixtures.windows1252), file("new.csv", "name\nZoë\n")]);
    expect(Object.values(old.out)[0]).toContain("Señor");
    expect(Object.values(modern.out)[0]).toBe("name\nZoë\n");
  });
  it("says which XML fields are missing or new", async () => {
    const xml = (fields: string) => `<c>${[1, 2].map((n) => `<p><sku>0${n}</sku>${fields}</p>`).join("")}</c>`;
    const options = (r: { records: { id: number }[]; fields: { key: string; label: string }[][] }) => ({ record: r.records[0].id, fields: r.fields[0].filter((f) => f.label !== "note").map((f) => f.key), join: "; ", format: "csv", exact: false });
    const saved = await step("xml", file("a.xml", xml("<price>5</price><note>n</note>")), {}, options);
    const [r, none] = await run([saved], [file("b.xml", xml("<note>n</note><color>red</color>")), file("c.xml", "<other><thing>1</thing></other>")]);
    expect(Object.values(r.out)[0]).toBe("\uFEFFsku\r\n01\r\n02\r\n");
    expect(r.steps[0].notes).toEqual(["Not in this file: price.", "This file has fields the settings don’t mention, and they were left out: color."]);
    expect(none.problem).not.toBeNull();
  });
  it("copes with JSON records that have no list, and stops when the records are elsewhere", async () => {
    const options = { source: "orders", lists: "rows", expand: "items", format: "csv", exact: false };
    const saved = await step("jsontable", file("a.json", '{"orders":[{"id":1,"items":[{"q":1},{"q":2}]}]}'), {}, options);
    const [r, other] = await run([saved], [file("b.json", '{"orders":[{"id":7}]}'), file("c.json", '{"sales":[{"id":7}]}')]);
    expect(Object.values(r.out)[0]).toBe("\uFEFFid\r\n7\r\n");
    expect(r.steps[0].notes[0]).toContain("has a “items” list");
    expect(other.problem?.message).toContain("no records in “orders”");
  });
});

describe("warnings a visitor would see on screen", () => {
  const notes = async (tool: ToolId, from: File, options: unknown, next: File) => (await run([await step(tool, from, {}, options)], [next]))[0].steps[0].notes.join(" ");
  it("are reported for every file in a batch", async () => {
    const save = { repair: true, bom: false, exact: false };
    expect(await notes("encoding", january, save, file("old.csv", fixtures.windows1252))).toContain("was read as Windows-1252");
    expect(await notes("zeros", january, { textColumns: [] }, file("x.csv", "id\n1.23457E+14\n"))).toContain("can’t be brought back");
    expect(await notes("split", january, { by: "rows", rowsPerFile: 5, mbPerFile: 1, ...save }, file("x.csv", "a,b\n1\n2,3\n"))).toContain("1 row has a different number of columns");
    expect(await notes("base64", file("a.txt", btoa("%PDF-1.4 x")), { name: "", skipStray: false }, file("b.txt", btoa("%PDF-1.4 yy").replace(/=*$/, "").slice(0, -2)))).toContain("the end of the file is missing");
    const table = { document: 0, everything: false, format: "csv", exact: false };
    expect(await notes("edi810", file("a.edi", x12("810", [invoice("60344")])), table, file("b.edi", x12("810", [invoice("99999")])))).toContain("totals don’t match the lines in INV-7731");
    expect(await notes("edi850", file("a.edi", x12("850", [order])), table, file("b.edi", x12("850", [order]).replace(/IEA[^]*/, "")))).not.toBe("");
  });
});

describe("batches", () => {
  it("uses hand-picked rows for the open file only", async () => {
    const read = { columns: [0] };
    const saved = await step("duplicates", january, read, dedupe);
    const [open, other] = await run([saved], [{ file: january, exact: { read, options: dedupe } }, january]);
    expect(Object.values(open.out)[0]).toContain("Lamp again");
    expect(Object.values(other.out)[0]).not.toContain("Lamp again");
  });
  it("never gives two results the same name", async () => {
    const saved = await step("encoding", january, {}, { repair: true, bom: false, exact: false });
    const results = await run([saved], [january, january, file("JANUARY.csv", "a\n1\n")]);
    expect(results.flatMap((r) => r.outputs.map((o) => o.name))).toEqual(["january-utf8.csv", "january-utf8 (2).csv", "JANUARY-utf8 (3).csv"]);
  });
  it("reports empty and broken files and goes on", async () => {
    const saved = await step("json", file("a.json", "{a:1}"), {}, { layout: "keep", words: "null", zeros: "text", show: 9 });
    const [empty, stuck, good] = await run([saved], [file("e.json", ""), file("s.json", "{:}"), file("g.json", "{b:2,}")]);
    expect(empty.problem).not.toBeNull();
    expect(stuck.problem).not.toBeNull();
    expect(good.out).toEqual({ "g-fixed.json": '{"b":2}' });
  });
  it("passes the line items of an EDI file on, and keeps its other tables", async () => {
    const edi = await step("edi850", file("po.edi", x12("850", [order])), {}, { document: 0, everything: false, format: "csv", exact: false }, 1);
    const split = await step("split", january, {}, { by: "rows", rowsPerFile: 1, mbPerFile: 1, exact: false, bom: false });
    const [r] = await run([edi, split], [file("po.edi", x12("850", [order]))]);
    expect(r.problem).toBeNull();
    expect(Object.keys(r.out).some((n) => /part-1/.test(n))).toBe(true);
    expect(Object.keys(r.out).some((n) => /order/i.test(n))).toBe(true);
    const wrong = await run([edi], [file("inv.edi", x12("810", [invoice("60380")]))]);
    expect(wrong[0].problem).not.toBeNull();
  });
  it("names decoded files after the original", async () => {
    const saved = await step("base64", file("a.txt", btoa("%PDF-1.4 x")), {}, { name: "mine.pdf", skipStray: false });
    const [a, b] = await run([saved], [file("scan.txt", btoa("%PDF-1.4 y")), file("photo.png.txt", btoa("\x89PNG\r\n\x1a\nrest"))]);
    expect([a, b].flatMap((r) => Object.keys(r.out))).toEqual(["scan.pdf", "photo.png"]);
  });
  it("stops when cancelled", async () => {
    const saved = await step("encoding", january, {}, { repair: true, bom: false, exact: false });
    let files = 0;
    await expect(runSteps(asker(), Array(5).fill({ file: january }), [saved], (i) => (files = i), () => files >= 2)).rejects.toBeInstanceOf(CancelledError);
    expect(files).toBe(2);
  });
});

describe("saved recipes", () => {
  it("survive storage, and unreadable ones are left out", async () => {
    const good = { id: "1", name: "Weekly", steps: [await step("duplicates", january, { columns: [0] }, dedupe)] };
    const raw = JSON.stringify({ version: 1, recipes: [good, { id: "2", name: "x", steps: [] }, { id: "3", name: "y", steps: [{ tool: "gone" }] }, { id: "4", name: "z", steps: [{ tool: "dates", read: {}, options: {} }] }, null] });
    expect(readRecipes(raw)).toEqual([good]);
    for (const bad of [null, "", "{", "[]", '{"version":2,"recipes":[]}', "7"]) expect(readRecipes(bad)).toEqual([]);
  });
  it("hold no cell values or file names", async () => {
    const secret = file("secret-name.csv", "sku,added\nsecret-cell,03/04/2026\nsecret-cell,25/12/2026\n");
    const steps = [await step("duplicates", secret, { columns: [0] }, dedupe), await step("dates", secret, {}, { ...iso, order: { 1: "dmy" } }), await step("zeros", secret, {}, { textColumns: [0] })];
    expect(JSON.stringify(steps)).not.toContain("secret");
  });
  it("cover every tool except those that already take several files", () => {
    expect(toolList.filter((t) => !repeatable(t.id)).map((t) => t.id)).toEqual(["merge", "compare", "lookup"]);
  });
});
