export type ToolId = "split" | "zeros" | "columns";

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
  columns: {
    id: "columns",
    slug: "csv-rows-wrong-number-of-columns",
    problem: "CSV rows have the wrong number of columns",
    short: "Fix rows with the wrong columns",
    summary: "Find the exact lines with bad quotes, stray commas, or broken line breaks, then repair them.",
    metaTitle: "CSV rows with the wrong number of columns: find and fix them",
    metaDescription:
      "See the exact CSV lines with too many or too few columns, find out why, and export a repaired file. Runs in your browser with no upload.",
    related: ["split", "zeros"],
  },
};

export const toolList = Object.values(tools);
export const toolPath = (id: ToolId) => `/${tools[id].slug}`;
