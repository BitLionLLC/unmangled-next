import { describe, expect, it } from "vitest";
import { type ToolId, toolList, tools } from "@/config/tools";
import { repairGarbled } from "@/lib/csv/garbled";
import { quietContext } from "@/lib/csv/source";
import { compare } from "@/lib/tools/compare";
import { dates, type DatesOptions, readDate } from "@/lib/tools/dates";
import { duplicates, type DuplicatesOptions } from "@/lib/tools/duplicates";
import { encoding } from "@/lib/tools/encoding";
import { matchColumns, merge, type MergeOptions } from "@/lib/tools/merge";
import { readMoney, shopify, type ShopifyOptions, toHandle } from "@/lib/tools/shopify";
import type { AnalyzeOptions, Tool } from "@/lib/tools/types";
import { fixtures, largeCsv } from "../fixtures";

type Input = Uint8Array | string;
async function runTool<S, R, O, P>(tool: Tool<S, R, O, P>, input: Input | Input[], options: O | ((r: R) => O), read: AnalyzeOptions = {}, maxRows = Infinity) {
  const files = (Array.isArray(input) ? input : [input]).map((c, i) => new File([c as BlobPart], `f${i + 1}.csv`));
  const { state, report } = await tool.analyze(files[0], read, quietContext, files);
  const all = typeof options === "function" ? (options as (r: R) => O)(report) : options;
  const preview = tool.preview(state, all);
  const result = await tool.run(files[0], state, { options: all, fileName: "f1.csv", maxRows }, quietContext, files);
  const out = Object.fromEntries(await Promise.all(result.files.map(async (f) => [f.name, new TextDecoder("utf-8", { ignoreBOM: true }).decode(await f.blob.arrayBuffer())] as const)));
  return { report, preview, summary: result.summary, out, first: Object.values(out)[0] };
}
const count = (s: { read: number; removed: number; skipped: number; written: number }) => s.removed + s.skipped + s.written;

const text = { repair: true, bom: false, exact: false };
describe("strange characters", () => {
  it("repairs text garbled once or twice and nothing else", async () => {
    const { report, first, summary } = await runTool(encoding, fixtures.garbled, text);
    expect(report).toMatchObject({ garbledRows: 2, lostRows: 1, firstLostLine: 4 });
    expect(first).toBe("id,name,note\n1,Zoë,It’s fine\n2,José,twice\n3,S\ufffdren,lost\n4,Ada,plain\n5,Łukasz,already right\n");
    expect(summary).toMatchObject({ read: 5, changed: 2, written: 5 });
    expect(summary.notes.join()).toContain("no longer in the file");
  });
  it("leaves correct text alone", () => {
    for (const ok of ["Zoë Müller", "« café »", "東京 Москва القاهرة", "Ángel Ñandú", "price: 5€", "naïve – “quoted”", "SÃO PAULO", "CAFÉ”", "Đà Nẵng"]) expect(repairGarbled(ok)).toBe(ok);
  });
  it("repairs every accented letter, sign, and emoji it could meet", () => {
    const decode = new TextDecoder("windows-1252");
    for (const original of ["é", "ü", "ñ", "à", "Ö", "ß", "’", "“", "–", "€", "Ł", "😀", "東京", "Привет"])
      expect(repairGarbled(decode.decode(new TextEncoder().encode(original)))).toBe(original);
  });
  it("recognizes older encodings and always says it guessed", async () => {
    for (const [file, name, word] of [[fixtures.windows1252, "windows-1252", "Señor"], [fixtures.cyrillic1251, "windows-1251", "Привет мир"], [fixtures.shiftJis, "shift_jis", "テスト"]] as const) {
      const { report, first } = await runTool(encoding, file, text);
      expect(report.facts).toMatchObject({ encoding: name, encodingGuessed: true });
      expect(first).toContain(word);
    }
  });
  it("can add the marker Excel looks for", async () => {
    expect((await runTool(encoding, fixtures.normal, { ...text, bom: true })).first.startsWith("\uFEFFid")).toBe(true);
  });
});

const dup: DuplicatesOptions = { keep: "first", picks: {}, exact: false };
const byEmail: AnalyzeOptions = { columns: [1], trim: true, ignoreCase: true };
describe("duplicate rows", () => {
  it("compares whole rows by default and saves what it removes", async () => {
    const { report, out, summary } = await runTool(duplicates, fixtures.repeated, dup);
    expect(report).toMatchObject({ groups: 1, duplicateRows: 1 });
    expect(out["f1-removed-rows.csv"]).toBe("line_number,id,email,phone\n4,1,ada@example.com,\n");
    expect(count(summary)).toBe(6);
  });
  it("keeps the first, last, fullest, or hand-picked row", async () => {
    const kept = async (o: Partial<DuplicatesOptions>) => (await runTool(duplicates, fixtures.repeated, { ...dup, ...o }, byEmail)).first.split("\n").slice(1, -1).map((l) => l[0]).join("");
    expect(await kept({ keep: "first" })).toBe("1245");
    expect(await kept({ keep: "last" })).toBe("2345");
    expect(await kept({ keep: "fullest" })).toBe("2345");
    expect(await kept({ picks: { 0: 2 } })).toBe("2145");
  });
  it("never treats blank keys as duplicates", async () => {
    expect((await runTool(duplicates, fixtures.repeated, dup, byEmail)).report).toMatchObject({ blankKeyRows: 2, duplicateRows: 2 });
  });
  it("doesn't confuse values that join to the same text, or extra cells", async () => {
    expect((await runTool(duplicates, "a,b\n1,23\n12,3\n", dup)).report.duplicateRows).toBe(0);
    expect((await runTool(duplicates, "a,b\n1,2\n1,2,3\n", dup)).report.duplicateRows).toBe(0);
  });
  it("stops at the free limit and still adds up", async () => {
    const { summary } = await runTool(duplicates, fixtures.repeated, dup, byEmail, 2);
    expect(summary.written).toBe(2);
    expect(count(summary)).toBe(6);
  });
});

const mergeAuto = (extra: Partial<MergeOptions> = {}) => (r: { columns: MergeOptions["columns"] }) => ({ columns: r.columns, source: false, exact: false, ...extra });
describe("merge", () => {
  it("lines columns up by name, in any order, and fills gaps", async () => {
    const { report, first, summary } = await runTool(merge, ["id,name,email\n1,Ada,a@x\n", "E-mail;ID;Phone\nb@x;2;555\n"], mergeAuto());
    expect(first).toBe("id,name,email,Phone\n1,Ada,a@x,\n2,,b@x,555\n");
    expect(report.similar).toHaveLength(2);
    expect(summary).toMatchObject({ read: 2, written: 2, skipped: 0 });
  });
  it("prefers an exact heading and keeps repeated or blank ones apart", () => {
    expect(matchColumns([["Name", "name"], ["name", "Name"]]).columns.map((c) => c.from)).toEqual([[0, 1], [1, 0]]);
    expect(matchColumns([["a", "a", ""], ["a", ""]]).columns).toHaveLength(4);
  });
  it("sets aside rows with extra values instead of cutting them", async () => {
    const { out, summary } = await runTool(merge, ["a,b\n1,2\n3,4,5\n6,7,,\n", "a,b\n8,9\n"], mergeAuto());
    expect(out["merged.csv"]).toBe("a,b\n1,2\n6,7\n8,9\n");
    expect(out["merged-needs-review.csv"]).toContain("f1.csv,3,3,4,5");
    expect(count(summary)).toBe(4);
  });
  it("names the source file, reports left-out columns, and honors the free limit", async () => {
    const { first, summary, preview } = await runTool(merge, ["a,b\n1,2\n", "a,b\n3,4\n5,6\n"], { columns: [{ name: "a", from: [0, 0] }], source: true, exact: false }, {}, 2);
    expect(first).toBe("a,source_file\n1,f1.csv\n3,f2.csv\n");
    expect(preview.leftOut).toHaveLength(2);
    expect(summary.notes.join()).toContain("Left out of file 1, as you chose: b.");
    expect(summary.skipped).toBe(1);
  });
  it("says which file is empty", async () => {
    await expect(runTool(merge, ["a\n1\n", ""], mergeAuto())).rejects.toThrow("File 2: This file is empty");
  });
});

describe("compare", () => {
  const old = "sku,name,price\n001,Lamp,5\n002,Shelf,6\n003,Hook,7\n";
  const fresh = "price,sku,name\n7,003,Hook\n9,001,Lamp\n1,004,Rack\n";
  it("matches by key in any row or column order", async () => {
    const { report, out, summary } = await runTool(compare, [old, fresh], { exact: false });
    expect(report).toMatchObject({ keys: [0], added: 1, removed: 1, changed: 1, same: 1, changedCells: 1, notCompared: 0 });
    expect(out["changed-values.csv"]).toBe("sku,old_line,new_line,column,old_value,new_value\n001,2,3,price,5,9\n");
    expect(out["added-rows.csv"]).toBe("price,sku,name\n1,004,Rack\n");
    expect(out["removed-rows.csv"]).toBe("sku,name,price\n002,Shelf,6\n");
    expect(summary.written).toBe(3);
  });
  it("lists blank and repeated keys instead of guessing", async () => {
    const { report, out } = await runTool(compare, ["id,v\n1,a\n1,b\n2,c\n,d\n", "id,v\n1,a\n2,c\n"], { exact: false }, { columns: [0] });
    expect(report).toMatchObject({ added: 0, removed: 0, changed: 0, same: 1, notCompared: 4, blankKeys: 1 });
    expect(out["not-compared.csv"].split("\n")).toHaveLength(6);
  });
  it("ignores spaces, capitals, and chosen columns only when asked", async () => {
    const pair = ["id,v,t\n1,Red,9\n", "id,v,t\n1, red,10\n"];
    expect((await runTool(compare, pair, { exact: false }, { columns: [0] })).report.changedCells).toBe(2);
    expect((await runTool(compare, pair, { exact: false }, { columns: [0], trim: true, ignoreCase: true, skip: [2] })).report.changed).toBe(0);
  });
  it("notices values past the last heading", async () => {
    const { report, out } = await runTool(compare, ["id,v\n1,a\n", "id,v\n1,a,extra\n"], { exact: false }, { columns: [0] });
    expect(report.changed).toBe(1);
    expect(out["changed-values.csv"]).toContain("(no heading),,extra");
  });
  it("explains files with nothing in common, and stops at the free limit", async () => {
    await expect(runTool(compare, ["a\n1\n", "b\n1\n"], { exact: false })).rejects.toThrow("no heading in common");
    expect((await runTool(compare, [old, fresh], { exact: false }, {}, 1)).summary).toMatchObject({ written: 1, skipped: 2 });
  });
});

const day: DatesOptions = { style: "iso", order: {}, shortYears: "50", serials: "leave", exact: false };
describe("mixed dates", () => {
  it("never changes an unclear date without a decision", async () => {
    const { preview, first, report } = await runTool(dates, fixtures.mixedDates, day);
    expect(preview.undecided).toEqual([1]);
    expect(first).toContain("\n3,03/04/2026\n");
    expect(report.columns[0]).toMatchObject({ index: 1, unclear: 2, dayFirst: 1, monthFirst: 0, unreadable: 2, serials: 1 });
  });
  it("follows the decision, and keeps times, impossible dates, and other text", async () => {
    const { first, summary } = await runTool(dates, fixtures.mixedDates, { ...day, order: { 1: "dmy" } });
    expect(first).toBe("id,ordered\n1,2026-01-14\n2,2026-01-25\n3,2026-04-03\n4,2026-05-04\n5,30/02/2026\n6,1999-06-05\n7,2026-06-06\n8,2026-02-03T10:15:00Z\n9,soon\n10,\n11,46115\n");
    expect(summary).toMatchObject({ read: 11, changed: 5, written: 11 });
    expect((await runTool(dates, fixtures.mixedDates, { ...day, order: { 1: "mdy" }, serials: "convert" })).first).toMatch(/3,2026-03-04[\s\S]*11,2026-04-03/);
  });
  it("reads common formats and rejects days that don't exist", () => {
    const read = (v: string) => { const r = readDate(v); return r.kind === "date" ? [r.year, r.month, r.day].join("-") : r.kind; };
    expect(["2026/4/3", "3rd April 2026", "Apr 3, 2026", "Fri, 3 Apr 2026", "20260403", "13/4/2026", "4/13/2026", "3-Apr-26"].map(read))
      .toEqual(["2026-4-3", "2026-4-3", "2026-4-3", "2026-4-3", "2026-4-3", "2026-4-13", "2026-4-13", "26-4-3"]);
    expect(["03/04/2026", "31/04/2026", "2026-02-29", "2024-02-29", "00/01/2026", "3.4", "hello", "13/13/2026"].map(read))
      .toEqual(["unclear", "unreadable", "unreadable", "2024-2-29", "unreadable", "unreadable", "unreadable", "unreadable"]);
  });
  it("finds date columns without mistaking IDs for them", async () => {
    expect((await runTool(dates, "id,zip,created\n20260403,46115,2026-01-02\n", day)).report.columns.map((c) => c.index)).toEqual([2]);
  });
});

const shop: ShopifyOptions = { handles: true, money: true, comma: "leave", yesNo: true, defaults: true, status: "leave", headings: true, exact: true };
describe("Shopify products", () => {
  it("finds each problem in the fixture", async () => {
    const { report } = await runTool(shopify, fixtures.products, shop);
    expect(Object.entries(report.counts).filter(([, n]) => n)).toEqual([
      ["noTitle", 1], ["handle", 3], ["sameOptions", 1], ["money", 1], ["unclearMoney", 1], ["noStatus", 1], ["noDefault", 2], ["image", 2],
    ]);
    expect(report).toMatchObject({ products: 4, errorRows: 5, missingHandle: false });
  });
  it("passes Shopify's older headings and leaves a clean file as it was", async () => {
    const clean = "Handle,Title,Variant Price,Image Src\nmug,Mug,9.99,https://example.com/m.jpg\n";
    const { report, first, summary } = await runTool(shopify, clean, shop);
    expect(report).toMatchObject({ errorRows: 0, checkRows: 0, headings: [], unknown: [] });
    expect(first).toBe(clean);
    expect(summary.changed).toBe(0);
  });
  it("corrects headings, separators, and encoding", async () => {
    expect((await runTool(shopify, "title;PRICE\nMug;9.99\n", shop)).first).toBe("Title,Price\nMug,9.99\n");
  });
  it("adds handles when products span rows", async () => {
    const { first } = await runTool(shopify, "Title,Option1 name,Option1 value,Price\nBig Tote!,Size,S,1\n,,M,1\n", shop);
    expect(first).toBe("URL handle,Title,Option1 name,Option1 value,Price\nbig-tote,Big Tote!,Size,S,1\nbig-tote,,,M,1\n");
  });
  it("won't merge two products by correcting their handles", async () => {
    const { first } = await runTool(shopify, "Title,URL handle\nA,red shoe\nB,red-shoe\n", shop);
    expect(first).toContain("A,red shoe\n");
  });
  it("reads prices without guessing", () => {
    expect(["$1,299.00", "1.299,00 €", "12,50", "USD 5", "1 299.00", "1,299", "free", "-5"].map((v) => readMoney(v))).toEqual(["1299.00", "1299.00", "12.50", "5", "1299.00", "unclear", null, null]);
    expect([readMoney("1,299", "thousands"), readMoney("1,299", "decimal"), toHandle(" Zoë’s Mug! ")]).toEqual(["1299", "1.299", "Zoës-Mug"]);
  });
  it("flags a file without titles", async () => {
    expect((await runTool(shopify, "SKU,Price\n1,2\n", shop)).report.missingTitle).toBe(true);
  });
});

describe("every new tool", () => {
  const each: [ToolId, (input: Input) => Promise<{ first: string; summary: { read: number } }>][] = [
    ["encoding", (f) => runTool(encoding, f, text)],
    ["duplicates", (f) => runTool(duplicates, f, dup)],
    ["merge", (f) => runTool(merge, [f, f], mergeAuto())],
    ["compare", (f) => runTool(compare, [f, f], { exact: false }, { columns: [0] })],
    ["dates", (f) => runTool(dates, f, day)],
    ["shopify", (f) => runTool(shopify, f, shop)],
  ];
  it.each(each)("%s explains empty files", async (_, run) => {
    for (const file of [fixtures.empty, fixtures.headerOnly, fixtures.blankLinesOnly]) await expect(run(file)).rejects.toThrow(/empty|no rows|blank lines/);
  });
  it.each(each.filter(([id]) => id !== "compare"))("%s keeps line breaks, other alphabets, and long numbers, and makes formulas safe", async (id, run) => {
    expect((await run(fixtures.quotedBreaks)).first).toContain('"line one\r\nline two"');
    expect((await run(fixtures.international)).first).toContain("山田太郎");
    expect((await run(fixtures.longNumbers)).first).toContain("12345678901234567890");
    expect((await run(fixtures.tab)).first).toMatch(/Lamp[\t,]3\.50/);
    const formula = (await run(fixtures.formulas)).first;
    if (id === "shopify") expect(formula).not.toContain("'@SUM"); // An apostrophe would show up in the store.
    else expect(formula).toContain("'@SUM(A1)");
  });
  it.each(each)("%s handles 200,000 rows", async (_, run) => {
    const { summary } = await run(largeCsv(200_000));
    expect(summary.read).toBeGreaterThanOrEqual(200_000);
  }, 60_000);
  it("has a page of its own with unique text", () => {
    for (const field of ["slug", "problem", "metaTitle", "metaDescription"] as const) expect(new Set(toolList.map((t) => t[field])).size).toBe(toolList.length);
    for (const t of toolList) {
      expect(t.related.every((r) => r !== t.id && r in tools)).toBe(true);
      expect(t.metaDescription.length, t.id).toBeLessThan(165);
    }
  });
});
