import Papa from "papaparse";
import { describe, expect, it } from "vitest";
import { detectDelimiter, planRead, readRecords } from "@/lib/csv/read";
import { CsvReader, STRAY_QUOTE, UNCLOSED_QUOTE } from "@/lib/csv/reader";
import { quietContext } from "@/lib/csv/source";
import { csvRow, escapeFormula, isFormulaLike, TextBlob, utf8Length } from "@/lib/csv/write";
import { blobOf, fixtures } from "../fixtures";

function readAll(text: string, delimiter = ",", chunk = Infinity, expected = 0) {
  const reader = new CsvReader(delimiter);
  reader.expected = expected;
  const out = [];
  for (let at = 0; at < text.length; at += chunk) {
    reader.push(text.slice(at, at + chunk));
    for (let r = reader.next(); r; r = reader.next()) out.push(r);
  }
  reader.end();
  for (let r = reader.next(); r; r = reader.next()) out.push(r);
  return out;
}

async function readBlob(bytes: Uint8Array) {
  const blob = blobOf(bytes);
  const plan = await planRead(blob, {}, quietContext);
  const rows: string[][] = [];
  for await (const batch of readRecords(blob, plan, quietContext)) rows.push(...batch.map((r) => r.cells));
  return { plan, rows };
}

/** Small repeatable random generator, so a failure can be reproduced from its seed. */
function random(seed: number) {
  return (max: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return Math.floor((seed / 2147483648) * max);
  };
}

describe("reader on valid files", () => {
  it("agrees with PapaParse on 600 random files, whatever the chunk size", () => {
    const pieces = ["a", "1", " ", ",", ";", '"', "\n", "\r\n", "é", "東", "😀", "'", "x y", "0", ""];
    for (let seed = 1; seed <= 600; seed++) {
      const next = random(seed);
      const delimiter = [",", ";", "\t", "|"][next(4)];
      const eol = (["\n", "\r\n"] as const)[next(2)];
      const columns = 2 + next(4);
      const rows = Array.from({ length: 1 + next(8) }, () =>
        Array.from({ length: columns }, () => Array.from({ length: next(5) }, () => pieces[next(pieces.length)]).join("")),
      );
      const text = rows.map((r) => csvRow(r, delimiter)).join(eol);
      const oracle = Papa.parse<string[]>(text, { delimiter, newline: eol }).data;
      expect(oracle, `oracle, seed ${seed}`).toEqual(rows);
      for (const chunk of [Infinity, 1, 7]) {
        const got = readAll(text, delimiter, chunk);
        expect(got.map((r) => r.cells), `seed ${seed}, chunk ${chunk}`).toEqual(rows);
        expect(got.map((r) => r.raw + r.eol).join(""), `raw, seed ${seed}`).toBe(text);
      }
    }
  });

  it("handles mixed line endings and reports line numbers", async () => {
    const { rows } = await readBlob(fixtures.mixedEndings);
    expect(rows).toEqual([["a", "b"], ["1", "2"], ["3", "4"], ["5", "6"], ["7", "8"]]);
    const records = readAll('a,b\r\n"x\r\ny",1\n2,3');
    expect(records.map((r) => [r.line, r.lineCount])).toEqual([[1, 1], [2, 2], [4, 1]]);
  });

  it.each([
    ["semicolon", ";", ["1", "Lampe", "3,50"]],
    ["tab", "\t", ["1", "Lamp", "3.50"]],
    ["bom", ",", ["1", "Zoë"]],
    ["utf16", ",", ["1", "Zoë"]],
    ["windows1252", ",", ["1", "Zoë"]],
  ] as const)("reads the %s file", async (name, delimiter, firstRow) => {
    const { plan, rows } = await readBlob(fixtures[name]);
    expect(plan.delimiter).toBe(delimiter);
    expect(rows[0][0]).toBe("id");
    expect(rows[1]).toEqual(firstRow);
    expect(plan.encodingGuessed).toBe(name === "windows1252");
  });

  it("keeps characters whole when a megabyte boundary cuts through them", async () => {
    const text = `h,i\n${"é東😀,x\n".repeat(150_000)}`;
    const { rows } = await readBlob(new TextEncoder().encode(text));
    expect(rows).toHaveLength(150_001);
    expect(rows.slice(1).every((r) => r[0] === "é東😀" && r[1] === "x")).toBe(true);
  });

  it("doesn't mistake a row of empty tab-separated cells for a blank line", () => {
    expect(readAll("a\tb\n\t\n\n", "\t").map((r) => r.blank)).toEqual([false, false, true]);
  });
});

describe("reader on broken files", () => {
  const swallowing = 'id,name,qty\n1,"Widget,10\n2,Bolt,5\n3,Nut,6\n4,"Gadget",12\n5,Cap,1';

  it.each([Infinity, 1, 5])("recovers from a missing quote that other parsers swallow (chunk %s)", (chunk) => {
    const rows = readAll(swallowing, ",", chunk, 3);
    expect(rows.map((r) => r.cells)).toEqual([
      ["id", "name", "qty"], ["1", "Widget", "10"], ["2", "Bolt", "5"], ["3", "Nut", "6"], ["4", "Gadget", "12"], ["5", "Cap", "1"],
    ]);
    expect(rows[1].flags & UNCLOSED_QUOTE).toBeTruthy();
    expect(rows[1].line).toBe(2);
    // PapaParse loses rows 2 and 3 here. If this ever changes, reconsider using it.
    expect(Papa.parse(swallowing).data).toHaveLength(3);
  });

  it("recovers when the quote never closes", () => {
    expect(readAll('a,b\n1,"x\n2,y\n', ",", Infinity, 2).map((r) => r.cells)).toEqual([["a", "b"], ["1", "x"], ["2", "y"]]);
  });

  it("keeps a real multi-line note that contains stray quotes", () => {
    const rows = readAll('id,note\n1,"He said "hi" to\nme, then left"\n2,ok', ",", Infinity, 2);
    expect(rows.map((r) => r.cells)).toEqual([["id", "note"], ["1", 'He said "hi" to\nme, then left'], ["2", "ok"]]);
    expect(rows[1].flags).toBe(STRAY_QUOTE);
  });

  it("reads stray quotes without losing them", () => {
    expect(readAll('5" pipe,1')[0].cells).toEqual(['5" pipe', "1"]);
    expect(readAll('"He said "hi"",2')[0].cells).toEqual(['He said "hi"', "2"]);
    expect(readAll('1, "a,b" ,2')[0].cells).toEqual(["1", "a,b", "2"]);
  });
});

describe("file checks", () => {
  it("explains files that aren't CSVs", async () => {
    const zip = blobOf(new Uint8Array([0x50, 0x4b, 3, 4, 0, 0]));
    await expect(planRead(zip, {}, quietContext)).rejects.toThrow(/ZIP file or a damaged Excel workbook/);
    await expect(planRead(blobOf(fixtures.empty), {}, quietContext)).rejects.toThrow(/empty/);
    await expect(planRead(blobOf(new Uint8Array([1, 0, 0, 7, 9, 0])), {}, quietContext)).rejects.toThrow(/doesn't look like text/);
  });

  it("detects the separator even when cells contain others", () => {
    expect(detectDelimiter('a;b\n"x,y,z";1\n"p,q";2')).toBe(";");
    expect(detectDelimiter("name\nAda\nBo")).toBe(",");
  });
});

describe("writing", () => {
  it("flags only cells a spreadsheet could run", () => {
    for (const v of ["=1+1", "@SUM(A1)", "+cmd|x", "-foo", "\t=A1"]) expect(isFormulaLike(v), v).toBe(true);
    for (const v of ["-5", "+1 555 0100", "+1-555-0100", "-12.5", "-", "=", "a=b", "", "- 3"]) expect(isFormulaLike(v), v).toBe(false);
    expect(escapeFormula("=A1")).toBe("'=A1");
  });

  it("measures UTF-8 size correctly", () => {
    for (const v of ["abc", "é", "東京", "😀x", "\ud800", ""]) expect(utf8Length(v), v).toBe(new TextEncoder().encode(v).length);
  });

  it("writes a byte order mark only when asked", async () => {
    const out = new TextBlob(true);
    out.write("é");
    expect([...new Uint8Array(await out.finish().arrayBuffer())]).toEqual([0xef, 0xbb, 0xbf, 0xc3, 0xa9]);
  });
});
