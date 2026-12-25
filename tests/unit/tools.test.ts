import { strFromU8, unzipSync } from "fflate";
import Papa from "papaparse";
import { describe, expect, it } from "vitest";
import { CancelledError } from "@/lib/errors";
import { quietContext } from "@/lib/csv/source";
import { columns, type ColumnsOptions } from "@/lib/tools/columns";
import { split, type SplitOptions } from "@/lib/tools/split";
import type { ExportResult } from "@/lib/tools/types";
import { excelRisk, excelShows, safeAsNumber, zeros } from "@/lib/tools/zeros";
import { zipFiles } from "@/lib/worker/zip";
import { blobOf, fixtures, largeCsv } from "../fixtures";

const parse = (text: string) => Papa.parse<string[]>(text.replace(/^\uFEFF/, ""), { skipEmptyLines: true }).data;
const texts = (result: ExportResult) => Promise.all(result.files.map((f) => f.blob.text()));

const splitDefaults: SplitOptions = { by: "rows", rowsPerFile: 2, mbPerFile: 1, exact: false, bom: false };
async function runSplit(input: Uint8Array | string, options: Partial<SplitOptions> = {}, maxRows = Infinity) {
  const blob = blobOf(input);
  const { state, report } = await split.analyze(blob, {}, quietContext);
  const all = { ...splitDefaults, ...options };
  const preview = split.preview(state, all);
  const result = await split.run(blob, state, { options: all, fileName: "orders.csv", maxRows }, quietContext);
  return { report, preview, result, files: await texts(result) };
}

const columnDefaults: ColumnsOptions = { extra: "aside", mergeColumn: 0, short: "pad", join: "\n", cellBreaks: "keep", exact: false };
async function runColumns(input: Uint8Array | string, options: Partial<ColumnsOptions> = {}, maxRows = Infinity, expected?: number) {
  const blob = blobOf(input);
  const { state, report } = await columns.analyze(blob, { expected } as object, quietContext);
  const all = { ...columnDefaults, ...options };
  const preview = columns.preview(state, all);
  const result = await columns.run(blob, state, { options: all, fileName: "people.csv", maxRows }, quietContext);
  return { report, preview, result, files: await texts(result) };
}

async function runZeros(input: Uint8Array | string, textColumns: number[] = [], maxRows = Infinity) {
  const blob = blobOf(input);
  const { state, report } = await zeros.analyze(blob, {}, quietContext);
  const preview = zeros.preview(state, { textColumns });
  const result = await zeros.run(blob, state, { options: { textColumns }, fileName: "ids.csv", maxRows }, quietContext);
  const zip = unzipSync(new Uint8Array(await result.files[0].blob.arrayBuffer()));
  const sheetName = Object.keys(zip).find((n) => /worksheets\/sheet\d*\.xml$/.test(n))!;
  const shared = zip["xl/sharedStrings.xml"] ? strFromU8(zip["xl/sharedStrings.xml"]) : "";
  return { report, preview, result, sheet: strFromU8(zip[sheetName]), shared };
}

describe("split a large CSV", () => {
  it("repeats the header and keeps every row byte for byte", async () => {
    const { files, preview, result } = await runSplit(fixtures.normal);
    expect(files).toEqual([
      'id,sku,name,qty\n1,00412,Desk lamp,4\n2,00087,"Shelf, oak",2\n',
      "id,sku,name,qty\n3,10020,Hook,12\n",
    ]);
    expect(result.files.map((f) => f.name)).toEqual(["orders-part-1.csv", "orders-part-2.csv"]);
    expect(preview.parts.map((p) => p.bytes)).toEqual(result.files.map((f) => f.blob.size));
    expect(result.summary).toMatchObject({ read: 3, written: 3, changed: 0, removed: 0, skipped: 0 });
  });

  it("never cuts a row that contains a line break", async () => {
    const { files } = await runSplit(fixtures.quotedBreaks, { rowsPerFile: 1 });
    expect(files[0]).toBe('id,note,qty\r\n1,"line one\r\nline two",4\r\n');
  });

  it("stays under the chosen size, and its preview sizes are exact", async () => {
    const source = largeCsv(30_000);
    const { files, preview, result } = await runSplit(source, { by: "size", mbPerFile: 0.5, bom: true });
    expect(result.files.every((f) => f.blob.size <= 500_000)).toBe(true);
    expect(preview.parts.map((p) => p.bytes)).toEqual(result.files.map((f) => f.blob.size));
    expect(files.flatMap((f) => parse(f).slice(1))).toEqual(parse(source).slice(1));
  });

  it("makes formulas safe by default and offers an exact copy", async () => {
    const safe = await runSplit(fixtures.formulas, { rowsPerFile: 10 });
    expect(parse(safe.files[0]).map((r) => r[1])).toEqual(["note", `'=HYPERLINK("http://x.test","hi")`, "'@SUM(A1)", "plain", "'-foo"]);
    expect(parse(safe.files[0]).map((r) => r[2])).toEqual(["balance", "-5", "+1 555 0100", "-12.5", "0"]);
    expect(safe.result.summary.changed).toBe(3);
    expect(safe.preview.parts[0].bytes).toBe(safe.result.files[0].blob.size);
    const exact = await runSplit(fixtures.formulas, { rowsPerFile: 10, exact: true });
    expect(exact.files[0]).toBe(new TextDecoder().decode(fixtures.formulas));
  });

  it("reports blank lines, encodings, and the free limit instead of hiding them", async () => {
    const blank = await runSplit(fixtures.blankLines, { rowsPerFile: 10 });
    expect(blank.files[0]).toBe("id,name\n1,a\n2,b\n");
    expect(blank.result.summary.notes.join()).toContain("3 blank lines left out");
    const old = await runSplit(fixtures.windows1252, { rowsPerFile: 10 });
    expect(old.files[0]).toContain("Señor");
    expect(old.result.summary.notes.join()).toContain("Windows-1252");
    const free = await runSplit(largeCsv(2500), { rowsPerFile: 600 }, 1000);
    expect(free.result.files.map((f) => f.rows)).toEqual([600, 400]);
    expect(free.result.summary).toMatchObject({ read: 2500, written: 1000, skipped: 1500 });
  });

  it("keeps empty values in a one-column file", async () => {
    const { files } = await runSplit("name\nAda\n\nBo\n", { rowsPerFile: 10 });
    expect(files[0]).toBe("name\nAda\n\nBo\n");
  });

  it("refuses sizes that make no sense", async () => {
    const { state } = await split.analyze(blobOf(largeCsv(5000)), {}, quietContext);
    expect(split.preview(state, { ...splitDefaults, rowsPerFile: 1 }).problem).toMatch(/1,000 files/);
    expect(split.preview(state, { ...splitDefaults, rowsPerFile: 0 }).problem).toMatch(/greater than zero/);
    expect(split.preview(state, { ...splitDefaults, rowsPerFile: Number.NaN }).problem).toMatch(/greater than zero/);
  });

  it.each(["empty", "headerOnly", "blankLinesOnly"] as const)("explains the %s file", async (name) => {
    for (const tool of [split, zeros, columns])
      await expect(tool.analyze(blobOf(fixtures[name]), {}, quietContext)).rejects.toThrow(/empty|no rows|blank lines/);
  });
});

describe("keep leading zeros", () => {
  it("knows what Excel would change", () => {
    const cases: [string, string | null, string?][] = [
      ["00412", "zeros", "412"], ["-007", "zeros", "-7"], ["0", null], ["0.5", null], ["412", null],
      ["12345678901234567890", "long", "12345678901234500000"], ["123456789012345", null], ["100000000000000000000", null],
      ["1E5", "exponent", "1.00E+05"], ["2e-3", "exponent", "2.00E-03"], ["1.23457E+14", "lost"],
      ["3-4", "date"], ["MAR1", "date"], ["12/25", "date"], ["13-45", null], ["40/50", null], ["SEPT2", "date"], ["MARCH", null], ["ABC", null], ["", null],
      ["2026-01-02", null],
    ];
    for (const [value, risk, shown] of cases) {
      expect(excelRisk(value), value).toBe(risk);
      if (shown) expect(excelShows(value, risk as never), value).toBe(shown);
    }
  });

  it("only stores a number when nothing about it would change", () => {
    for (const v of ["0", "5", "-5", "19.90", "123456789012345", "0.50"]) expect(safeAsNumber(v), v).toBe(true);
    for (const v of ["007", "1234567890123456", "1E5", "+5", "-0", "", ".5", "5.", "1,000", " 5"]) expect(safeAsNumber(v), v).toBe(false);
  });

  it("writes IDs as text and plain numbers as numbers", async () => {
    const { sheet, shared, report } = await runZeros(fixtures.longNumbers, [0]);
    const all = sheet + shared;
    for (const v of ["12345678901234567890", "02134", "036000291452", "3-4", "MAR1", "1E5", "00501"]) expect(all, v).toContain(`>${v}<`);
    expect(sheet).toMatch(/<v>19\.9<\/v>/);
    expect(report.riskyRows).toBe(3);
    expect(report.lostRows).toBe(1);
    expect(report.columns[1].risks.zeros).toBe(2);
  });

  it("stores formulas as inert text", async () => {
    const { sheet, shared } = await runZeros(fixtures.formulas);
    expect(sheet).not.toContain("<f>");
    expect(sheet + shared).toContain("@SUM(A1)");
  });

  it("keeps control characters, markup, spaces, and other languages valid in the workbook", async () => {
    const { sheet, shared, report, result } = await runZeros("id,v\n1,a\u0001b\n2,<b>&amp;\n3,  pad  \n4,東京😀\n5,x_x0041_y\n");
    const all = sheet + shared;
    expect(all).not.toMatch(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/);
    expect(all).toContain("&lt;b&gt;&amp;amp;");
    expect(all).toContain("東京😀");
    expect(all).toMatch(/xml:space="preserve"[^>]*>\s\spad/);
    // Excel can't store these, so removing them has to be reported.
    expect(report.controlCells).toBe(1);
    expect(result.summary.changed).toBe(1);
    expect(result.summary.notes.join()).toContain("Invisible control characters were removed from 1 cell");
    expect(all).toContain("x_x005F_x0041_y");
  });

  it("refuses to let Excel cut off a long cell", async () => {
    const { report } = await zeros.analyze(blobOf(`id,v\n1,${"x".repeat(32_768)}\n`), {}, quietContext);
    expect(report.blocked).toMatch(/line 2 .*32,767/);
  });

  it("respects the free limit", async () => {
    const { result, sheet } = await runZeros(largeCsv(1500), [1], 1000);
    expect(result.summary).toMatchObject({ read: 1500, written: 1000, skipped: 500 });
    expect(sheet.match(/<row /g)).toHaveLength(1001);
  });
});

describe("rows with the wrong number of columns", () => {
  it("names each problem on its exact line", async () => {
    const { report, preview } = await runColumns(fixtures.broken);
    expect(report.counts).toEqual({ extra: 1, short: 1, broken: 1, unclosed: 1, stray: 1, separator: 1, trailing: 1 });
    const lines = Object.fromEntries(Object.entries(preview.samples).map(([kind, rows]) => [kind, rows[0].line]));
    expect(lines).toEqual({ extra: 3, short: 4, unclosed: 5, stray: 6, broken: 7, separator: 9, trailing: 10 });
    expect(report.facts.rows).toBe(9);
    expect(report.suggestedMerge).toBe(1);
  });

  it("repairs what is certain and sets the rest aside with line numbers", async () => {
    const { files, result } = await runColumns(fixtures.broken);
    const fixed = parse(files[0]);
    expect(fixed.every((r) => r.length === 6)).toBe(true);
    expect(fixed.map((r) => r[0])).toEqual(["id", "1", "3", "4", "5", "6", "7", "8", "9"]);
    expect(fixed[3]).toEqual(["4", "Ivo Brandt", "Miami", "ivo@example.com", "1", "2026-01-05"]);
    expect(fixed[4][1]).toBe('Noor "No" Aziz');
    expect(fixed[5][2]).toBe("Salt Lake\nCity");
    expect(parse(files[1])[1]).toEqual(["3", "Expected 6 columns, found 7", "2,Lee, Sam,Denver,sam@example.com,2,2026-01-03"]);
    expect(result.summary).toMatchObject({ read: 9, written: 8, changed: 6, skipped: 1, removed: 0 });
    // Rows that were fine are copied exactly, quotes included.
    expect(files[0]).toContain('9,"Eve Lund",Provo');
  });

  it("can merge the extra pieces into one column", async () => {
    const { files } = await runColumns(fixtures.broken, { extra: "merge", mergeColumn: 1, join: " " });
    expect(files).toHaveLength(1);
    const fixed = parse(files[0]);
    expect(fixed[2]).toEqual(["2", "Lee, Sam", "Denver", "sam@example.com", "2", "2026-01-03"]);
    expect(fixed[6][2]).toBe("Salt Lake City");
  });

  it("doesn't join two short rows it can't be sure about", async () => {
    const { report } = await runColumns("id,name,qty\n1,Ada,3\n2,Bo\n3,Cy\n4,Di,8\n");
    expect(report.counts.short).toBe(2);
    expect(report.counts.broken).toBe(0);
    const words = await runColumns("name,city,qty\nAda,Rome,3\nBo,Oslo\nCy,Bern\n");
    expect(words.report.counts).toMatchObject({ short: 2, broken: 0 });
  });

  it("leaves a healthy file unchanged", async () => {
    const { files, report } = await runColumns(fixtures.normal);
    expect(report.problemRows).toBe(0);
    expect(files[0]).toBe(new TextDecoder().decode(fixtures.normal));
  });

  it("accounts for every row, whatever is chosen", async () => {
    for (const extra of ["aside", "merge", "keep"] as const)
      for (const short of ["pad", "aside", "keep"] as const) {
        const { result } = await runColumns(fixtures.broken, { extra, short });
        const inFiles = result.files.reduce((sum, f) => sum + f.rows!, 0);
        expect(inFiles).toBe(9);
        expect(result.summary.written + result.summary.skipped).toBe(9);
      }
  });

  it("can work to a different column count", async () => {
    const { files } = await runColumns("id,name\n1,a,x\n2,b,y\n", {}, Infinity, 3);
    expect(files[0]).toBe("id,name,Column 3\n1,a,x\n2,b,y\n");
  });

  it("can flatten line breaks inside cells", async () => {
    const { files } = await runColumns(fixtures.quotedBreaks, { cellBreaks: "space" });
    expect(files[0]).toContain("1,line one line two,4");
  });
});

describe("large files and cancelling", () => {
  it("handles 200,000 rows in every tool without losing one", async () => {
    const source = largeCsv(200_000);
    const s = await runSplit(source, { rowsPerFile: 50_000 });
    expect(s.result.files.map((f) => f.rows)).toEqual([50_000, 50_000, 50_000, 50_000]);
    const c = await runColumns(source);
    expect(c.files[0]).toBe(source);
    const z = await runZeros(source, [1]);
    expect(z.result.summary.written).toBe(200_000);
  });

  it("stops when cancelled", async () => {
    const blob = blobOf(largeCsv(100_000));
    let ticks = 0;
    const ctx = { isCancelled: () => ++ticks > 2, progress: () => {} };
    await expect(split.analyze(blob, {}, ctx)).rejects.toBeInstanceOf(CancelledError);
  });

  it("zips the parts with a summary", async () => {
    const { result, files } = await runSplit(fixtures.normal);
    const zip = unzipSync(new Uint8Array(await (await zipFiles(result.files, "Rows read: 3", quietContext)).arrayBuffer()));
    expect(Object.keys(zip)).toEqual(["orders-part-1.csv", "orders-part-2.csv", "summary.txt"]);
    expect(strFromU8(zip["orders-part-1.csv"])).toBe(files[0]);
  });
});
