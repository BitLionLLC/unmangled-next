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
