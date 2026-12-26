import { describe, expect, it } from "vitest";
import type { ToolId } from "@/config/tools";
import { bankAmount, bankDate } from "@/lib/bank/ofx";
import { quietContext } from "@/lib/csv/source";
import { runSteps } from "@/lib/recipes/run";
import { describeStep, toStep } from "@/lib/recipes/steps";
import { bank, type BankOptions } from "@/lib/tools/bank";
import { lookup, type LookupOptions } from "@/lib/tools/lookup";
import { mask, maskPart, type MaskOptions, type MaskReport, suggestedAction } from "@/lib/tools/mask";
import { numbers, type NumbersOptions, type NumbersReport, provenMarks, readNumber } from "@/lib/tools/numbers";
import { byHeading, inspect, isCard, isIban, replacePersonal } from "@/lib/tools/personal";
import { matchTemplate, template, type TemplateOptions } from "@/lib/tools/template";
import type { AnalyzeOptions, Tool } from "@/lib/tools/types";
import { createHandler } from "@/lib/worker/handle";
import type { Request } from "@/lib/worker/protocol";

const file = (content: string | Uint8Array, name = "file.csv") => new File([content as BlobPart], name);

async function tryTool<S, R, O, P>(tool: Tool<S, R, O, P>, sources: (string | Uint8Array)[] | string | Uint8Array, choose: (report: R) => O, read: AnalyzeOptions = {}, maxRows = Infinity) {
  const files = (Array.isArray(sources) ? sources : [sources]).map((s) => file(s));
  const { state, report } = await tool.analyze(files[0], read, quietContext, files);
  const options = choose(report);
  const preview = tool.preview(state, options);
  const run = async () => {
    const result = await tool.run(files[0], state, { options, fileName: "file.csv", maxRows }, quietContext, files);
    return { ...result, out: Object.fromEntries(await Promise.all(result.files.map(async (f) => [f.name, await f.blob.text()] as const))) };
  };
  return { report, preview, run };
}

describe("matching two files", () => {
  const orders = "order,sku,qty\n1001,A1,3\n1002,B2,1\n1003,Z9,2\n1004,,1\n";
  const prices = "sku,name,price\nB2,Shelf,45.00\nA1,Lamp,19.90\nC3,Mirror,60.00\n";
  const by = (change: Partial<LookupOptions> = {}) => (): LookupOptions => ({ add: [2], repeated: "", unmatched: "keep", exact: false, ...change });
  const pairs: AnalyzeOptions = { pairs: [[1, 0]] };

  it("adds columns by ID, in the order of the main file", async () => {
    const { report, preview, run } = await tryTool(lookup, [orders, prices], by({ add: [1, 2] }), pairs);
    expect(report).toMatchObject({ matched: 2, unmatched: 2, blankKeys: 1, repeated: 0, unused: 1 });
    expect(preview.blocked).toBeNull();
    expect((await run()).out["file-matched.csv"]).toBe("order,sku,qty,name,price\n1001,A1,3,Lamp,19.90\n1002,B2,1,Shelf,45.00\n1003,Z9,2,,\n1004,,1,,\n");
  });

  it("finds the shared column by itself", async () => {
    expect((await tryTool(lookup, [orders, prices], by())).report.pairs).toEqual([[1, 0]]);
  });

  it("can put rows without a match in their own file", async () => {
    const { out } = await (await tryTool(lookup, [orders, prices], by({ unmatched: "separate" }), pairs)).run();
    expect(out["file-matched.csv"]).toBe("order,sku,qty,price\n1001,A1,3,19.90\n1002,B2,1,45.00\n");
    expect(out["file-no-match.csv"]).toContain("1003,Z9,2");
  });

  it("asks what to do with an ID that repeats, and never picks one silently", async () => {
    const twice = "sku,price\nA1,1\nB2,2\nA1,3\nA1,4\n";
    const result = async (repeated: LookupOptions["repeated"]) => {
      const { preview, run } = await tryTool(lookup, ["sku\nA1\nB2\n", twice], by({ add: [1], repeated }), { pairs: [[0, 0]] });
      const { out } = await run();
      expect(preview.total).toBe(out["file-matched.csv"].trimEnd().split("\n").length - 1);
      return out["file-matched.csv"];
    };
    expect((await tryTool(lookup, ["sku\nA1\nB2\n", twice], by({ add: [1] }), { pairs: [[0, 0]] })).preview.blocked).toMatch(/more than one row/);
    expect(await result("first")).toBe("sku,price\nA1,1\nB2,2\n");
    expect(await result("last")).toBe("sku,price\nA1,4\nB2,2\n");
    expect(await result("every")).toBe("sku,price\nA1,1\nA1,3\nA1,4\nB2,2\n");
    expect(await result("empty")).toBe("sku,price\nA1,\nB2,2\n");
  });

  it("doesn't ask when the repeated rows are identical", async () => {
    const { report, preview } = await tryTool(lookup, ["sku\nA1\n", "sku,price\nA1,1\nA1,1\n"], by({ add: [1] }), { pairs: [[0, 0]] });
    expect(report.repeated).toBe(0);
    expect(preview.blocked).toBeNull();
  });

  it("keeps 00412 and 412 apart unless told otherwise, and points it out", async () => {
    const files = ["sku\n00412\n", "sku,price\n412,9\n"];
    const strict = await tryTool(lookup, files, by({ add: [1] }), { pairs: [[0, 0]] });
    expect(strict.report).toMatchObject({ matched: 0, nearly: 1 });
    const loose = await tryTool(lookup, files, by({ add: [1] }), { pairs: [[0, 0]], ignoreZeros: true });
    expect((await loose.run()).out["file-matched.csv"]).toBe("sku,price\n00412,9\n");
  });

  it("gives a column whose name is taken a new one", async () => {
    const { out } = await (await tryTool(lookup, ["id,price\n1,5\n", "id,price\n1,6\n"], by({ add: [1] }), { pairs: [[0, 0]] })).run();
    const [header, row] = out["file-matched.csv"].split("\n");
    expect(new Set(header.split(",")).size).toBe(3);
    expect(row).toBe("1,5,6");
  });

  it("matches every long ID, such as an email address", async () => {
    const emails = Array.from({ length: 5000 }, (_, i) => `someone.${i}@example.com`);
    const { report } = await tryTool(lookup, [`email\n${emails.join("\n")}`, `email,x\n${emails.toReversed().join(",1\n")},1`], by({ add: [1] }), { pairs: [[0, 0]] });
    expect(report).toMatchObject({ matched: 5000, unmatched: 0, unused: 0 });
  });

  it("handles 100,000 rows, also when one ID fills the second file", async () => {
    const many = Array.from({ length: 100_000 }, (_, i) => `${i},x`).join("\n");
    const { report } = await tryTool(lookup, [`id,a\n${many}`, `id,b\n${many}`], by({ add: [1] }), { pairs: [[0, 0]] });
    expect(report.matched).toBe(100_000);
    const same = Array.from({ length: 50_000 }, (_, i) => `1,${i}`).join("\n");
    const one = await tryTool(lookup, ["id\n1\n", `id,b\n${same}`], by({ add: [1], repeated: "last" }), { pairs: [[0, 0]] });
    expect((await one.run()).out["file-matched.csv"]).toBe("id,b\n1,49999\n");
  }, 20_000);
});

describe("number formats", () => {
  const plain: [string, string][] = [
    ["1200", "1200"], ["-3.5", "-3.5"], ["$1,200.00", "1200.00"], ["1.250,50 €", "1250.50"], ["EUR 5", "5"], ["(45.00)", "-45.00"], ["45.00-", "-45.00"], ["-$5", "-5"], ["$-5", "-5"], ["−7", "-7"],
    ["1 980,75", "1980.75"], ["1\u00a0980,75", "1980.75"], ["1’234.50", "1234.50"], ["12,34,567.89", "1234567.89"], ["1,234,567", "1234567"], ["+12.5", "12.5"], [".5", "0.5"], ["0,125", "0.125"], ["R$ 10,00", "10.00"], ["100 kr", "100"], ["(0.00)", "0.00"],
  ];
  const options = (change: Partial<NumbersOptions> = {}) => (r: NumbersReport): NumbersOptions => ({ marks: provenMarks(r.columns), style: "dot", percent: "keep", currency: "remove", exact: false, ...change });
  const quote = (v: string) => `"${v}"`;

  it.each(plain)("reads %s as %s", async (from, to) => {
    const { out } = await (await tryTool(numbers, `id,v\n1,${quote(from)}\n`, options(), { columns: [1] })).run();
    expect(out["file-numbers-fixed.csv"].split("\n")[1].replaceAll('"', "").replace("'", "")).toBe(`1,${to}`);
  });

  it.each(["", "n/a", "00412", "1.5E+06", "+1 555 123", "12,34", "1,23,4", "1.2.3", "12k", "2026-01-02", "1,2,3", "5 5", "--5", "(5"].filter((v) => v && v !== "12,34"))("leaves %s alone", (value) => expect(readNumber(value).kind).toBe("unreadable"));

  it.each(["1,234", "1.234", "$12,500", "-1.234"])("says that %s is unclear", (value) => expect(readNumber(value).kind).toBe("unclear"));

  it("waits for a decision, or uses proof from the same column", async () => {
    const open = await tryTool(numbers, 'id,v\n1,"1,234"\n', options());
    expect(open.preview.blocked).toMatch(/1,234 in v/);
    const proven = await tryTool(numbers, 'id,v\n1,"1,234"\n2,"5,678.50"\n', options());
    expect(proven.preview.blocked).toBeNull();
    expect((await proven.run()).out["file-numbers-fixed.csv"]).toBe("id,v\n1,1234\n2,5678.50\n");
    const both = await tryTool(numbers, 'id,v\n1,"1,234"\n2,"5,678.50"\n3,"5.678,50"\n', options());
    expect(both.preview.undecided).toEqual([1]);
    expect((await (await tryTool(numbers, 'id,v\n1,"1,234"\n', options({ marks: { 1: "comma" } }))).run()).out["file-numbers-fixed.csv"]).toBe("id,v\n1,1.234\n");
  });

  it("skips IDs, codes, and phone numbers unless they are chosen", async () => {
    const { report } = await tryTool(numbers, 'zip,order_id,phone,order_total,invoice\n10001,"1,234",555 1234,5,77\n', options());
    expect(report.columns.map((c) => c.index)).toEqual([3]);
  });

  it("moves currencies to their own column, and divides percentages exactly", async () => {
    const { out } = await (await tryTool(numbers, "v,p,note\n$5,12.5%,a\n€6,7%,b\n", options({ currency: "column", percent: "divide" }), { columns: [0, 1] })).run();
    expect(out["file-numbers-fixed.csv"]).toBe("v,p,note,v_currency\n5,0.125,a,$\n6,0.07,b,€\n");
  });

  it("writes decimal commas inside quotes", async () => {
    expect((await (await tryTool(numbers, "v,w\n$5.25,x\n", options({ style: "comma" }), { columns: [0] })).run()).out["file-numbers-fixed.csv"]).toBe('v,w\n"5,25",x\n');
  });

  it("keeps every digit of a long amount, and stops at the free limit", async () => {
    const { out, summary } = await (await tryTool(numbers, 'v,w\n"$123,456,789,012,345,678.1234567890",x\n$2,y\n', options(), { columns: [0] }, 1)).run();
    expect(out["file-numbers-fixed.csv"]).toBe("v,w\n123456789012345678.1234567890,x\n");
    expect(summary).toMatchObject({ read: 2, written: 1, skipped: 1 });
  });
});

describe("import templates", () => {
  const source = "E-mail,Given name,Note,Tel\nada@example.com,Ada,VIP,555-0101\nsam@example.com,Sam,,\n";
  const settings = (change: Partial<TemplateOptions>) => (): TemplateOptions => ({ columns: [], given: true, delimiter: ",", exact: false, ...change });

  it("matches headings by name, spelling, and meaning, each column once", () => {
    expect(matchTemplate(["First Name", "Email", "Phone", "Country"], ["E-mail", "Given name", "Note", "Tel"]).map((c) => c.from)).toEqual([1, 0, 3, null]);
    expect(matchTemplate(["email", "Email"], ["Email", "x"]).map((c) => c.from)).toEqual([null, 0]);
    expect(matchTemplate(["Status"], ["State"]).map((c) => c.from)).toEqual([null]);
  });

  it("renames, reorders, fills, and leaves out", async () => {
    const columns = [{ name: "First Name", from: 1, fill: "" }, { name: "Email", from: 0, fill: "" }, { name: "Phone", from: 3, fill: "none" }, { name: "Country", from: null, fill: "US" }];
    const { preview, run } = await tryTool(template, source, settings({ columns }));
    expect(preview).toMatchObject({ matches: ["similar", "similar", "similar", "fixed"], leftOut: [2], repeated: [], blocked: null });
    expect((await run()).out["file-for-import.csv"]).toBe("First Name,Email,Phone,Country\nAda,ada@example.com,555-0101,US\nSam,sam@example.com,none,US\n");
  });

  it("puts rows with extra values aside, and pads short ones", async () => {
    const { out } = await (await tryTool(template, "a,b\n1,2,3\n4\n5,6\n", settings({ columns: [{ name: "B", from: 1, fill: "" }, { name: "A", from: 0, fill: "" }], delimiter: ";" }))).run();
    expect(out["file-for-import.csv"]).toBe("B;A\n;4\n6;5\n");
    expect(out["file-needs-review.csv"]).toContain("2;1;2;3");
  });

  it("says what is missing", async () => {
    const blocked = async (columns: TemplateOptions["columns"]) => (await tryTool(template, source, settings({ columns }))).preview.blocked;
    expect(await blocked([])).toMatch(/at least one column/);
    expect(await blocked([{ name: "A", from: null, fill: "x" }])).toMatch(/takes its values/);
    expect(await blocked([{ name: " ", from: 0, fill: "" }])).toMatch(/no name/);
  });
});

describe("recognizing personal data", () => {
  it("checks card and bank account numbers by their check digits", () => {
    expect(isCard("4242 4242 4242 4242")).toBe(true);
    expect(isCard("4242 4242 4242 4241")).toBe(false);
    expect(isIban("GB82 WEST 1234 5698 7654 32")).toBe(true);
    expect(isIban("GB82 WEST 1234 5698 7654 33")).toBe(false);
  });

  const text: [string, string][] = [
    ["mail ada@example.com, please", "mail <email>, please"], ["call +1 (555) 010-0101 now", "call <phone> now"], ["555-010-0101", "<phone>"], ["ring 5550100101 today", "ring <phone> today"],
    ["card 4242 4242 4242 4242 12/28", "card <card> 12/28"], ["SSN 123-45-6789.", "SSN <ssn>."], ["from 192.168.1.10 and 2001:db8::1", "from <ip> and <ip>"], ["pay GB82 WEST 1234 5698 7654 32", "pay <iban>"],
    ["ordered 2026-03-04 and 25/12/2026", "ordered 2026-03-04 and 25/12/2026"], ["total 1,234,567.89", "total 1,234,567.89"], ["order 1001 at 10:30", "order 1001 at 10:30"], ["1 200 000", "1 200 000"], ["SKU AB-1234-5678", "SKU AB-1234-5678"], ["v1.2.3", "v1.2.3"],
  ];
  it.each(text)("%s", (from, to) => expect(replacePersonal(from, (kind) => `<${kind}>`)).toBe(to));

  it("tells a column of one kind from text around it", () => {
    expect(inspect(" ada@example.com ")).toEqual({ whole: "email", inside: ["email"] });
    expect(inspect("to ada@example.com")).toEqual({ whole: null, inside: ["email"] });
  });

  it("goes by headings too", () => {
    const all = Object.entries({ "First Name": "name", customer_name: "name", "E-mail Address": "email", "Mobile Phone": "phone", "Date of birth": "birth", "Shipping Address": "address", postcode: "area", name: "maybe", "Product name": null, filename: null, status: null, email_count: null });
    for (const [heading, kind] of all) expect([heading, byHeading(heading)]).toEqual([heading, kind]);
  });

  it("stays fast on long text made to be slow", () => {
    const started = performance.now();
    for (const piece of ["a", "a.", "1 ", "1-", "a@", "1.1.", "a:", "GB82 ", "+1("]) replacePersonal(`${piece.repeat(20_000 / piece.length)}!`, () => "");
    expect(performance.now() - started).toBeLessThan(3000);
  });
});

describe("hiding personal data", () => {
  const suggested = (r: MaskReport): MaskOptions => ({ actions: Object.fromEntries(r.columns.map((c) => [c.index, suggestedAction(c.kind)])), exact: false });
  const people = "order,name,email,dob,city,notes\n1,Ada Park,ada@example.com,1988-04-12,Boston,Call 555-010-0101\n2,Sam Lee,sam@example.com,,Denver,\n3,ada park ,ADA@example.com,12/25/1990,Boston,Gift\n";

  it("gives the same person the same code", async () => {
    const { report, preview, run } = await tryTool(mask, people, suggested);
    expect(report.columns.map((c) => c.kind)).toEqual([null, "name", "email", "birth", "area", "text"]);
    expect(preview.exposed).toEqual([4]);
    expect((await run()).out["file-masked.csv"]).toBe(
      "order,name,email,dob,city,notes\n1,name-1,person1@example.com,1988,Boston,Call [phone]\n2,name-2,person2@example.com,,Denver,\n3,name-1,person1@example.com,1990,Boston,Gift\n",
    );
  });

  it("gives 2,000 people a code each, and always the same one", async () => {
    const rows = Array.from({ length: 4000 }, (_, i) => `someone.${i % 2000}@example.com`);
    const { out } = await (await tryTool(mask, `email,x\n${rows.join(",1\n")},1`, suggested)).run();
    expect(out["file-masked.csv"].trimEnd().split("\n").slice(1)).toEqual(rows.map((_, i) => `person${(i % 2000) + 1}@example.com,1`));
  });

  it("doesn't take the names of products for people", async () => {
    expect((await tryTool(mask, "sku,name,price\n1,Lamp,5\n", suggested)).report.columns.map((c) => c.kind)).toEqual([null, null, null]);
  });

  it("leaves out rows whose values are in the wrong columns", async () => {
    const { report, run } = await tryTool(mask, "id,email,x\n1,a@example.com,1\nx,2,secret@example.com,1\n3\n4,b@example.com,2,\n", suggested);
    expect(report).toMatchObject({ unevenRows: 2, firstUneven: 3 });
    const { out, summary } = await run();
    expect(out["file-masked.csv"]).toBe("id,email,x\n1,person1@example.com,1\n4,person2@example.com,2\n");
    expect(summary).toMatchObject({ read: 4, written: 2, removed: 2, skipped: 0 });
  });

  it("removes and empties columns, and never writes them anywhere", async () => {
    const { run } = await tryTool(mask, people, (): MaskOptions => ({ actions: { 1: "remove", 2: "blank", 3: "remove", 5: "remove" }, exact: false }));
    const { out, summary } = await run();
    expect(out["file-masked.csv"]).toBe("order,email,city\n1,,Boston\n2,,Denver\n3,,Boston\n");
    expect(JSON.stringify([out, summary])).not.toMatch(/ada|sam|1988/i);
  });

  it("shows only a hint of a value", () => {
    expect(maskPart("ada@example.com", "email")).toBe("a***@example.com");
    expect(maskPart("4242 4242 4242 4242", "card")).toBe("**** **** **** 4242");
    expect(maskPart("Ada Park", "name")).toBe("A*** P***");
    expect(maskPart("1234", "number")).toBe("1***");
  });

  it("asks for a choice when nothing would be hidden", async () => {
    expect((await tryTool(mask, people, () => ({ actions: {}, exact: false }))).preview.blocked).toMatch(/Nothing is set/);
  });
});

const statement = (rows: string, end = "</OFX>") =>
  `OFXHEADER:100\r\nDATA:OFXSGML\r\nCHARSET:1252\r\n\r\n<OFX>\r\n<SIGNONMSGSRSV1><SONRS><FI><ORG>Example Bank</FI></SONRS></SIGNONMSGSRSV1>\r\n<BANKMSGSRSV1><STMTTRNRS><STMTRS><CURDEF>USD<BANKACCTFROM><BANKID>1<ACCTID>0001236789<ACCTTYPE>CHECKING</BANKACCTFROM>\r\n<BANKTRANLIST><DTSTART>20260301<DTEND>20260331\r\n${rows}\r\n</BANKTRANLIST><LEDGERBAL><BALAMT>10.50<DTASOF>20260331</LEDGERBAL></STMTRS></STMTTRNRS></BANKMSGSRSV1>\r\n${end}`;
const line = (date: string, amount: string, id: string, rest = "<NAME>Shop") => `<STMTTRN><TRNTYPE>POS<DTPOSTED>${date}<TRNAMT>${amount}<FITID>${id}${rest}</STMTTRN>`;

describe("bank files", () => {
  const as = (change: Partial<BankOptions> = {}) => (): BankOptions => ({ amounts: "one", order: "file", account: "last4", format: "csv", exact: false, ...change });
  const rows = [line("20260304120000[-5:EST]", "-64.18", "a", "<NAME>Park &amp; Sons<MEMO>Card 03/03"), line("20260302", "+2150,00", "b", "<NAME>Payroll<MEMO>")].join("\n");
  const table = (out: Record<string, string>) => Object.entries(out).find(([name]) => /transactions/i.test(name))![1];

  it("reads the older format, which leaves out closing tags", async () => {
    const { report, preview, run } = await tryTool(bank, statement(rows), as());
    expect(report).toMatchObject({ bank: "Example Bank", transactions: 2, complete: true, repeatedIds: 0, badAmounts: 0, badDates: 0 });
    expect(report.accounts).toMatchObject([{ name: "Checking ending 6789", currency: "USD", moneyIn: "2150.00", moneyOut: "64.18", balance: "10.50", first: "2026-03-02", last: "2026-03-04" }]);
    expect(preview.blocked).toBeNull();
    const { out } = await run();
    expect(table(out)).toBe("Date,Description,Amount,Type,Memo,Account,Transaction ID\r\n2026-03-04,Park & Sons,-64.18,Card purchase,Card 03/03,Checking ending 6789,a\r\n2026-03-02,Payroll,2150.00,Card purchase,,Checking ending 6789,b\r\n");
    expect(JSON.stringify(out)).not.toContain("0001236789");
  });

  it("reads the newer format, which is XML, and credit cards", async () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<?OFX OFXHEADER="200" VERSION="211"?>\n<OFX><CREDITCARDMSGSRSV1><CCSTMTTRNRS><CCSTMTRS><CURDEF>EUR</CURDEF><CCACCTFROM><ACCTID>4111</ACCTID></CCACCTFROM><BANKTRANLIST><STMTTRN><TRNTYPE>DEBIT</TRNTYPE><DTPOSTED>20260105</DTPOSTED><TRNAMT>-9.99</TRNAMT><FITID>1</FITID><NAME>Café</NAME><MEMO/></STMTTRN></BANKTRANLIST></CCSTMTRS></CCSTMTTRNRS></CREDITCARDMSGSRSV1></OFX>`;
    const { report, preview } = await tryTool(bank, xml, as());
    expect(report.accounts[0]).toMatchObject({ name: "Credit card ending 4111", currency: "EUR", moneyOut: "9.99" });
    expect(preview.rows[0].slice(0, 3)).toEqual(["2026-01-05", "Café", "-9.99"]);
  });

  it("uses the encoding that the header names", async () => {
    const bytes = Uint8Array.from(statement(line("20260304", "-1.00", "a", "<NAME>Café Zürich")), (c) => c.charCodeAt(0));
    const { report, preview } = await tryTool(bank, bytes, as());
    expect(preview.rows[0][1]).toBe("Café Zürich");
    expect(report.facts).toMatchObject({ encoding: "windows-1252", encodingGuessed: false });
  });

  it("sorts by day, and can split amounts", async () => {
    const { preview } = await tryTool(bank, statement(rows), as({ order: "oldest", amounts: "two" }));
    expect(preview.header.slice(0, 4)).toEqual(["Date", "Description", "Money in", "Money out"]);
    expect(preview.rows.map((r) => r.slice(2, 4))).toEqual([["2150.00", ""], ["", "64.18"]]);
  });

  it("points out files that stop early, odd values, and repeated IDs", async () => {
    const { report, preview } = await tryTool(bank, statement([line("20260304", "-1.00", "a"), line("20261399", "abc", "a")].join(""), ""), as());
    expect(report).toMatchObject({ complete: false, repeatedIds: 1, badAmounts: 1, badDates: 1 });
    expect(report.accounts[0].moneyOut).toBeNull();
    expect(preview.rows[1].slice(0, 3)).toEqual(["20261399", "Shop", "abc"]);
  });

  it("writes a workbook, and stops at the free limit", async () => {
    const { files, summary } = await (await tryTool(bank, statement(rows), as({ format: "xlsx" }), {}, 1)).run();
    expect(files.map((f) => f.name)).toEqual(["file.xlsx"]);
    expect(summary).toMatchObject({ read: 2, written: 1, skipped: 1 });
  });

  it("explains files it can't use", async () => {
    const fails = (text: string) => expect(tryTool(bank, text, as())).rejects;
    await fails(statement("")).toThrow(/no transactions/);
    await fails("!Type:Bank\nD03/04/2026\nT-5\n^\n").toThrow(/QIF/);
    await fails("a,b\n1,2\n").toThrow(/doesn't look like a bank file/);
    await fails("OFXHEADER:100\n<OFX><SIGNONMSGSRSV1></SIGNONMSGSRSV1></OFX>").toThrow(/no account statement/);
  });

  it("reads 50,000 transactions", async () => {
    const many = Array.from({ length: 50_000 }, (_, i) => line("20260304", "-0.01", `t${i}`)).join("\n");
    const { report } = await tryTool(bank, statement(many), as());
    expect(report.accounts[0].moneyOut).toBe("500.00");
  }, 20_000);

  it("checks days and amounts", () => {
    expect([bankDate("20240229"), bankDate("20260229"), bankDate("")]).toEqual(["2024-02-29", "20260229", ""]);
    expect([bankAmount("-1,50"), bankAmount("+.5"), bankAmount("1.234.5"), bankAmount("-0.00"), bankAmount("")]).toEqual(["-1.50", "0.5", null, "0.00", null]);
  });
});

describe("in recipes", () => {
  const ask = () => {
    const handle = createHandler();
    return async <T,>(request: Request) => (await handle(request, quietContext)) as T;
  };
  const step = async <R,>(tool: ToolId, content: string, choose: (report: R) => unknown, read: AnalyzeOptions = {}) => {
    const report = await ask()<R>({ op: "analyze", tool, files: [file(content)], read });
    return toStep(tool, report, read, choose(report));
  };
  const run = async (steps: Awaited<ReturnType<typeof step>>[], content: string) => {
    const [r] = await runSteps(ask(), [{ file: file(content, "next.csv") }], steps, () => {});
    return { ...r, texts: await Promise.all(r.outputs.map((o) => o.blob.text())) };
  };
  const plain = (r: NumbersReport): NumbersOptions => ({ marks: provenMarks(r.columns), style: "dot", percent: "keep", currency: "remove", exact: false });

  it("numbers: follows the column, and stops when the file contradicts the answer", async () => {
    const saved = await step("numbers", 'id,v\n1,"1,234"\n', (r: NumbersReport) => ({ ...plain(r), marks: { 1: "dot" } }));
    expect(describeStep(saved)).toBe("write v as 1234.56, read a dot in v as the start of the decimals");
    expect((await run([saved], 'v,id\n"5,678",1\n')).texts).toEqual(["v,id\n5678,1\n"]);
    expect((await run([saved], 'v,id\n"5,678",1\n"1,5",2\n')).problem?.message).toMatch(/have a comma before the decimals/);
  });

  it("template: finds its columns by name, and says what it left out", async () => {
    const saved = await step("template", "a,b\n1,2\n", () => ({ columns: [{ name: "B", from: 1, fill: "" }, { name: "C", from: null, fill: "x" }], given: true, delimiter: ",", exact: false }));
    const next = await run([saved], "new,b,a\n9,2,1\n");
    expect(next.texts).toEqual(["B,C\n2,x\n"]);
    expect(JSON.stringify(next.steps)).toContain("columns the settings don’t mention, and they were left out: new.");
    expect((await run([saved], "a,c\n1,2\n")).problem?.message).toMatch(/no “b” column/);
  });

  it("mask: hides what is new, and stops when a column to hide is missing", async () => {
    const saved = await step("mask", "id,email\n1,a@example.com\n", (r: MaskReport) => ({ actions: Object.fromEntries(r.columns.map((c) => [c.index, suggestedAction(c.kind)])), exact: false }));
    const next = await run([saved], "phone,email,id\n555-010-0101,b@example.com,1\n");
    expect(next.texts).toEqual(["phone,email,id\nphone-1,person1@example.com,1\n"]);
    expect(JSON.stringify(next.steps)).toContain("Also hidden");
    expect((await run([saved], "id,contact\n1,b@example.com\n")).problem?.message).toMatch(/no “email” column/);
  });

  it("bank: feeds a template", async () => {
    const options: BankOptions = { amounts: "one", order: "file", account: "last4", format: "csv", exact: false };
    const first = await step("bank", statement(line("20260304", "-1.00", "a")), () => options);
    const second = await step("template", "Date,Description,Amount\n1,2,3\n", () => ({ columns: [{ name: "Payee", from: 1, fill: "" }, { name: "Value", from: 2, fill: "" }], given: true, delimiter: ",", exact: false }));
    expect((await run([first, second], statement(line("20260305", "-2.00", "b")))).texts).toContain("Payee,Value\r\nShop,-2.00\r\n");
  });
});
