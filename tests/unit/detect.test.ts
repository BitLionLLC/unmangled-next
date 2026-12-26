import { describe, expect, it } from "vitest";
import { limits } from "@/config/site";
import { quietContext } from "@/lib/csv/source";
import { detect } from "@/lib/tools/detect";
import { fixtures, invoice, order, tinyPdf, x12 } from "../fixtures";

const file = (content: string | Uint8Array, name = "data.csv") => new File([content as BlobPart], name);
const toolFor = async (content: string | Uint8Array, name?: string) => {
  const result = await detect([file(content, name)], false, quietContext);
  return result.found === "tool" ? result.tool : result.found;
};
const base64Of = (bytes: string | Uint8Array) => Buffer.from(bytes).toString("base64");

describe("finds the right tool for", () => {
  const cases: [string, string, string | Uint8Array, string?][] = [
    ["garbled text", "encoding", fixtures.garbled],
    ["an old encoding", "encoding", fixtures.windows1252],
    ["Cyrillic in an old encoding", "encoding", fixtures.cyrillic1251],
    ["Japanese in an old encoding", "encoding", fixtures.shiftJis],
    ["rows that don't line up", "columns", fixtures.broken],
    ["a Shopify product file", "shopify", fixtures.products],
    ["repeated rows", "duplicates", fixtures.repeated],
    ["mixed dates", "dates", fixtures.mixedDates],
    ["leading zeros", "zeros", fixtures.normal],
    ["long numbers", "zeros", fixtures.longNumbers],
    ["broken JSON", "json", '{"a": 1,}', "data.json"],
    ["broken JSON that starts with a comment", "json", '// settings\n{"a": 1}', "data.json"],
    ["valid JSON, whatever its name", "jsontable", '[{"a":1},{"a":2}]', "export.txt"],
    ["JSON Lines", "jsontable", '{"a":1}\n{"a":2}\n', "data.jsonl"],
    ["XML", "xml", '<?xml version="1.0"?><a><b>1</b><b>2</b></a>', "feed.xml"],
    ["XML that starts with a comment", "xml", "<!-- made today --><a><b>1</b><b>2</b></a>", "feed.xml"],
    ["an EDI order", "edi850", x12("850", [order]), "po.txt"],
    ["an EDI invoice", "edi810", x12("810", [invoice("58180")]), "inv.txt"],
    ["a data: address", "base64", `data:application/pdf;base64,${base64Of(tinyPdf())}`, "pasted.txt"],
    ["Base64 on one line", "base64", base64Of(tinyPdf()), "pasted.txt"],
    ["Base64 on many lines", "base64", base64Of("x".repeat(500)).replace(/.{76}/g, "$&\r\n"), "pasted.txt"],
  ];
  it.each(cases)("%s: %s", async (_, tool, content, name) => expect(await toolFor(content, name)).toBe(tool));

  it("more rows than Excel can hold", async () => {
    expect(await toolFor(`id\n${"1\n".repeat(limits.excelDataRows + 1)}`)).toBe("split");
  });
});

describe("doesn't invent a problem in", () => {
  const cases: [string, string][] = [
    ["an ordinary file", "id,name\n1,Ada\n2,Sam\n"],
    ["accents saved as UTF-8", "id,name\n1,Zoë\n2,Łukasz\n"],
    // Unclear dates are normal. Only a mix is a problem.
    ["dates in one format", "id,ordered\n1,03/04/2026\n2,05/06/2026\n3,12/25/2026\n4,07/07/2026\n"],
    ["a list of words, which could pass for Base64", "name\nAda\nSam\nMia\n"],
    ["a list of long IDs with a heading", `id\n${"a".repeat(39)}1\n${"b".repeat(39)}2\n`],
    ["a heading that starts like a program file", "MZone,name\na,Ada\nb,Sam\n"],
    ["a shop's price list", "Title,Type,Price\nMug,Kitchen,14.5\nTote,Bags,24\n"],
  ];
  it.each(cases)("%s", async (_, content) => expect(await toolFor(content)).toBe("nothing"));
});

it("day-first and month-first dates in one column are a mix", async () => {
  expect(await toolFor("id,ordered\n1,25/12/2026\n2,12/25/2026\n")).toBe("dates");
});

describe("says so when no tool can help:", () => {
  const cases: [string, RegExp, string | Uint8Array][] = [
    ["an empty file", /empty/, ""],
    ["a header without rows", /no rows/, fixtures.headerOnly],
    ["a workbook", /save a copy as CSV/, Uint8Array.of(0x50, 0x4b, 3, 4, 20, 0, 0, 0)],
    ["a PDF", /This is a PDF/, tinyPdf()],
    ["a picture", /This is a PNG image/, Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13)],
    ["a web page", /web page/, "<!doctype html><html><body>Hi</body></html>"],
    ["another EDI document", /no purchase order/, x12("850", [order]).replace("ST*850", "ST*856")],
  ];
  it.each(cases)("%s", async (_, message, content) => {
    await expect(detect([file(content)], false, quietContext)).rejects.toThrow(message);
  });
});

describe("several files", () => {
  const two = [file(fixtures.normal, "a.csv"), file(fixtures.normal, "b.csv")];
  it("asks what to do with CSVs", async () => expect(await detect(two, false, quietContext)).toEqual({ found: "several" }));
  it("goes by the first when they are alike", async () => expect(await detect(two, true, quietContext)).toMatchObject({ tool: "zeros" }));
  it("goes by the first when they aren't CSVs", async () =>
    expect(await detect([file("{a:1}", "a.json"), file("{b:1}", "b.json")], false, quietContext)).toMatchObject({ tool: "json" }));
});
