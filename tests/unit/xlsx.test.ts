import { describe, expect, it } from "vitest";
import { quietContext } from "@/lib/csv/source";
import { runSteps } from "@/lib/recipes/run";
import { describeStep, toStep } from "@/lib/recipes/steps";
import type { ExportResult } from "@/lib/tools/types";
import { createHandler } from "@/lib/worker/handle";
import type { Request } from "@/lib/worker/protocol";
import { kindOfFormat, writeNumber, writeValue } from "@/lib/xlsx/values";
import { createSheetReader } from "@/lib/xlsx/workbook";
import { type SheetXml, sheetRows, xlsx } from "../fixtures";

const file = (content: Uint8Array | string, name = "book.xlsx") => new File([content as BlobPart], name);
const open = (bytes: Uint8Array, sheet?: string) => createSheetReader()(file(bytes), sheet, quietContext);
const csvOf = async (...args: Parameters<typeof xlsx>) => (await open(xlsx(...args)))!.file.text();
const show = (value: number, format: string, from1904 = false) => writeValue(value, /^\d+$/.test(format) && format !== "00000" ? kindOfFormat(Number(format), undefined) : kindOfFormat(200, format), from1904);
const table = (name: string, rows: (string | number | null)[][], state?: string): SheetXml => ({ name, rows: sheetRows(rows), state });

describe("cell values", () => {
  it.each([
    [0.1 + 0.2, "0.3"], [19.9, "19.9"], [1234567890123, "1234567890123"], [123457000000000, "123457000000000"],
    [1.23e21, "1230000000000000000000"], [1e-7, "0.0000001"], [-2.5e-9, "-0.0000000025"], [0, "0"],
  ])("writes %d in full", (value, text) => expect(writeNumber(value)).toBe(text));

  it.each([
    [46115, "14", "2026-04-03"], [46115, "yyyy\\-mm\\-dd", "2026-04-03"], [46115.5, "22", "2026-04-03 12:00"], [46115.5, "m/d/yy h:mm", "2026-04-03 12:00"],
    [0.75, "20", "18:00"], [0.5, "h:mm:ss AM/PM", "12:00"], [1, "14", "1900-01-01"], [59, "14", "1900-02-28"], [61, "14", "1900-03-01"],
    [46115, "[$-409]mmmm d, yyyy;@", "2026-04-03"], [1.5, "[h]:mm:ss", "36:00:00"], [46115.99999999, "14", "2026-04-04"],
    // The day that Excel has and the calendar doesn't, and values no date can have.
    [60, "14", "60"], [-1, "14", "-1"], [3_000_000, "14", "3000000"],
  ])("writes %d as %s: %s", (value, format, text) => expect(show(value, format)).toBe(text));
  it("counts from 1904 when the workbook does", () => expect(show(44653, "14", true)).toBe("2026-04-03"));

  it.each([
    [2134, "00000", "02134"], [123456789, "000-00-0000", "123-45-6789"], [21341234, '00000"-"0000', "02134-1234"], [1234567, "00000", "1234567"], [2.5, "00000", "2.5"], [-7, "000", "-7"],
  ])("keeps zeros and dashes that the format shows: %d as %s", (value, format, text) => expect(show(value, format)).toBe(text));

  it.each(["0.00", "#,##0", '#,##0.00 "days"', "General", "[Red]0.0", "0.00E+00", "0%", '"Qty: "0', "_-* #,##0.00_-"])("doesn't take %s for a date", (format) =>
    expect(show(12.5, format)).toBe("12.5"));
});

describe("sheets", () => {
  it("reads every kind of cell", async () => {
    const rows = `<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="inlineStr"><is><t>c</t></is></c></row>
      <row r="3"><c r="A3" t="b"><v>1</v></c><c r="C3" t="str"><f>"x"&amp;"y"</f><v>x,y</v></c></row>
      <row r="4"><c r="A4" s="1"><v>46115</v></c><c r="B4" t="e"><v>#N/A</v></c><c r="C4" t="s"><v>2</v></c><c r="D4" s="2"/></row>
      <row r="5"><c r="B5"><f>1+1</f><v>2</v></c></row><row r="9"><c r="A9" s="1"/></row>`;
    const strings = ["<t>a</t>", "<r><t>b </t></r><r><rPr><b/></rPr><t>&amp; more</t></r>", "<t>漢字_x000D_x</t><rPh sb=\"0\" eb=\"1\"><t>かんじ</t></rPh>"];
    expect(await csvOf([{ name: "S", rows }], { strings, formats: ["14"] })).toBe('a,b & more,c\n\nTRUE,,"x,y"\n2026-04-03,#N/A,"漢字\rx"\n,2,\n');
  });

  it("copes with missing cell addresses and prefixed tags", async () => {
    const text = await csvOf([{ name: "S", rows: "" }], {
      extra: { "xl/worksheets/sheet1.xml": '<x:worksheet xmlns:x="m"><x:sheetData><x:row><x:c t="inlineStr"><x:is><x:t>a</x:t></x:is></x:c><x:c><x:v>1</x:v></x:c></x:row><x:row><x:c><x:v>2</x:v></x:c></x:row></x:sheetData></x:worksheet>' },
    });
    expect(text).toBe("a,1\n2,\n");
  });

  it("starts with the first visible sheet that has a table, and reads others by name", async () => {
    const bytes = xlsx([table("Cover", [["Report"]]), table("Hidden", [["h"], [1]], "hidden"), table("Orders & more", [["o"], [1]]), table("Empty", []), table("Items", [["i"], [2]])]);
    expect(await open(bytes)).toMatchObject({ sheet: "Orders & more", sheets: ["Hidden", "Orders & more", "Items"] });
    expect(await (await open(bytes, "Items"))!.file.text()).toBe("i\n2\n");
    await expect(open(bytes, "Gone")).rejects.toThrow("no sheet named “Gone”");
    // With one sheet there is nothing to confuse it with.
    expect((await open(xlsx([table("June", [["a"], [1]])]), "May"))!.sheet).toBe("June");
    await expect(open(xlsx([table("Empty", [])]))).rejects.toThrow("no sheet with values");
  });

  it("explains files it can't read, and leaves other files alone", async () => {
    const bytes = xlsx([table("S", [["a"], [1]])]);
    expect(await createSheetReader()(file("a,b\n1,2\n", "a.csv"), undefined, quietContext)).toBeNull();
    expect(await open(bytes.slice(0, 300))).toBeNull();
    const broken = xlsx([{ name: "S", rows: "<row><c></row>" }]);
    await expect(open(broken)).rejects.toThrow("damaged");
    const hollow = bytes.slice();
    hollow.fill(0xff, 60, 200);
    await expect(open(hollow)).rejects.toThrow("damaged");
    await expect(open(xlsx([{ name: "S", rows: `<row r="1"><c r="XFD1"><v>1</v></c></row>${'<row><c r="A2"><v>1</v></c></row>'.repeat(20_000)}` }]))).rejects.toThrow("far to the right");
  });
});

describe("tools", () => {
  const ask = () => {
    const handle = createHandler();
    return async <T,>(request: Request) => (await handle(request, quietContext)) as T;
  };
  const orders = xlsx([table("Orders", [["sku", "added"], ["A1", "a"], ["A1", "a"], ["02", "b"]]), table("Old", [["sku"], ["Z"], ["Z"], ["Z"]])]);
  const keep = { keep: "first", picks: {}, exact: false };

  it("open a sheet, say which, and make CSVs", async () => {
    const send = ask();
    const report = await send<{ duplicateRows: number; facts: object }>({ op: "analyze", tool: "duplicates", files: [file(orders)], read: {} });
    expect(report).toMatchObject({ duplicateRows: 1, facts: { rows: 3, sheet: { sheet: "Orders", sheets: ["Orders", "Old"] } } });
    const { files, summary } = await send<ExportResult>({ op: "run", tool: "duplicates", options: keep, fileName: "book.xlsx", maxRows: Infinity });
    expect(files[0].name).toMatch(/^book.*\.csv$/);
    expect(await files[0].blob.text()).toBe("sku,added\nA1,a\n02,b\n");
    expect(summary.notes[0]).toBe("Read from the sheet “Orders” of the Excel workbook.");
    expect(await send({ op: "analyze", tool: "duplicates", files: [file(orders)], read: { sheet: "Old" } })).toMatchObject({ duplicateRows: 2 });
    expect(await send({ op: "peek", blob: file(orders), read: {}, rows: 1 })).toMatchObject({ columns: ["sku", "added"], rows: [["A1", "a"]] });
  });

  it("send visitors who lost zeros back to the original", async () => {
    await expect(ask()({ op: "analyze", tool: "zeros", files: [file(orders)], read: {} })).rejects.toThrow("start from the original CSV");
  });

  it("merge a workbook with a CSV", async () => {
    const report = await ask()<{ each: { sheet?: object }[] }>({ op: "analyze", tool: "merge", files: [file("sku;added\nB;c\n", "b.csv"), file(orders)], read: { each: [{}, { sheet: "Old" }] } });
    expect(report.each[0].sheet).toBeUndefined();
    expect(report.each[1]).toMatchObject({ rows: 3, sheet: { sheet: "Old" } });
  });

  it("remember a sheet in a recipe only when it was picked", async () => {
    const report = await ask()({ op: "analyze", tool: "duplicates", files: [file(orders)], read: {} });
    expect(toStep("duplicates", report, {}, keep).read.sheet).toBeUndefined();
    const step = toStep("duplicates", report, { sheet: "Old" }, keep);
    expect(describeStep(step)).toContain("from the sheet “Old”");
    const [done] = await runSteps(ask(), [{ file: file(orders) }], [step], () => {});
    expect(await done.outputs[0].blob.text()).toBe("sku\nZ\n");
  });

  it("read back what the zeros tool writes", async () => {
    const send = ask();
    await send({ op: "analyze", tool: "zeros", files: [file("zip,n,note\n02134,1.50,a\n00501,2,\n", "a.csv")], read: {} });
    const { files } = await send<ExportResult>({ op: "run", tool: "zeros", options: { textColumns: [0] }, fileName: "a.csv", maxRows: Infinity });
    expect(await (await createSheetReader()(files[0].blob, undefined, quietContext))!.file.text()).toBe("zip,n,note\n02134,1.5,a\n00501,2,\n");
  });
});
