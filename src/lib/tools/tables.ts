import writeWorkbook from "write-excel-file/universal-single-thread";
import type { Cell, Row } from "write-excel-file/universal-single-thread";
import { limits } from "@/config/site";
import type { Context } from "../csv/source";
import { csvRow, escapeFormula, isFormulaLike, TextBlob } from "../csv/write";
import { pauser } from "../document";
import { UserError } from "../errors";
import { plural } from "../format";
import type { OutputFile } from "./types";
import { CONTROL, safeAsNumber } from "./zeros";

export type TableFormat = "xlsx" | "csv";

/** Text, a number written exactly as the file had it, or a day as year-month-day. */
export type TableCell = string | boolean | null | undefined | { number: string } | { date: string };

export interface Table {
  name: string;
  header: string[];
  rows: TableCell[][];
}

/** Settings shared by every tool that makes tables. */
export interface TableOptions {
  format: TableFormat;
  /** Leaves cells that look like formulas alone in a CSV. */
  exact: boolean;
}

export const cellText = (cell: TableCell) =>
  cell === null || cell === undefined ? "" : typeof cell === "object" ? ("date" in cell ? cell.date : cell.number) : typeof cell === "string" ? cell : cell ? "TRUE" : "FALSE";

/** Excel's rules for sheet names: 31 characters, none of these symbols, and no repeats. */
export function sheetNames(names: string[]): string[] {
  const used = new Set<string>(["history"]);
  return names.map((name) => {
    const base = name.replace(/[[\]:*?/\\\u0000-\u001f]/g, " ").replace(/^'+|'+$/g, "").trim() || "Data";
    for (let n = 1; ; n++) {
      const end = n === 1 ? "" : ` ${n}`;
      const candidate = base.slice(0, 31 - end.length).trimEnd() + end;
      if (used.has(candidate.toLowerCase())) continue;
      used.add(candidate.toLowerCase());
      return candidate;
    }
  });
}

/** Why these tables can't be a workbook, if they can't. */
export function workbookBlocked(tables: { rows: number; columns: number }[]): string | null {
  const instead = "Choose CSV instead, which has no such limit.";
  if (tables.some((t) => t.rows > limits.excelDataRows)) return `Excel holds ${plural(limits.excelDataRows, "row")} below the header, and this needs more. ${instead}`;
  if (tables.some((t) => t.columns > limits.excelColumns)) return `Excel holds ${plural(limits.excelColumns, "column")}, and this needs more. ${instead}`;
  if (tables.reduce((sum, t) => sum + t.rows * t.columns, 0) > limits.xlsxCells)
    return `Workbooks here stop at ${plural(limits.xlsxCells, "cell")} to avoid crashing the page, and this needs more. ${instead}`;
  return null;
}

/** Writes one workbook with a sheet for each table, or one CSV for each table. */
export async function writeTables(tables: Table[], { format, exact }: TableOptions, base: string, ctx: Context): Promise<{ files: OutputFile[]; notes: string[] }> {
  const pause = pauser(ctx);
  const notes: string[] = [];
  const total = tables.reduce((sum, t) => sum + t.rows.length, 0);
  const names = sheetNames(tables.map((t) => t.name));
  let done = 0;

  if (format === "csv") {
    let formulas = 0;
    const files: OutputFile[] = [];
    for (const [index, table] of tables.entries()) {
      const out = new TextBlob(true);
      const write = (cells: string[]) => {
        const risky = !exact && cells.some(isFormulaLike);
        if (risky) formulas++;
        out.write(`${csvRow(risky ? cells.map(escapeFormula) : cells, ",")}\r\n`);
      };
      write(table.header);
      for (const row of table.rows) {
        write(table.header.map((_, i) => cellText(row[i])));
        if ((++done & 0x3ff) === 0) {
          ctx.progress(done, total);
          await pause();
        }
      }
      files.push({ name: tables.length > 1 ? `${base}-${names[index].toLowerCase().replaceAll(/\s+/g, "-")}.csv` : `${base}.csv`, blob: out.finish(), rows: table.rows.length });
    }
    if (formulas) notes.push(`${plural(formulas, "row")} had an apostrophe added so a spreadsheet won't run a cell as a formula.`);
    if (exact) notes.push("Exact copy: cells that look like formulas were left as they are.");
    notes.push("Saved as UTF-8. If you open a CSV by double-clicking it, Excel may still change long numbers and leading zeros.");
    return { files, notes };
  }

  let long = 0;
  let controls = 0;
  const toCell = (cell: TableCell): Cell => {
    if (cell === null || cell === undefined || cell === "") return null;
    if (typeof cell === "boolean") return { value: cell, type: Boolean };
    if (typeof cell === "object" && "date" in cell) {
      // Excel's calendar starts in 1900.
      return cell.date < "1900-03-01" ? { value: cell.date, type: String } : { value: new Date(`${cell.date}T00:00:00Z`), type: Date, format: "yyyy-mm-dd" };
    }
    if (typeof cell === "object") {
      if (!safeAsNumber(cell.number)) {
        long++;
        return { value: cell.number, type: String };
      }
      const decimals = cell.number.split(".")[1]?.length ?? 0;
      return { value: Number(cell.number), type: Number, format: decimals ? `0.${"0".repeat(decimals)}` : "0" };
    }
    if (cell.length > limits.excelCellChars)
      throw new UserError(`One value is longer than the ${plural(limits.excelCellChars, "character")} an Excel cell can hold. Choose CSV instead, so nothing is cut off.`);
    if (CONTROL.test(cell)) controls++;
    return { value: cell, type: String };
  };
  const sheets = [];
  for (const [index, table] of tables.entries()) {
    const widths = table.header.map((h) => h.length);
    const data: Row[] = [table.header.map((value) => ({ value, type: String, fontWeight: "bold" as const }))];
    for (const row of table.rows) {
      data.push(table.header.map((_, i) => toCell(row[i])));
      if (data.length < 1000) row.forEach((cell, i) => (widths[i] = Math.max(widths[i] ?? 0, cellText(cell).length)));
      if ((++done & 0x3ff) === 0) {
        ctx.progress(done, total * 2);
        await pause();
      }
    }
    sheets.push({ sheet: names[index], data, stickyRowsCount: 1, columns: widths.map((w) => ({ width: Math.min(52, Math.max(8, w + 2)) })) });
  }
  const blob = await writeWorkbook(sheets).toBlob();
  await pause();
  if (long) notes.push(`${plural(long, "number")} ${long === 1 ? "was" : "were"} stored as text, because Excel would have changed how ${long === 1 ? "it is" : "they are"} written.`);
  if (controls) notes.push(`Invisible control characters were removed from ${plural(controls, "cell")}, because Excel files can't store them.`);
  return { files: [{ name: `${base}.xlsx`, blob, rows: total }], notes };
}

/** Text columns where every value is a plain number become numbers. IDs with leading zeros never qualify. */
export function numberColumns(rows: TableCell[][], columns: number) {
  for (let c = 0; c < columns; c++) {
    let filled = false;
    if (rows.every(({ [c]: v }) => !v || ((filled = true), typeof v === "string" && safeAsNumber(v))) && filled)
      for (const row of rows) if (typeof row[c] === "string" && row[c]) row[c] = { number: row[c] as string };
  }
}
