export type ToolId = "split" | "zeros" | "encoding" | "duplicates" | "columns" | "merge" | "compare" | "dates" | "shopify"
  | "json" | "jsontable" | "xml" | "base64" | "edi850" | "edi810";

export interface ToolInfo {
  id: ToolId;
  slug: string;
  /** The visitor's problem, in their words. Used as the page heading. */
  problem: string;
  /** Short name used in links and breadcrumbs. */
  short: string;
  /** One line for the home page and under the heading. */
  summary: string;
  metaTitle: string;
  metaDescription: string;
  related: ToolId[];
  /** Never needs a pass, whatever the size. */
  free?: true;
}

export const tools: Record<ToolId, ToolInfo> = {
  split: {
    id: "split",
    slug: "csv-too-large-to-open",
    problem: "CSV too large to open or import",
    short: "Split a large CSV",
    summary: "Split it into smaller files by row count or file size. Every file keeps the header row.",
    metaTitle: "CSV too large to open? Split it in your browser",
    metaDescription:
      "Split a large CSV by rows or file size, with the header repeated in every file. Works in your browser, so the file is never uploaded.",
    related: ["columns", "zeros"],
  },
  zeros: {
    id: "zeros",
    slug: "excel-removed-leading-zeros",
    problem: "Excel removed leading zeros or changed long numbers",
    short: "Keep leading zeros in Excel",
    summary: "Turn the original CSV into an Excel workbook where ZIP codes, SKUs, and long IDs stay exactly as written.",
    metaTitle: "Excel removed leading zeros from a CSV: how to keep them",
    metaDescription:
      "Convert your original CSV to an XLSX with ZIP codes, SKUs, and long numbers stored as text, so Excel can't change them. Nothing is uploaded.",
    related: ["columns", "split"],
  },
  encoding: {
    id: "encoding",
    slug: "strange-characters-in-csv",
    problem: "Strange characters such as Ã© or � in a CSV",
    short: "Fix strange characters",
    summary: "Find out how the file is really encoded, repair garbled letters, and save it as UTF-8.",
    metaTitle: "Strange characters in a CSV (Ã©, â€™, �): how to fix them",
    metaDescription:
      "Repair garbled letters such as Ã© and â€™ in a CSV and save it as UTF-8. See every change first. Works in your browser with no upload.",
    related: ["zeros", "columns", "merge"],
  },
  duplicates: {
    id: "duplicates",
    slug: "remove-duplicate-rows-from-csv",
    problem: "Duplicate rows in a CSV",
    short: "Remove duplicate rows",
    summary: "Choose which columns count, see each group of duplicates, and decide which row to keep.",
    metaTitle: "Remove duplicate rows from a CSV, by the columns you choose",
    metaDescription:
      "Find duplicate CSV rows by any columns, ignore spaces and capital letters, and choose which row to keep. Runs in your browser with no upload.",
    related: ["compare", "merge", "columns"],
  },
  columns: {
    id: "columns",
    slug: "csv-rows-wrong-number-of-columns",
    problem: "CSV rows have the wrong number of columns",
    short: "Fix rows with the wrong columns",
    summary: "Find the exact lines with bad quotes, stray commas, or broken line breaks, then repair them.",
    metaTitle: "CSV rows with the wrong number of columns: find and fix them",
    metaDescription:
      "See the exact CSV lines with too many or too few columns, find out why, and export a repaired file. Runs in your browser with no upload.",
    related: ["split", "zeros", "shopify"],
  },
  merge: {
    id: "merge",
    slug: "merge-csv-files-with-different-columns",
    problem: "Combine CSV files that have different columns",
    short: "Merge CSV files",
    summary: "Line up columns by name, check the match, and get one file with nothing dropped on the way.",
    metaTitle: "Merge CSV files with different columns, without uploading them",
    metaDescription:
      "Combine CSVs whose columns differ in order, name, or number. Check how the columns line up before you download. Nothing is uploaded.",
    related: ["duplicates", "compare", "dates"],
  },
  compare: {
    id: "compare",
    slug: "compare-two-csv-files",
    problem: "Find what changed between two CSV files",
    short: "Compare two CSVs",
    summary: "Match rows by an ID, then see which were added, removed, or changed, value by value.",
    metaTitle: "Compare two CSV files and see what changed",
    metaDescription:
      "Match two CSVs by a key column, in any row order, and list added rows, removed rows, and every changed value. Runs in your browser.",
    related: ["duplicates", "merge", "shopify"],
  },
  dates: {
    id: "dates",
    slug: "csv-mixed-date-formats",
    problem: "A CSV with mixed date formats",
    short: "Fix mixed dates",
    summary: "Turn every date into one format. Unclear ones, such as 03/04/2026, wait for your decision.",
    metaTitle: "Mixed date formats in a CSV: make them all the same",
    metaDescription:
      "Convert mixed CSV dates to one format. Dates that could be read two ways, such as 03/04/2026, are flagged for you to decide. No upload.",
    related: ["zeros", "columns", "encoding"],
  },
  shopify: {
    id: "shopify",
    slug: "shopify-product-csv-errors",
    problem: "Shopify won’t import your product CSV",
    short: "Check a Shopify product CSV",
    summary: "Find problems with columns, handles, variants, prices, and image links, then export a corrected file.",
    metaTitle: "Shopify product CSV import errors: find and fix them",
    metaDescription:
      "Check a Shopify product CSV for missing columns, bad handles, repeated variants, prices, and image links before you import. No upload.",
    related: ["columns", "compare", "encoding"],
  },
  json: {
    id: "json",
    slug: "fix-invalid-json",
    problem: "Invalid JSON: find the line and fix it",
    short: "Fix invalid JSON",
    summary: "See the exact line, repair commas, quotes, comments, and keys, and check every change before you save.",
    metaTitle: "Fix invalid JSON: find the exact line and repair it",
    metaDescription:
      "Find the exact line that breaks your JSON. Repair trailing commas, single quotes, comments, and unquoted keys, and see every change. Free, no upload.",
    related: ["jsontable", "base64", "columns"],
    free: true,
  },
  jsontable: {
    id: "jsontable",
    slug: "nested-json-to-excel",
    problem: "Turn nested JSON into an Excel table",
    short: "Nested JSON to Excel",
    summary: "Flatten nested values into columns, and choose what happens to lists inside each record.",
    metaTitle: "Nested JSON to Excel: choose how lists become rows",
    metaDescription:
      "Convert nested JSON to XLSX or CSV. Give each list item its own row, its own sheet, or one cell. Long IDs stay exact. Nothing is uploaded.",
    related: ["json", "xml", "base64"],
  },
  xml: {
    id: "xml",
    slug: "xml-to-excel",
    problem: "Turn an XML file into an Excel table",
    short: "XML to Excel",
    summary: "Find the part that repeats, pick the fields you need, and get one row for each record.",
    metaTitle: "XML to Excel: pick the repeating record and the fields",
    metaDescription:
      "Convert an XML feed or export to XLSX or CSV. The repeating record is found for you, and you pick the columns. Runs in your browser, no upload.",
    related: ["jsontable", "compare", "zeros"],
  },
  base64: {
    id: "base64",
    slug: "base64-to-file",
    problem: "Turn Base64 text back into a file",
    short: "Base64 to file",
    summary: "Find out what the text really holds, look at it safely, and save it with the right file type.",
    metaTitle: "Base64 to file: find the type, preview it, and save it",
    metaDescription:
      "Decode Base64 or a data: address to a PDF, image, or any other file. The type is detected and previewed on your device. Free, no upload.",
    related: ["json", "xml", "encoding"],
    free: true,
  },
  edi850: {
    id: "edi850",
    slug: "read-edi-850-purchase-order",
    problem: "Read an EDI 850 purchase order",
    short: "Read an EDI 850",
    summary: "See the order, addresses, and line items in plain English, then save them as an Excel workbook.",
    metaTitle: "Read an EDI 850 purchase order in plain English",
    metaDescription:
      "Open an X12 850 file and see the order number, dates, addresses, and line items in plain English. Export to Excel. Nothing is uploaded.",
    related: ["edi810", "compare", "xml"],
  },
  edi810: {
    id: "edi810",
    slug: "read-edi-810-invoice",
    problem: "Read an EDI 810 invoice and check its total",
    short: "Read an EDI 810",
    summary: "See the invoice in plain English, and find out if the lines, charges, and taxes add up to the total.",
    metaTitle: "Read an EDI 810 invoice and check that it adds up",
    metaDescription:
      "Open an X12 810 file, see its lines, charges, and taxes in plain English, and check them against the invoice total. Export to Excel. No upload.",
    related: ["edi850", "compare", "xml"],
  },
};

/** The sections of the home page. */
export const toolGroups: { name: string; tools: ToolId[] }[] = [
  { name: "CSV and spreadsheets", tools: ["split", "zeros", "encoding", "duplicates", "columns", "merge", "compare", "dates", "shopify"] },
  { name: "JSON, XML, and Base64", tools: ["json", "jsontable", "xml", "base64"] },
  { name: "EDI orders and invoices", tools: ["edi850", "edi810"] },
];

export const toolList = Object.values(tools);
export const toolPath = (id: ToolId) => `/${tools[id].slug}`;
