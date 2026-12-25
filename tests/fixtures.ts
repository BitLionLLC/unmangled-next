/**
 * Test files, built in code so that editors and git can't quietly change their line
 * endings, byte order marks, or encodings.
 */
const utf8 = (text: string) => new TextEncoder().encode(text);

function utf16le(text: string) {
  const out = new Uint8Array(text.length * 2 + 2);
  out.set([0xff, 0xfe]);
  for (let i = 0; i < text.length; i++) {
    out[i * 2 + 2] = text.charCodeAt(i) & 0xff;
    out[i * 2 + 3] = text.charCodeAt(i) >> 8;
  }
  return out;
}

const latin1 = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));

export const fixtures = {
  normal: utf8('id,sku,name,qty\n1,00412,Desk lamp,4\n2,00087,"Shelf, oak",2\n3,10020,Hook,12\n'),
  empty: utf8(""),
  headerOnly: utf8("id,sku,name\n"),
  blankLinesOnly: utf8("\n\n  \n"),
  quotedBreaks: utf8('id,note,qty\r\n1,"line one\r\nline two",4\r\n2,"has ""quotes""",5\r\n'),
  semicolon: utf8("id;name;price\n1;Lampe;3,50\n2;Regal;12,00\n"),
  tab: utf8("id\tname\tprice\n1\tLamp\t3.50\n2\tShelf\t12.00\n"),
  bom: utf8("\uFEFFid,name\n1,Zoë\n2,Łukasz\n"),
  utf16: utf16le("id,name\n1,Zoë\n2,東京\n"),
  windows1252: latin1("id,name\n1,Zoë\n2,Señor\n"),
  mixedEndings: utf8('a,b\r\n1,2\n3,4\r5,"6"\r\n7,8'),
  international: utf8("id,name,city\n1,山田太郎,東京\n2,Мария,Москва\n3,أحمد,القاهرة\n4,😀 Emoji,Zürich\n"),
  blankLines: utf8("id,name\n1,a\n\n2,b\n\n\n"),
  longNumbers: utf8(
    "order_id,zip,upc,size,code,price\n12345678901234567890,02134,036000291452,3-4,1E5,19.90\n12345678901234567,10001,136000291452,MAR1,ABC,5\n42,00501,1.23457E+14,L,2E3,0.50\n",
  ),
  formulas: utf8('id,note,balance\n1,"=HYPERLINK(""http://x.test"",""hi"")",-5\n2,@SUM(A1),+1 555 0100\n3,plain,-12.5\n4,-foo,0\n'),
  /** One of every problem tool 5 can name. Six columns; the first is always a number. */
  broken: utf8(
    [
      "id,name,city,email,qty,joined",
      "1,Ada Park,Boston,ada@example.com,4,2026-01-02", // line 2: fine
      "2,Lee, Sam,Denver,sam@example.com,2,2026-01-03", // 3: extra comma
      "3,Mia Cole,Austin,mia@example.com", // 4: short
      '4,"Ivo Brandt,Miami,ivo@example.com,1,2026-01-05', // 5: missing closing quote
      '5,"Noor "No" Aziz",Reno,noor@example.com,7,2026-01-06', // 6: stray quotes
      "6,Tom Wu,Salt Lake", // 7: broken by a line break
      "City,tom@example.com,3,2026-01-07", // 8: rest of line 7
      "7;Ana Ruiz;Tampa;ana@example.com;9;2026-01-08", // 9: wrong separator
      "8,Kai Ito,Omaha,kai@example.com,5,2026-01-09,,", // 10: trailing commas
      '9,"Eve Lund",Provo,eve@example.com,6,2026-01-10', // 11: fine
      "",
    ].join("\n"),
  ),
  /** UTF-8 read as Windows-1252 and saved: once, twice, with a lost letter, and untouched. */
  garbled: utf8("id,name,note\n1,ZoÃ«,Itâ€™s fine\n2,JosÃƒÂ©,twice\n3,S\ufffdren,lost\n4,Ada,plain\n5,Łukasz,already right\n"),
  cyrillic1251: Uint8Array.from([...latin1("id,name\n1,"), 0xcf, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2, 0x20, 0xec, 0xe8, 0xf0, 0x0a]),
  shiftJis: Uint8Array.from([...latin1("id,name\n1,"), 0x83, 0x65, 0x83, 0x58, 0x83, 0x67, 0x0a]), // テスト
  repeated: utf8("id,email,phone\n1,ada@example.com,\n2,sam@example.com,555\n1,ada@example.com,\n3,ADA@example.com ,777\n4,,1\n5,,2\n"),
  mixedDates: utf8(
    'id,ordered\n1,2026-01-14\n2,25/01/2026\n3,03/04/2026\n4,"May 4, 2026"\n5,30/02/2026\n6,05.06.99\n7,06/06/2026\n8,2026-02-03T10:15:00Z\n9,soon\n10,\n11,46115\n',
  ),
  products: utf8(
    [
      "Title,URL handle,SKU,Option1 name,Option1 value,Price,Status,Inventory tracker,Continue selling when out of stock,Fulfillment service,Product image URL",
      "Canvas Tote,canvas tote,T-1,Color,Natural,$24.00,active,shopify,,,https://example.com/a.jpg", // 2
      ",canvas tote,T-2,,Black,24.00,,shopify,deny,manual,https://example.com/b_small.jpg", // 3
      ",canvas tote,T-3,,Black,24.00,,,,,", // 4: repeated variant
      'Wool Blanket,wool-blanket,B-1,Title,Default Title,"1,299",,,,,ftp://example.com/c.jpg', // 5
      ",no-title,N-1,Title,Default Title,5.00,,,,,", // 6
      "Mug,mug,M-1,Title,Default Title,14.50,active,shopify,deny,manual,https://example.com/m.jpg", // 7: fine
      "",
    ].join("\n"),
  ),
} satisfies Record<string, Uint8Array>;

export const blobOf = (bytes: Uint8Array | string) => new Blob([bytes as BlobPart]);

/** A realistic large file: quoted commas, line breaks, accents, leading zeros. */
export function largeCsv(rows: number, extra = ""): string {
  const lines = [`id,sku,name,city,notes,price${extra && ",tag"}`];
  for (let i = 1; i <= rows; i++)
    lines.push(
      `${i},${String(i).padStart(8, "0")},"Widget, no. ${i}",Zürich,${i % 10 ? "ok" : '"line one\nline two"'},19.90${extra && `,${extra}`}`,
    );
  return `${lines.join("\n")}\n`;
}

/** An X12 file. The separators are settable, because real files differ. */
export function x12(type: "850" | "810", documents: string[][], { element = "*", segment = "~\n", component = ">", trim = false } = {}): string {
  const pad = (text: string, length: number) => (trim ? text : text.padEnd(length));
  const all = [
    ["ISA", "00", pad("", 10), "00", pad("", 10), "ZZ", pad("SENDER", 15), "ZZ", pad("RECEIVER", 15), "260302", "0915", "U", "00401", "000000101", "0", "T", component].join("*"),
    `GS*${type === "850" ? "PO" : "IN"}*SENDER*RECEIVER*20260302*0915*1*X*004010`,
    ...documents.flatMap((body, i) => [`ST*${type}*000${i + 1}`, ...body, `SE*${body.length + 2}*000${i + 1}`]),
    `GE*${documents.length}*1`,
    "IEA*1*000000101",
  ];
  return all.map((line) => line.replaceAll("*", element) + segment).join("");
}

export const order = [
  "BEG*00*SA*PO-48213**20260302", "CUR*BY*USD", "DTM*037*20260309", "N1*ST*Harbor Goods*92*0044", "N3*1200 Example Way", "N4*Reno*NV*89501*US",
  "PO1*1*24*EA*9.95**UP*036000291452*QX*77", "PID*F****Desk lamp", "XYZ*partner*own", "PO1*2*6*CA*54**UP*036000291469", "CTT*2*30", "AMT*TT*562.8",
];
export const invoice = (total: string) => [
  "BIG*20260316*INV-7731*20260302*PO-48213", "IT1*1*24*EA*9.95**UP*036000291452", "IT1*2*6*CA*54", `TDS*${total}`, "TXI*ST*28.14", "SAC*C*D240***3250", "SAC*A*F800***2000", "CTT*2",
];

/** A one-page PDF with the text "Hello". */
export function tinyPdf(text = "Hello"): Uint8Array {
  const stream = `BT /F1 48 Tf 40 60 Td (${text}) Tj ET`;
  const objects = [
    "<</Type/Catalog/Pages 2 0 R>>", "<</Type/Pages/Kids[3 0 R]/Count 1>>",
    "<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 160]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>",
    `<</Length ${stream.length}>>stream\n${stream}\nendstream`, "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>",
  ];
  let out = "%PDF-1.4\n";
  const offsets = objects.map((body, i) => {
    const at = out.length;
    out += `${i + 1} 0 obj${body}endobj\n`;
    return at;
  });
  const start = out.length;
  out += `xref\n0 6\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${start}\n%%EOF`;
  return utf8(out);
}

export const largeJson = (rows: number, extra = "x") =>
  `[\n${Array.from({ length: rows }, (_, i) => `  {"id": ${i + 1}, "sku": "${String(i + 1).padStart(8, "0")}", "city": "Zürich ${extra}", "items": [{"n": 1}, {"n": 2}]}`).join(",\n")}\n]\n`;
export const largeXml = (rows: number, extra = "x") =>
  `<?xml version="1.0"?>\n<list>\n${Array.from({ length: rows }, (_, i) => `  <row id="${i + 1}"><sku>${String(i + 1).padStart(8, "0")}</sku><city>Zürich ${extra}</city></row>`).join("\n")}\n</list>\n`;
