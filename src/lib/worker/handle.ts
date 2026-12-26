import type { ToolId } from "@/config/tools";
import { UserError } from "../errors";
import { peek } from "../csv/read";
import type { Context } from "../csv/source";
import { bank } from "../tools/bank";
import { base64 } from "../tools/base64";
import { columns } from "../tools/columns";
import { compare } from "../tools/compare";
import { dates } from "../tools/dates";
import { detect } from "../tools/detect";
import { duplicates } from "../tools/duplicates";
import { edi } from "../tools/edi";
import { encoding } from "../tools/encoding";
import { json } from "../tools/json";
import { jsontable } from "../tools/jsontable";
import { lookup } from "../tools/lookup";
import { mask } from "../tools/mask";
import { merge } from "../tools/merge";
import { numbers } from "../tools/numbers";
import { shopify } from "../tools/shopify";
import { split } from "../tools/split";
import { template } from "../tools/template";
import { opensWorkbooks, reads } from "../recipes/steps";
import { inFile, phase } from "../tools/shared";
import type { AnalyzeOptions, FileFacts, Tool } from "../tools/types";
import { xml } from "../tools/xml";
import { zeros } from "../tools/zeros";
import { createSheetReader, type OpenedSheet } from "../xlsx/workbook";
import type { Request } from "./protocol";
import { zipFiles } from "./zip";

const registry = {
  split, zeros, columns, encoding, duplicates, merge, compare, lookup, dates, numbers, template, mask, shopify,
  json, jsontable, xml, base64, bank, edi850: edi("850"), edi855: edi("855"), edi856: edi("856"), edi810: edi("810"), edi997: edi("997"),
} satisfies Record<ToolId, unknown> as unknown as Record<ToolId, Tool<unknown, unknown, unknown, unknown>>;

/** Answers requests. The worker runs one of these, and so do the unit tests. */
export function createHandler() {
  /** The files being worked on. They live here, in memory, until the next ones replace them. */
  const open = new Map<string, { tool: ToolId; files: File[]; state: unknown; sheets: (OpenedSheet | null)[] }>();
  const openSheet = createSheetReader();

  /** Turns workbooks into CSVs, for tools that read those. */
  async function withSheets(tool: ToolId, files: File[], read: AnalyzeOptions, ctx: Context) {
    const sheets: (OpenedSheet | null)[] = [];
    if (reads[tool] !== "csv") return { files, read, sheets, ctx };
    const part = (i: number) => phase(ctx, (i / files.length) * 0.6, ((i + 1) / files.length) * 0.6);
    const several = files.length > 1;
    for (const [i, file] of files.entries()) {
      const work = openSheet(file, several ? read.each?.[i]?.sheet : read.sheet, part(i));
      sheets.push(await (several ? inFile(i, work) : work));
    }
    if (!sheets.some(Boolean)) return { files, read, sheets, ctx };
    if (!opensWorkbooks(tool))
      throw new UserError("This is already an Excel workbook. Zeros and digits that Excel dropped are no longer in it, so start from the original CSV. If they still show here, there’s nothing to fix.");
    const plain = { encoding: undefined, delimiter: "," } as const;
    return {
      files: files.map((file, i) => sheets[i]?.file ?? file),
      read: several ? { ...read, each: files.map((_, i) => (sheets[i] ? plain : (read.each?.[i] ?? {}))) } : { ...read, ...plain },
      sheets,
      ctx: phase(ctx, 0.6, 1),
    };
  }

  return async (request: Request, ctx: Context): Promise<unknown> => {
    if (request.op === "zip") return zipFiles(request.files, request.summary, ctx);
    if (request.op === "peek") {
      const sheet = await openSheet(request.blob, request.read.sheet, ctx);
      return sheet ? peek(sheet.file, { delimiter: "," }, ctx, request.rows) : peek(request.blob, request.read, ctx, request.rows);
    }
    if (request.op === "detect") return detect(request.files, request.alike, ctx, openSheet);
    // A batch has its own place, so it doesn't disturb the file on screen.
    const slot = request.slot ?? "screen";
    if (request.op === "forget") return void open.delete(slot);
    if (request.op === "analyze") {
      open.delete(slot);
      const { files, read, sheets, ctx: rest } = await withSheets(request.tool, request.files, request.read, ctx);
      const { state, report } = await registry[request.tool].analyze(files[0], read, rest, files);
      const { facts, each = [facts] } = report as { facts: FileFacts; each?: FileFacts[] };
      sheets.forEach((opened, i) => opened && (each[i].sheet = { sheets: opened.sheets, sheet: opened.sheet }));
      open.set(slot, { tool: request.tool, files, state, sheets });
      return report;
    }
    const current = open.get(slot);
    if (current?.tool !== request.tool) throw new UserError("The file is no longer loaded. Choose it again to continue.");
    const tool = registry[request.tool];
    if (request.op === "preview") return tool.preview(current.state, request.options);
    const result = await tool.run(current.files[0], current.state, request, ctx, current.files);
    const { files, sheets } = current;
    result.summary.notes.unshift(...sheets.flatMap((opened, i) => (opened ? [`Read from the sheet “${opened.sheet}” of ${files.length > 1 ? files[i].name : "the Excel workbook"}.`] : [])));
    return result;
  };
}
