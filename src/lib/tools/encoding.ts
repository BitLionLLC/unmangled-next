import { baseName, plural } from "../format";
import { repairGarbled } from "../csv/garbled";
import { accentedLines } from "../csv/legacy";
import type { Encoding } from "../csv/source";
import { detach, TextBlob } from "../csv/write";
import { conversionNotes, eachRow, formulaNotes, freeLimitNote, phase, rowWriter, scan } from "./shared";
import { isFormulaLike } from "../csv/write";
import type { FileFacts, Tool } from "./types";

export interface EncodingOptions {
  repair: boolean;
  /** Start the file with a byte order mark, which is how Excel recognizes UTF-8. */
  bom: boolean;
  exact: boolean;
}

export interface EncodingReport {
  facts: FileFacts;
  /** Rows with text such as "Ã©" that can be put right. */
  garbledRows: number;
  /** Rows with "�", where the original letter is gone. */
  lostRows: number;
  firstLostLine: number;
  /** Rows with any character outside plain English text. */
  accentRows: number;
  formulaRows: number;
  /** The same lines read in different ways, when the file doesn't say which is right. */
  readings: { encoding: Encoding; text: string }[];
}

export interface TextSample {
  line: number;
  column: number;
  before: string;
  after: string;
  lost: boolean;
}

export interface EncodingPreview {
  samples: TextSample[];
}

interface EncodingState {
  facts: FileFacts;
  eol: string;
  samples: { line: number; column: number; text: string }[];
}

const SAMPLES = 60;
const LOST = "\ufffd";
const legacy: Encoding[] = ["windows-1252", "windows-1250", "windows-1251", "windows-1253", "windows-1254", "macintosh", "shift_jis", "gb18030", "big5", "euc-kr"];

/** What a program expecting UTF-8 shows for these characters. */
const misread = (text: string) => text.replace(/[^\x00-\x7f]/g, LOST);

async function otherReadings(blob: Blob, chosen: Encoding, ctx: Parameters<typeof accentedLines>[1]) {
  const bytes = await accentedLines(blob, ctx, 400);
  const seen = new Set<string>();
  return [chosen, ...legacy.filter((e) => e !== chosen)].flatMap((encoding) => {
    const text = repairGarbled(new TextDecoder(encoding).decode(bytes)).trim().split(/\r?\n/).slice(0, 2).join("\n").slice(0, 160);
    if (seen.has(text) || (encoding !== chosen && /[\ufffd\u0080-\u009f]/.test(text))) return [];
    seen.add(text);
    return [{ encoding, text }];
    // A fixed order, so the choices don't jump around when one is picked.
  }).sort((a, b) => legacy.indexOf(a.encoding) - legacy.indexOf(b.encoding));
}

export const encoding: Tool<EncodingState, EncodingReport, EncodingOptions, EncodingPreview> = {
  async analyze(blob, read, ctx) {
    let garbledRows = 0;
    let lostRows = 0;
    let firstLostLine = 0;
    let accentRows = 0;
    let formulaRows = 0;
    const damaged: EncodingState["samples"] = [];
    const accented: EncodingState["samples"] = [];
    const { facts, eol } = await scan(blob, read, phase(ctx, 0, 0.95), ({ raw, cells, line }) => {
      if (cells.some(isFormulaLike)) formulaRows++;
      if (!/[^\x00-\x7f]/.test(raw)) return;
      accentRows++;
      const fixed = repairGarbled(raw);
      const lost = fixed.includes(LOST);
      if (fixed !== raw) garbledRows++;
      if (lost) {
        lostRows++;
        firstLostLine ||= line;
      }
      const isDamaged = lost || fixed !== raw;
      const list = isDamaged ? damaged : accented;
      if (list.length >= SAMPLES) return;
      cells.forEach((text, column) => {
        const show = isDamaged ? text.includes(LOST) || repairGarbled(text) !== text : /[^\x00-\x7f]/.test(text);
        if (show && list.length < SAMPLES) list.push({ line, column, text: detach(text) });
      });
    });
    const converted = facts.encoding !== "utf-8";
    const single = converted && !facts.encoding.startsWith("utf-16");
    return {
      state: { facts, eol, samples: converted ? [...damaged, ...accented].slice(0, SAMPLES) : damaged },
      report: {
        facts, garbledRows, lostRows, firstLostLine, accentRows, formulaRows,
        readings: single ? await otherReadings(blob, facts.encoding, phase(ctx, 0.95, 1)) : [],
      },
    };
  },

  preview({ facts, samples }, { repair }) {
    return {
      samples: samples.map(({ line, column, text }) => {
        const after = repair ? repairGarbled(text) : text;
        const before = after === text && facts.encoding !== "utf-8" ? misread(text) : text;
        return { line, column, before, after, lost: after.includes(LOST) };
      }),
    };
  },

  async run(blob, state, { options, fileName, maxRows }, ctx) {
    const { facts, eol } = state;
    const fix = options.repair ? repairGarbled : (text: string) => text;
    const writer = rowWriter(facts.delimiter, options.exact);
    const out = new TextBlob(options.bom);
    let repaired = 0;
    let converted = 0;
    let lost = 0;
    out.write(writer.row(facts.columns.map(fix)) + eol);
    writer.formulas = 0;
    let changed = 0;
    await eachRow(blob, facts, ctx, ({ raw, cells }) => {
      if (out.rows >= maxRows) return false;
      const text = fix(raw);
      const formulas = writer.formulas;
      const line = writer.row(text === raw ? cells : cells.map(fix), text);
      if (text !== raw) repaired++;
      const accents = facts.encoding !== "utf-8" && /[^\x00-\x7f]/.test(raw);
      if (accents) converted++;
      if (text.includes(LOST)) lost++;
      if (text !== raw || accents || writer.formulas > formulas) changed++;
      out.write(line + eol);
      out.rows++;
    });
    const notes = conversionNotes(facts);
    if (converted) notes.push(`${plural(converted, "row")} had accented or non-English characters that were converted.`);
    if (repaired) notes.push(`Garbled text was repaired in ${plural(repaired, "row")}.`);
    if (lost) notes.push(`${plural(lost, "row")} still ${lost === 1 ? "has" : "have"} a “${LOST}”, because the original character is no longer in the file.`);
    if (facts.mixedLineEndings) notes.push("Mixed line endings were made the same throughout.");
    if (options.bom) notes.push("A UTF-8 marker was added at the start, so Excel reads the text correctly.");
    notes.push(...formulaNotes(writer.formulas, options.exact && writer.formulas > 0));
    if (out.rows < facts.rows) notes.push(freeLimitNote(facts.rows - out.rows));
    return {
      files: [{ name: `${baseName(fileName)}-utf8.csv`, blob: out.finish(), rows: out.rows }],
      summary: { read: facts.rows, changed, removed: 0, skipped: facts.rows - out.rows, written: out.rows, notes },
    };
  },
};
