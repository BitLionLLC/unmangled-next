import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { quietContext } from "@/lib/csv/source";
import { readX12 } from "@/lib/edi/x12";
import { base64, type Base64Options, detectKind, safeName } from "@/lib/tools/base64";
import { decimal, edi, type EdiOptions, show } from "@/lib/tools/edi";
import { json, type JsonOptions } from "@/lib/tools/json";
import { jsontable, type JsonTableOptions } from "@/lib/tools/jsontable";
import { sheetNames } from "@/lib/tools/tables";
import type { Tool } from "@/lib/tools/types";
import { xml, type XmlOptions, type XmlReport } from "@/lib/tools/xml";
import { blobOf, fixtures, invoice, largeJson, largeXml, order, receipt, reply, shipment, tinyPdf, x12 } from "../fixtures";

async function tryTool<S, R, O, P>(tool: Tool<S, R, O, P>, source: string | Uint8Array, choose: (report: R) => O, maxRows = Infinity) {
  const blob = blobOf(source);
  const { state, report } = await tool.analyze(blob, {}, quietContext);
  const options = choose(report);
  const preview = tool.preview(state, options);
  const run = async () => {
    const result = await tool.run(blob, state, { options, fileName: "file.txt", maxRows }, quietContext);
    return { ...result, texts: await Promise.all(result.files.map((f) => f.blob.text())) };
  };
  return { report, preview, run };
}

/** Cells of each sheet, with numbers as numbers, read straight from the workbook's XML. */
async function sheets(blob: Blob) {
  const zip = unzipSync(new Uint8Array(await blob.arrayBuffer()));
  const text = (name: string) => strFromU8(zip[name]);
  const plain = (s: string) => s.replace(/<[^>]+>/g, "").replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&quot;", '"').replaceAll("&amp;", "&");
  const shared = zip["xl/sharedStrings.xml"] ? [...text("xl/sharedStrings.xml").matchAll(/<si>(.*?)<\/si>/gs)].map((m) => plain(m[1])) : [];
  const names = [...text("xl/workbook.xml").matchAll(/<sheet [^>]*name="([^"]+)"/g)].map((m) => m[1]);
  return Object.fromEntries(
    names.map((name, i) => [
      name,
      [...text(`xl/worksheets/sheet${i + 1}.xml`).matchAll(/<row [^>]*?(?:\/>|>(.*?)<\/row>)/gs)].map((row) => {
        const cells: (string | number | null)[] = [];
        for (const c of (row[1] ?? "").matchAll(/<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>(.*?)<\/c>)/gs)) {
          const column = [...c[1]].reduce((n, letter) => n * 26 + letter.charCodeAt(0) - 64, 0) - 1;
          const value = plain(c[3] ?? "");
          if (value !== "") cells[column] = /t="s"/.test(c[2]) ? shared[Number(value)] : /t="(inlineStr|str)"/.test(c[2]) ? value : Number(value);
        }
        return Array.from(cells, (v) => v ?? null);
      }),
    ]),
  );
}

const jsonOptions = (change: Partial<JsonOptions> = {}): JsonOptions => ({ layout: "keep", words: "null", zeros: "text", show: 100, ...change });
const fix = async (text: string, change?: Partial<JsonOptions>) => (await (await tryTool(json, text, () => jsonOptions(change))).run()).texts[0];

describe("10. invalid JSON", () => {
  it("leaves valid JSON exactly as it is", async () => {
    const text = '{\n  "a": [1, 2.50, 12345678901234567890],\n  "b": "x // y"\n}\n';
    const { report, preview, run } = await tryTool(json, text, () => jsonOptions());
    expect(report.valid).toBe(true);
    expect(preview.total).toBe(0);
    expect((await run()).texts[0]).toBe(text);
  });

  it("names the exact line and lists every change", async () => {
    const { report, preview } = await tryTool(json, '{\n  "a": 1,\n  "b": 2\n  "c": [1, 2,],\n}', () => jsonOptions());
    expect(report.first).toEqual({ line: 3, column: 9, problem: "missingComma" });
    expect(preview.changes.map((c) => [c.line, c.problem, c.was, c.now])).toEqual([[3, "missingComma", "", ","], [4, "trailingComma", ",", ""], [4, "trailingComma", ",", ""]]);
    expect(preview.changes[0].lead).toBe('  "b": 2');
  });

  it("repairs quotes, names, comments, and Python words", async () => {
    expect(JSON.parse(await fix(`{ // c\n name: 'it\\'s "ok"', "ok": True, none: None, /* x */ “q”: “z” }`))).toEqual({ name: 'it\'s "ok"', ok: true, none: null, q: "z" });
  });

  it("keeps text that only looks like a problem", async () => {
    const text = '{"url": "http://x.test/a#b", "t": "a, }, \\"b\\": \'c\'"}';
    expect(await fix(text)).toBe(text);
  });

  it("lets the visitor choose for leading zeros and NaN", async () => {
    expect(await fix('{"zip": 02134, "x": NaN}')).toBe('{"zip": "02134", "x": null}');
    expect(await fix('{"zip": 02134, "x": NaN}', { zeros: "number", words: "text" })).toBe('{"zip": 2134, "x": "NaN"}');
  });

  it("doubles the backslashes of a Windows path instead of making a line break", async () => {
    expect(JSON.parse(await fix(String.raw`{"p": "C:\new\Users\temp"}`)).p).toBe(String.raw`C:\new\Users\temp`);
  });

  it("joins JSON Lines into one list", async () => {
    const { report, run } = await tryTool(json, '{"a":1}\n{"a":2}\n', () => jsonOptions());
    expect(report.separate).toBe(2);
    expect(JSON.parse((await run()).texts[0])).toEqual([{ a: 1 }, { a: 2 }]);
  });

  it("changes only the spacing when asked to", async () => {
    expect(await fix('{"a":[1.50,{"b":[]}],}', { layout: "pretty" })).toBe('{\n  "a": [\n    1.50,\n    {\n      "b": []\n    }\n  ]\n}\n');
    expect(await fix('{ "a" : [ 1.50 , "x  y" ] }', { layout: "compact" })).toBe('{"a":[1.50,"x  y"]}');
  });

  it("explains files that aren't JSON", async () => {
    await expect(tryTool(json, "", () => jsonOptions())).rejects.toThrow("empty");
    await expect(tryTool(json, "<html><body>502</body></html>", () => jsonOptions())).rejects.toThrow("HTML or XML");
    await expect(tryTool(json, "id,name\n1,Ada", () => jsonOptions())).rejects.toThrow(/doesn't look like JSON/);
    await expect(tryTool(json, tinyPdf(), () => jsonOptions())).rejects.toThrow("PDF");
  });

  it("reads and repairs 200,000 records", async () => {
    const { report, run } = await tryTool(json, largeJson(200_000).replace(/\n\]\n$/, ",\n]\n"), () => jsonOptions());
    expect(report.problems).toEqual({ trailingComma: 1 });
    expect((await run()).texts[0]).toBe(largeJson(200_000).replace(/\n\]\n$/, "\n]\n"));
  });
});

const orders = JSON.stringify({
  page: 1,
  orders: [
    { id: "007", who: { name: "Ada" }, tags: ["a", "b"], items: [{ sku: "1", notes: [{ t: "x" }, { t: "y" }] }, { sku: "2" }] },
    { id: "008", who: { name: "Sam", vip: true }, tags: [], items: [] },
  ],
});
const table = (change: Partial<JsonTableOptions>): JsonTableOptions => ({ source: "orders", lists: "cell", expand: "", format: "csv", exact: false, ...change });
const lines = (text: string) => text.replace("\uFEFF", "").trimEnd().split("\r\n");

describe("11. nested JSON to Excel", () => {
  it("finds the records and the lists inside them", async () => {
    const { report } = await tryTool(jsontable, orders, () => table({}));
    expect(report.sources).toEqual([{ path: "orders", records: 2 }, { path: "", records: 1 }]);
    expect(report.lists[0].map((l) => [l.path, l.items, l.objects])).toEqual([["items", 2, true], ["items\0notes", 2, true], ["tags", 2, false]]);
  });

  it("keeps lists in one cell", async () => {
    const { run } = await tryTool(jsontable, orders, () => table({}));
    expect(lines((await run()).texts[0])).toEqual(["id,who.name,tags,items,who.vip", '007,Ada,"a, b","[{""sku"":""1"",""notes"":[{""t"":""x""},{""t"":""y""}]},{""sku"":""2""}]",', "008,Sam,,,TRUE"]);
  });

  it("makes one row for each item, and keeps records with none", async () => {
    const { preview, run } = await tryTool(jsontable, orders, () => table({ lists: "rows", expand: "items" }));
    expect(preview.rows).toBe(3);
    const { texts, summary } = await run();
    expect(lines(texts[0])).toEqual(["id,who.name,tags,items.sku,items.notes,who.vip", '007,Ada,"a, b",1,"[{""t"":""x""},{""t"":""y""}]",', '007,Ada,"a, b",2,,', "008,Sam,,,,TRUE"]);
    expect(summary.written).toBe(3);
  });

  it("reaches a list inside a list", async () => {
    const { run } = await tryTool(jsontable, orders, () => table({ lists: "rows", expand: "items\0notes" }));
    expect(lines((await run()).texts[0]).slice(1)).toEqual(['007,Ada,"a, b",1,x,', '007,Ada,"a, b",1,y,', '007,Ada,"a, b",2,,', "008,Sam,,,,TRUE"]);
  });

  it("gives each list a sheet, linked by row number", async () => {
    const { preview, run } = await tryTool(jsontable, orders, () => table({ lists: "sheets", format: "xlsx" }));
    const result = await sheets((await run()).files[0].blob);
    expect(Object.keys(result)).toEqual(["Records", "tags", "items", "items.notes"]);
    expect(result.items).toEqual([["Parent row", "Row", "sku"], [1, 1, "1"], [1, 2, "2"]]);
    expect(result["items.notes"]).toEqual([["Parent row", "Row", "t"], [1, 1, "x"], [1, 2, "y"]]);
    expect(preview.tables.map((t) => t.rows.length)).toEqual([2, 2, 2, 2]);
  });

  it("keeps long numbers and zeros exact, and numbers as numbers", async () => {
    const { run } = await tryTool(jsontable, '[{"id": 12345678901234567890, "sku": "0042", "price": 19.90, "n": 5}]', () => table({ source: "", format: "xlsx" }));
    const { files, summary } = await run();
    expect((await sheets(files[0].blob)).Records[1]).toEqual(["12345678901234567890", "0042", 19.9, 5]);
    expect(summary.notes.join()).toContain("1 number was stored as text");
  });

  it("makes formulas safe in a CSV, with an exact option", async () => {
    const text = '[{"=cmd": "=1+1", "b": "-5"}]';
    expect(lines((await (await tryTool(jsontable, text, () => table({ source: "" }))).run()).texts[0])).toEqual(["'=cmd,b", "'=1+1,-5"]);
    expect(lines((await (await tryTool(jsontable, text, () => table({ source: "", exact: true }))).run()).texts[0])).toEqual(["=cmd,b", "=1+1,-5"]);
  });

  it("stops at the free limit and says what is missing", async () => {
    const { run } = await tryTool(jsontable, largeJson(2000), () => table({ source: "", lists: "rows", expand: "items" }), 1000);
    const { files, summary } = await run();
    expect([files[0].rows, summary.written, summary.skipped]).toEqual([1000, 1000, 3000]);
  });

  it("refuses broken JSON, naming the line, and explains empty data", async () => {
    await expect(tryTool(jsontable, '[\n{"a":1,}\n]', () => table({}))).rejects.toThrow("line 2");
    await expect(tryTool(jsontable, "[]", () => table({}))).rejects.toThrow("empty list");
    await expect(tryTool(jsontable, "5", () => table({}))).rejects.toThrow("single value");
  });

  it("isn't confused by awkward names", async () => {
    const { run } = await tryTool(jsontable, '[{"__proto__": 1, "constructor": 2, "a.b": 3, "a": {"b": 4}, "": 5}]', () => table({ source: "" }));
    expect(lines((await run()).texts[0])).toEqual(["__proto__,constructor,a.b,a.b (2),", "1,2,3,4,5"]);
  });

  it("makes unique sheet names that Excel accepts", () => {
    expect(sheetNames(["a/b", "a:b", "x".repeat(40), "x".repeat(40), "History"])).toEqual(["a b", "a b 2", "x".repeat(31), `${"x".repeat(29)} 2`, "History 2"]);
  });
});

const catalog = `<?xml version="1.0"?>
<catalog updated="2026-03-02">
  <product sku="00412"><name>Lamp &amp; shade</name><price currency="USD">19.90</price><tag>a</tag><tag>b</tag></product>
  <product sku="00087"><name><![CDATA[<Oak> shelf]]></name><price currency="EUR">45.00</price></product>
  <product sku="10031"><name>=SUM(A1)</name><note/></product>
  <supplier>Harbor</supplier>
</catalog>`;
const all = (r: XmlReport, change: Partial<XmlOptions> = {}, n = 0): XmlOptions => ({ record: r.records[n].id, fields: r.fields[n].map((f) => f.key), join: "; ", format: "csv", exact: false, ...change });

describe("12. XML to Excel", () => {
  it("finds the repeating record and its fields", async () => {
    const { report } = await tryTool(xml, catalog, (r) => all(r));
    expect(report.records[0]).toMatchObject({ path: "catalog/product", count: 3 });
    expect(report.fields[0].map((f) => [f.label, f.repeats, f.outside])).toEqual([
      ["sku", false, false], ["name", false, false], ["price.currency", false, false], ["price", false, false], ["tag", true, false], ["note", false, false],
      ["catalog.updated", false, true], ["catalog.supplier", false, true],
    ]);
  });

  it("writes one row for each, with values around them, even ones that come later", async () => {
    const { preview, run } = await tryTool(xml, catalog, (r) => all(r));
    const { texts, summary } = await run();
    expect(lines(texts[0])).toEqual([
      "sku,name,price.currency,price,tag,note,catalog.updated,catalog.supplier",
      "00412,Lamp & shade,USD,19.90,a; b,,2026-03-02,Harbor",
      "00087,<Oak> shelf,EUR,45.00,,,2026-03-02,Harbor",
      "10031,'=SUM(A1),,,,,2026-03-02,Harbor",
    ]);
    expect(preview.rows[0].map((c) => c.text)).toEqual(["00412", "Lamp & shade", "USD", "19.90", "a; b", "", "2026-03-02", "Harbor"]);
    expect(summary.notes.join()).toContain("1 cell holds several values");
  });

  it("makes numbers only of columns that are safe as numbers", async () => {
    const { run } = await tryTool(xml, catalog, (r) => all(r, { format: "xlsx" }));
    expect((await sheets((await run()).files[0].blob)).product[1].slice(0, 5)).toEqual(["00412", "Lamp & shade", "USD", 19.9, "a; b"]);
  });

  it("picks the outer record, and offers the inner one", async () => {
    const nested = `<orders>${[1, 2].map((o) => `<order id="${o}"><lines>${[1, 2, 3].map((l) => `<line n="${l}"/>`).join("")}</lines></order>`).join("")}</orders>`;
    const { report } = await tryTool(xml, nested, (r) => all(r));
    expect(report.records.map((r) => r.path)).toEqual(["orders/order", "orders/order/lines/line", "orders"]);
    const { run } = await tryTool(xml, nested, (r) => all(r, {}, 1));
    expect(lines((await run()).texts[0]).slice(0, 5)).toEqual(["n,order.id", "1,1", "2,1", "3,1", "1,2"]);
  });

  it("names the line where broken XML breaks, without quoting it", async () => {
    await expect(tryTool(xml, "<a>\n<b>secret</c>\n</a>", (r) => all(r))).rejects.toThrow(/line 2/);
    await expect(tryTool(xml, "<a>\n<b>secret</c>\n</a>", (r) => all(r))).rejects.not.toThrow(/secret/);
    await expect(tryTool(xml, "<a><b>1</b>", (r) => all(r))).rejects.toThrow("broken");
    await expect(tryTool(xml, "id,name\n1,2", (r) => all(r))).rejects.toThrow(/doesn't look like XML/);
    await expect(tryTool(xml, "", (r) => all(r))).rejects.toThrow("empty");
  });

  it("uses the encoding the file names", async () => {
    const bytes = Uint8Array.from('<?xml version="1.0" encoding="ISO-8859-1"?><a><b>Zoë</b><b>Señor</b></a>', (c) => c.charCodeAt(0));
    const { report, run } = await tryTool(xml, bytes, (r) => all(r));
    expect(report.facts.encodingGuessed).toBe(false);
    expect(lines((await run()).texts[0])).toEqual(["b", "Zoë", "Señor"]);
  });

  it("doesn't expand entities a file defines for itself", async () => {
    await expect(tryTool(xml, '<!DOCTYPE a [<!ENTITY x "xxxxxxxxxx">]><a><b>&x;</b><b>1</b></a>', (r) => all(r))).rejects.toThrow("broken");
  });

  it("exports 200,000 records, or just the free part", async () => {
    const source = largeXml(200_000);
    const { run } = await tryTool(xml, source, (r) => all(r));
    expect(lines((await run()).texts[0])).toHaveLength(200_001);
    const free = await tryTool(xml, source, (r) => all(r), 1000);
    expect((await free.run()).summary).toMatchObject({ written: 1000, skipped: 199_000 });
  });
});

const keep = (r: { kind: { extension: string } }): Base64Options => ({ name: `out.${r.kind.extension}`, skipStray: false });
const encode = (bytes: Uint8Array | string) => Buffer.from(bytes).toString("base64");
const decoded = async (source: string, options = keep) => new Uint8Array(await (await (await tryTool(base64, source, options)).run()).files[0].blob.arrayBuffer());

describe("13. Base64 to file", () => {
  const bytes = Uint8Array.from({ length: 5000 }, (_, i) => (i * 31) & 255);
  const text = encode(bytes);

  it("gives back the exact bytes, however the text is wrapped", async () => {
    const pdf = tinyPdf();
    const wrapped = encode(pdf).replace(/.{76}/g, "$&\r\n");
    for (const source of [
      encode(pdf), wrapped, `data:application/pdf;base64,${encode(pdf)}`, `"${encode(pdf)}",`, encode(pdf).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, ""),
      `-----BEGIN X-----\n${wrapped}\n-----END X-----\n`, `Content-Type: application/pdf\r\nContent-Transfer-Encoding: base64\r\n\r\n${wrapped}`, encodeURIComponent(encode(pdf)), wrapped.replaceAll("\r\n", "\\r\\n"),
    ])
      expect(await decoded(source), source.slice(0, 40)).toEqual(pdf);
    for (const length of [1, 2, 3, 4, 5000]) expect(await decoded(encode(bytes.slice(0, length)))).toEqual(bytes.slice(0, length));
  });

  it("tells types apart by their content", async () => {
    const starts: [string, number[] | string][] = [
      ["png", [0x89, 0x50, 0x4e, 0x47, 0x0d]], ["jpg", [0xff, 0xd8, 0xff, 0xe0]], ["gif", "GIF89a"], ["pdf", "%PDF-1.7"], ["zip", [0x50, 0x4b, 3, 4, 0, 0]], ["xlsx", "PK\x03\x04....xl/workbook.xml"], ["exe", "MZ\x90\0"],
      ["json", '{"a": 1}'], ["xml", "<?xml version='1.0'?><a/>"], ["html", "<!DOCTYPE html><p>"], ["svg", "<svg xmlns=''>"], ["csv", "a,b\n1,2\n"], ["txt", "Hello there"], ["bin", [1, 2, 0, 200, 0, 7]], ["edi", x12("850", [order])],
    ];
    for (const [extension, start] of starts) expect(detectKind(typeof start === "string" ? Uint8Array.from(start, (c) => c.charCodeAt(0)) : Uint8Array.from(start)).extension, extension).toBe(extension);
  });

  it("warns when the type isn't what the text claims, or can run code", async () => {
    const { report } = await tryTool(base64, `data:image/png;base64,${encode("<html><script>1</script>")}`, keep);
    expect(report).toMatchObject({ claims: "image/png", kind: { extension: "html", risky: true, show: "text" } });
  });

  it("says when the text is cut short or has stray characters, and waits for a decision", async () => {
    expect((await tryTool(base64, encode(tinyPdf()).slice(0, 101), keep)).report.cutShort).toBe(true);
    const broken = `${text.slice(0, 100)}\n${text.slice(100, 120)}§${text.slice(120)}`;
    const { report, preview, run } = await tryTool(base64, broken, keep);
    expect([report.stray, report.strayAt]).toEqual([1, { line: 2, column: 21 }]);
    expect(preview.blocked).toContain("Copy the text again");
    await expect(run()).rejects.toThrow("Decide");
    expect(await decoded(broken, (r) => ({ ...keep(r), skipStray: true }))).toEqual(bytes);
  });

  it("explains text that isn't Base64", async () => {
    await expect(tryTool(base64, "Hello! This is a letter, and it's not encoded; is it?", keep)).rejects.toThrow(/doesn't look like Base64/);
    await expect(tryTool(base64, "data:text/plain,hello", keep)).rejects.toThrow("plain text");
    await expect(tryTool(base64, "", keep)).rejects.toThrow("empty");
  });

  it("makes file names safe", () => {
    expect(safeName("../../etc/pass\u202Ewd.pdf")).toBe("_.._etc_pass_wd.pdf");
  });
});

const ediOptions: EdiOptions = { document: 0, everything: true, format: "xlsx", exact: false };
const purchase = edi("850");
const bill = edi("810");

describe("14. EDI 850", () => {
  it("reads the order, addresses, and lines in plain English", async () => {
    const { report, preview, run } = await tryTool(purchase, x12("850", [order]), () => ediOptions);
    expect(report.problems).toEqual([]);
    expect(preview.document.number).toBe("PO-48213");
    expect(preview.document.facts.slice(0, 6).map((f) => [f.label, f.value])).toEqual([
      ["Purpose", "Original order"], ["Order type", "Standalone order"], ["Order number", "PO-48213"], ["Order date", "2026-03-02"], ["Currency", "USD"], ["Ship no earlier than", "2026-03-09"],
    ]);
    expect(preview.document.parties).toEqual([{ role: "Ship to", name: "Harbor Goods", id: "0044", lines: ["1200 Example Way", "Reno, NV 89501, US"] }]);
    expect(preview.document.lines[0]).toMatchObject({ quantity: "24", unit: "each", price: "9.95", amount: "238.80", description: "Desk lamp", ids: [{ label: "UPC", value: "036000291452" }, { label: "QX", value: "77" }] });
    expect(preview.document.checks.map((c) => c.agrees)).toEqual([true, true, true]);
    const book = await sheets((await run()).files[0].blob);
    expect(Object.keys(book)).toEqual(["Orders", "Lines", "Addresses", "Checks", "All segments"]);
    expect(book.Lines[1].slice(0, 8)).toEqual(["PO-48213", "1", 24, "each", 9.95, 238.8, "Desk lamp", "036000291452"]);
  });

  it("shows unknown segments and codes as they are", async () => {
    const { report, preview, run } = await tryTool(purchase, x12("850", [order]), () => ediOptions);
    expect(report.unknownSegments).toEqual(["XYZ"]);
    expect(report.unknownCodes).toBe(1);
    expect(preview.document.lines[0].more).toBe("XYZ: XYZ*partner*own");
    const all = (await sheets((await run()).files[0].blob))["All segments"];
    expect(all).toHaveLength(order.length + 1);
    expect(all.at(-4)!.slice(2)).toEqual(["XYZ", "Not known here", "Value 1: partner, Value 2: own", "XYZ*partner*own"]);
  });

  it("takes the separators from each file, not from habit", async () => {
    for (const how of [{ element: "|", segment: "\n" }, { element: "^", segment: "'\r\n" }, { element: "\x1d", segment: "\x1c", component: "\x1f" }, { trim: true }, { segment: "\r\n", component: ":" }]) {
      const { report, preview } = await tryTool(purchase, x12("850", [order], how), () => ediOptions);
      expect(report.problems, JSON.stringify(how)).toEqual([]);
      expect(preview.document.lines).toHaveLength(2);
    }
  });

  it("reads several orders and envelopes, each with its own separators", async () => {
    const second = order.map((s) => s.replace("PO-48213", "PO-2"));
    const text = x12("850", [order, second]) + x12("850", [second], { element: "|", segment: "\n" });
    const { report, run } = await tryTool(purchase, text, () => ediOptions);
    expect(report.documents.map((d) => d.number)).toEqual(["PO-48213", "PO-2", "PO-2"]);
    expect(report.delimiters).toHaveLength(2);
    expect((await sheets((await run()).files[0].blob)).Lines).toHaveLength(7);
  });

  it("reports counts that don't match and files that are cut short", async () => {
    const good = x12("850", [order]);
    const problems = async (text: string) => (await readX12(text, quietContext)).problems.join(" ");
    expect(await problems(good.replace(/SE\*\d+/, "SE*99"))).toContain("says it has 99 segments, but 14 were found");
    expect(await problems(good.replace(/IEA[\s\S]*/, ""))).toContain("no IEA line");
    expect(await problems(good.replace("IEA*1*000000101", "IEA*1*000000999"))).toContain("different control number");
  });

  it("explains other files, and never quotes them", async () => {
    await expect(tryTool(purchase, x12("810", [invoice("1")]), () => ediOptions)).rejects.toThrow("Read an EDI 810");
    await expect(tryTool(purchase, "ST*850*0001~", () => ediOptions)).rejects.toThrow("partway through");
    await expect(tryTool(purchase, "UNB+UNOA:1", () => ediOptions)).rejects.toThrow("EDIFACT");
    await expect(tryTool(purchase, fixtures.normal, () => ediOptions)).rejects.toThrow(/doesn't look like an X12/);
    await expect(tryTool(purchase, "", () => ediOptions)).rejects.toThrow("empty");
    await expect(tryTool(purchase, "ISA*00*", () => ediOptions)).rejects.toThrow("incomplete");
  });

  it("handles 100,000 lines, and the free limit counts line items", async () => {
    const big = ["BEG*00*SA*BIG**20260302", ...Array.from({ length: 100_000 }, (_, i) => `PO1*${i + 1}*1*EA*1.00**SK*${i}`), "CTT*100000"];
    const { report, run } = await tryTool(purchase, x12("850", [big]), () => ({ ...ediOptions, format: "csv" as const }), 1000);
    expect(report.lines).toBe(100_000);
    expect((await run()).summary).toMatchObject({ written: 1000, skipped: 99_000 });
  });
});

describe("EDI 855", () => {
  const read = (body: string[]) => tryTool(edi("855"), x12("855", [body]), () => ediOptions);
  it("says what the seller accepted, line by line", async () => {
    const { report, preview, run } = await read(reply);
    expect(report).toMatchObject({ verdict: "The seller didn’t accept this order exactly as it was.", unknownCodes: 0, unknownSegments: [], mismatched: [] });
    expect(preview.document.facts.map((f) => [f.label, f.value])).toEqual([["Purpose", "Original"], ["Answer", "Accepted with changes"], ["Order number", "PO-48213"], ["Order date", "2026-03-02"], ["Reply date", "2026-03-03"]]);
    expect(preview.document.lines.map((l) => l.extra)).toEqual([
      { Answer: "Accepted in another quantity, 20 each, Promised for delivery 2026-03-09; Out of stock, ships later, 4 each, Promised for delivery 2026-03-20", Confirmed: "20" },
      { Answer: "Accepted, 6 case", Confirmed: "6" }, { Answer: "Rejected, 12 each", Confirmed: "0" },
    ]);
    expect(report.notes.map((n) => n.text).join(" ")).toContain("2 lines are confirmed for less");
    const book = await sheets((await run()).files[0].blob);
    expect(book.Lines[0]).toEqual(["Order number", "Line", "Quantity", "Unit", "Unit price", "Line amount", "Answer", "Confirmed", "Description", "UPC", "Other details"]);
    expect(book.Lines[1][7]).toBe(20);
    expect(book.Replies[1][0]).toBe("PO-48213");
  });
  it("tells acceptance and rejection apart, and doesn't guess", async () => {
    const verdict = async (code: string, ...lines: string[]) => (await read([`BAK*00*${code}*1*20260302`, ...lines])).report.verdict;
    const line = "PO1*1*5*EA*1";
    expect(await verdict("AK")).toBe("The seller accepted this order.");
    expect(await verdict("RJ")).toBe("The seller rejected this order.");
    expect(await verdict("AD", line, "ACK*IA*5*EA")).toBe("The seller accepted this order.");
    expect(await verdict("AD", line, "ACK*IA*4*EA")).toContain("exactly as it was");
    expect(await verdict("AE", line, "ACK*IR*5*EA")).toBe("The seller rejected every line of this order.");
    expect(await verdict("QQ", line)).toBeNull();
    expect(await verdict("AD", line, "ACK*QQ*5*EA")).toContain("exactly as it was");
  });
});

describe("EDI 856", () => {
  const read = (body: string[]) => tryTool(edi("856"), x12("856", [body]), () => ediOptions);
  it("puts each item in its carton, pallet, and order", async () => {
    const { report, preview, run } = await read(shipment);
    expect(report).toMatchObject({ verdict: "This shipment has 3 item lines in 2 cartons.", notes: [], mismatched: [], unknownSegments: [] });
    expect(preview.document.number).toBe("SH-1");
    expect(preview.document.lines).toMatchObject([
      { line: "1", quantity: "10", unit: "each", description: "Desk lamp", extra: { "Order number": "PO-1", Pallet: "PALLET1", Carton: "CARTON1" }, more: "Quantity ordered: 12, Ordered unit: each" },
      { quantity: "2", extra: { "Order number": "PO-1", Pallet: "PALLET1", Carton: "CARTON2" }, more: expect.stringContaining("Carton: Packages") },
      { line: "7", quantity: "3", unit: "case", extra: { "Order number": "PO-2" } },
    ]);
    expect(preview.document.parties.map((p) => p.role)).toEqual(["Ship to", "Buyer for order PO-1"]);
    expect(preview.document.checks.map((c) => [c.label, c.agrees])).toEqual([["Number of levels", true], ["Sum of quantities", true], ["Number of cartons", true]]);
    expect((await sheets((await run()).files[0].blob)).Lines[0]).toEqual(["Shipment number", "Order number", "Pallet", "Carton", "Line", "Quantity", "Unit", "Description", "UPC", "SKU", "Other details"]);
  });
  it("finds cartons inside items too", async () => {
    const { preview } = await read(["BSN*00*1*20260309*1200*0002", "HL*1**S", "HL*2*1*O", "PRF*PO-1", "HL*3*2*I", "LIN**UP*1", "SN1**20*EA", "HL*4*3*P", "MAN*GM*A", "HL*5*3*P", "MAN*GM*B"]);
    expect(preview.document.lines).toMatchObject([{ quantity: "20", extra: { "Order number": "PO-1", Carton: "A, B" } }]);
  });
  it("points out repeated cartons, missing levels, and wrong counts, and survives a loop", async () => {
    const { report } = await read(["BSN*00*1*20260309*1200", "HL*1**S", "HL*2*9*P", "MAN*GM*A", "HL*3*1*P", "MAN*GM*A", "HL*4*1*P", "HL*5*5*I", "SN1**1*EA", "CTT*77"]);
    expect(report.notes.map((n) => n.tone)).toEqual(["problem", "problem", "care"]);
    expect(report.mismatched).toEqual([0]);
  });
});

describe("EDI 997", () => {
  const read = (...bodies: string[][]) => tryTool(edi("997"), x12("997", bodies), () => ediOptions);
  it("says what was rejected and why", async () => {
    const { report, preview, run } = await read(receipt);
    expect(report).toMatchObject({ verdict: "1 of 2 documents was rejected.", unknownSegments: [], unknownCodes: 0, mismatched: [] });
    expect(preview.document.number).toBe("1042");
    expect(preview.document.lines.map((l) => l.extra)).toEqual([
      { "Document type": "810, invoice", "Control number": "0001", Answer: "Accepted", "What’s wrong": "" },
      { "Document type": "810, invoice", "Control number": "0002", Answer: "Rejected", "What’s wrong": "IT1, segment 9 of the document: value 3 isn’t one of the allowed codes (“EACH”); TDS, segment 14 of the document: is required, but missing" },
    ]);
    expect((await sheets((await run()).files[0].blob)).Lines[0]).toEqual(["Group number", "Document type", "Control number", "Answer", "What’s wrong"]);
  });
  it("sums up groups, with or without a list of documents", async () => {
    const verdict = async (...bodies: string[][]) => (await read(...bodies)).report.verdict;
    expect(await verdict(["AK1*PO*1", "AK9*A*5*5*5"])).toBe("All 5 documents were accepted.");
    expect(await verdict(["AK1*PO*1", "AK9*R*5*5*0*2"])).toBe("All 5 documents were rejected.");
    expect(await verdict(["AK1*PO*1", "AK2*850*1", "AK5*E*5", "AK9*E*1*1*1"])).toBe("The document was accepted, but it has errors.");
    expect(await verdict(["AK1*PO*1", "AK9*A*2*2*2"], ["AK1*IN*2", "AK2*810*1", "AK5*R*4", "AK9*P*3*3*2"])).toBe("1 of 5 documents was rejected.");
    expect(await verdict(["AK1*PO*1", "AK2*850*1"])).toBeNull();
  });
});

describe("15. EDI 810", () => {
  const check = async (body: string[]) => (await tryTool(bill, x12("810", [body]), () => ediOptions)).preview.document.checks.at(-1)!;

  it("adds up lines, charges, allowances, and taxes exactly", async () => {
    // 238.80 + 324.00 + 28.14 tax + 32.50 freight - 20.00 promotion
    expect(await check(invoice("60344"))).toMatchObject({ stated: "603.44", found: "603.44", agrees: true });
    expect(await check(invoice("61380"))).toMatchObject({ stated: "613.80", found: "603.44", agrees: false });
  });

  it("accepts either way of rounding, prices per hundred, and small totals", async () => {
    const lines = ["BIG*20260316*1", "IT1*1*3*EA*0.335", "IT1*2*3*EA*0.335"];
    expect((await check([...lines, "TDS*201"])).agrees).toBe(true); // 2.01 in all
    expect((await check([...lines, "TDS*202"])).agrees).toBe(true); // 1.005 rounds to 1.01, twice
    expect((await check([...lines, "TDS*203"])).agrees).toBe(false);
    expect((await check(["BIG*20260316*1", "IT1*1*250*EA*8*HP", "TDS*2000"])).agrees).toBe(true);
    expect((await check(["BIG*20260316*1", "IT1*1*1*EA*.05", "TDS*5"])).stated).toBe("0.05");
  });

  it("says what it couldn't include", async () => {
    expect((await check(["BIG*20260316*1", "IT1*1*2*EA*5", "IT1*2*1*EA", "TDS*1000", "SAC*C*D240"])).note).toBe("1 line without a quantity or price and 1 allowance, charge, or tax without an amount");
  });

  it("puts charges and checks in the workbook", async () => {
    const { run } = await tryTool(bill, x12("810", [invoice("61380")]), () => ediOptions);
    const book = await sheets((await run()).files[0].blob);
    expect(book["Charges and taxes"].slice(1)).toEqual([["INV-7731", "Tax", "State or province sales tax", 28.14], ["INV-7731", "Charge", "Freight", 32.5], ["INV-7731", "Allowance", "Promotional allowance", -20]]);
    expect(book.Checks.at(-1)!.slice(0, 5)).toEqual(["INV-7731", "Invoice total", 613.8, 603.44, "No"]);
  });

  it("does exact decimal arithmetic", () => {
    expect(show(decimal("0.1")! + decimal("0.2")!)).toBe("0.30");
    expect(decimal("abc")).toBeNull();
    expect(show(decimal("-12.345")!)).toBe("-12.345");
  });
});
