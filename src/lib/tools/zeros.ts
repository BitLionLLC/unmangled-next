import writeWorkbook from "write-excel-file/universal-single-thread";
import type { Cell, Row } from "write-excel-file/universal-single-thread";
import { limits } from "@/config/site";
import { CancelledError, UserError } from "../errors";
import { baseName, plural } from "../format";
import { LineEndings, planRead, readRecords } from "../csv/read";
import { detach, isFormulaLike } from "../csv/write";
import { conversionNotes, freeLimitNote } from "./shared";
import type { FileFacts, Tool } from "./types";

export type Risk = "zeros" | "long" | "exponent" | "date" | "lost";

export interface ColumnReport {
  name: string;
  filled: number;
  risks: Record<Risk, number>;
  example: string | null;
}

export interface ZerosReport {
  facts: FileFacts;
  columns: ColumnReport[];
  riskyRows: number;
  /** Rows holding values like 1.23457E+14, whose digits were gone before we saw them. */
  lostRows: number;
  unevenRows: number;
  formulaRows: number;
  /** Cells with invisible control characters, which the XLSX format can't hold. */
  controlCells: number;
  /** Why a workbook can't be made, if it can't. */
  blocked: string | null;
}

export interface ZerosOptions {
  textColumns: number[];
}

export interface ZerosPreviewCell {
  value: string;
  /** What Excel would show after opening the CSV directly, when that differs. */
  excel: string | null;
  storedAs: "text" | "number" | "empty";
}

export interface ZerosPreview {
  rows: { row: number; cells: ZerosPreviewCell[] }[];
}

interface ZerosState {
  facts: FileFacts;
  samples: { row: number; cells: string[] }[];
  widths: number[];
}

export const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/;
const MONTH = "(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)";
const MONTH_FIRST = new RegExp(`^(${MONTH})[a-z]*[- ]?(\\d{1,2})$`, "i");
const MONTH_LAST = new RegExp(`^(\\d{1,2})[- ]?(${MONTH})[a-z]*$`, "i");

/** How Excel would change a value on opening a CSV with default settings. */
export function excelRisk(value: string): Risk | null {
  const v = value.trim();
  if (!v || v.length > 60) return null;
  const first = v.charCodeAt(0);
  const digitOrSign = (first >= 48 && first <= 57) || first === 45 || first === 43;
  if (!digitOrSign) return MONTH_FIRST.test(v) && Number(v.match(/\d+$/)![0]) <= 31 && Number(v.match(/\d+$/)![0]) > 0 ? "date" : null;
  if (/^[+-]?0\d+(\.\d+)?$/.test(v)) return "zeros";
  if (/^[+-]?\d+(\.\d+)?$/.test(v)) return significantDigits(v) > 15 ? "long" : null;
  if (/^[+-]?\d(\.\d+)?E\+\d{2,3}$/.test(v)) return "lost";
  if (/^[+-]?\d+(\.\d+)?e[+-]?\d{1,3}$/i.test(v)) return "exponent";
  if (MONTH_LAST.test(v)) return Number.parseInt(v) <= 31 && Number.parseInt(v) > 0 ? "date" : null;
  const pair = /^(\d{1,2})[-/](\d{1,2})$/.exec(v);
  if (pair) {
    const [a, b] = [Number(pair[1]), Number(pair[2])];
    if (a >= 1 && b >= 1 && Math.min(a, b) <= 12 && Math.max(a, b) <= 31) return "date";
  }
  return null;
}

/** Digits a number needs, ignoring leading and trailing zeros that carry no information. */
function significantDigits(value: string) {
  const [whole, fraction = ""] = value.replace(/^[+-]/, "").split(".");
  const digits = (whole + fraction).replace(/^0+/, "");
  return (fraction ? digits : digits.replace(/0+$/, "")).length;
}

export function excelShows(value: string, risk: Risk): string {
  const v = value.trim();
  switch (risk) {
    case "zeros":
      return String(Number(v));
    case "long": {
      // Excel keeps 15 significant digits and fills the rest with zeros.
      const [whole, fraction] = v.replace(/^\+/, "").split(".");
      let kept = 0;
      const cut = (digits: string) => digits.replace(/\d/g, (d) => (kept > 0 || d !== "0" ? (++kept > 15 ? "0" : d) : d));
      const wholeCut = cut(whole);
      const fractionCut = fraction ? cut(fraction).replace(/0+$/, "") : "";
      return fractionCut ? `${wholeCut}.${fractionCut}` : wholeCut;
    }
    case "exponent": {
      const n = Number(v);
      if (!Number.isFinite(n)) return v;
      return n.toExponential(2).toUpperCase().replace(/([+-])(\d)$/, "$10$2");
    }
    case "date":
      return "a date";
    case "lost":
      return v;
  }
}

/** True when a number cell would show exactly these characters. */
export const safeAsNumber = (v: string) =>
  /^-?(0|[1-9]\d*)(\.\d{1,10})?$/.test(v) && !/^-0(\.0+)?$/.test(v) && v.replace(/[-.]/g, "").replace(/^0+/, "").length <= 15;

function toCell(value: string, asText: boolean): Cell {
  if (value === "") return null;
  if (asText || !safeAsNumber(value)) return { value, type: String };
  const decimals = value.split(".")[1]?.length ?? 0;
  return { value: Number(value), type: Number, format: decimals ? `0.${"0".repeat(decimals)}` : "0" };
}

const emptyRisks = (): Record<Risk, number> => ({ zeros: 0, long: 0, exponent: 0, date: 0, lost: 0 });

export const zeros: Tool<ZerosState, ZerosReport, ZerosOptions, ZerosPreview> = {
  async analyze(blob, read, ctx) {
    const plan = await planRead(blob, read, ctx);
    const endings = new LineEndings();
    const risky: ZerosState["samples"] = [];
    const ordinary: ZerosState["samples"] = [];
    const columns: ColumnReport[] = [];
    const widths: number[] = [];
    let header: string[] | null = null;
    let rows = 0;
    let blankLines = 0;
    let riskyRows = 0;
    let lostRows = 0;
    let unevenRows = 0;
    let formulaRows = 0;
    let controlCells = 0;
    let longCellLine = 0;
    let cellCount = 0;

    const addColumn = (name: string) => {
      columns.push({ name, filled: 0, risks: emptyRisks(), example: null });
      widths.push(Math.min(name.length, 50));
    };

    for await (const batch of readRecords(blob, plan, ctx)) {
      for (const record of batch) {
        endings.add(record.eol);
        if (record.blank && header?.length !== 1) {
          blankLines++;
          continue;
        }
        if (!header) {
          header = record.cells.map(detach);
          header.forEach(addColumn);
          continue;
        }
        rows++;
        cellCount += record.cells.length;
        if (record.cells.length !== header.length) unevenRows++;
        let isRisky = false;
        let isLost = false;
        let hasFormula = false;
        record.cells.forEach((value, i) => {
          if (i >= columns.length) {
            if (i >= limits.excelColumns) return;
            addColumn(`Column ${i + 1}`);
          }
          if (value === "") return;
          const column = columns[i];
          column.filled++;
          if (value.length > widths[i]) widths[i] = Math.min(value.length, 50);
          if (value.length > limits.excelCellChars) longCellLine ||= record.line;
          if (isFormulaLike(value)) hasFormula = true;
          if (CONTROL.test(value)) controlCells++;
          const risk = excelRisk(value);
          if (!risk) return;
          column.risks[risk]++;
          if (risk === "lost") isLost = true;
          else isRisky = true;
          column.example ??= detach(value);
        });
        if (isRisky) riskyRows++;
        if (isLost) lostRows++;
        if (hasFormula) formulaRows++;
        const bucket = isRisky || isLost ? risky : ordinary;
        if (bucket.length < 50) bucket.push({ row: rows, cells: record.cells.map((c) => detach(c.slice(0, 200))) });
      }
    }
    if (!header) throw new UserError("This file only contains blank lines. There is nothing to convert.");
    if (!rows) throw new UserError("This file has a header but no rows below it, so there is nothing to convert.");

    const facts: FileFacts = {
      ...plan,
      bytes: blob.size,
      rows,
      columns: header,
      blankLines,
      mixedLineEndings: endings.mixed,
    };
    let blocked: string | null = null;
    if (rows > limits.excelDataRows)
      blocked = `Excel holds ${plural(limits.excelDataRows, "row")} below the header, and this file has ${plural(rows, "row")}. Split it first, then convert each part.`;
    else if (columns.length > limits.excelColumns)
      blocked = `Excel holds ${plural(limits.excelColumns, "column")}, and this file has more than that.`;
    else if (cellCount > limits.xlsxCells)
      blocked = `This file has ${plural(cellCount, "cell")}. Workbooks here stop at ${plural(limits.xlsxCells, "cell")} to avoid crashing the page. Split it first, then convert each part.`;
    else if (longCellLine)
      blocked = `A cell on line ${longCellLine} is longer than the ${plural(limits.excelCellChars, "character")} Excel allows. Excel would cut it off, so shorten it first.`;

    const samples = [...risky, ...ordinary.slice(0, Math.max(5, 20 - risky.length))].sort((a, b) => a.row - b.row);
    return {
      state: { facts, samples, widths },
      report: { facts, columns, riskyRows, lostRows, unevenRows, formulaRows, controlCells, blocked },
    };
  },

  preview(state, { textColumns }) {
    const text = new Set(textColumns);
    return {
      rows: state.samples.map(({ row, cells }) => ({
        row,
        cells: cells.map((value, i) => {
          const risk = excelRisk(value);
          return {
            value,
            excel: risk && risk !== "lost" ? excelShows(value, risk) : null,
            storedAs: value === "" ? "empty" : text.has(i) || !safeAsNumber(value) ? "text" : "number",
          };
        }),
      })),
    };
  },

  async run(blob, state, { options, fileName, maxRows }, ctx) {
    const { facts } = state;
    const text = new Set(options.textColumns);
    const target = Math.min(facts.rows, maxRows);
    const sheet: Row[] = [];
    let keptAsText = 0;
    let cleaned = 0;
    let cleanedCells = 0;

    reading: for await (const batch of readRecords(blob, facts, ctx)) {
      for (const record of batch) {
        if (record.blank && (sheet.length === 0 || facts.columns.length !== 1)) continue;
        if (sheet.length === 0) {
          sheet.push(record.cells.map((value) => ({ value, type: String, fontWeight: "bold" as const })));
          continue;
        }
        if (sheet.length > target) break reading;
        const control = record.cells.filter((c) => CONTROL.test(c)).length;
        if (control) cleaned++;
        cleanedCells += control;
        record.cells.forEach((value, i) => {
          if (!text.has(i) && excelRisk(value) && !safeAsNumber(value)) keptAsText++;
        });
        sheet.push(record.cells.map((value, i) => toCell(value, text.has(i))));
      }
    }
    if (ctx.isCancelled()) throw new CancelledError();
    const written = sheet.length - 1;
    const workbook = await writeWorkbook(sheet, {
      sheet: "Data",
      stickyRowsCount: 1,
      columns: state.widths.map((width) => ({ width: Math.max(8, width + 2) })),
    }).toBlob();
    if (ctx.isCancelled()) throw new CancelledError();

    const notes = conversionNotes(facts);
    if (cleanedCells)
      notes.push(`Invisible control characters were removed from ${plural(cleanedCells, "cell")}, because Excel files can't store them.`);
    else notes.push("Every value is written exactly as it appears in the CSV. Only the cell type is set.");
    if (keptAsText)
      notes.push(`${plural(keptAsText, "cell")} in columns you didn't choose stayed as text, because storing them as numbers would change them.`);
    if (written < facts.rows) notes.push(freeLimitNote(facts.rows - written));
    return {
      files: [{ name: `${baseName(fileName)}.xlsx`, blob: workbook, rows: written }],
      summary: { read: facts.rows, changed: cleaned, removed: 0, skipped: facts.rows - written, written, notes },
    };
  },
};
