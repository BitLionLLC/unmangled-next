import type { ToolId } from "@/config/tools";
import { UserError } from "../errors";
import { peek } from "../csv/read";
import type { Context } from "../csv/source";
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
import { merge } from "../tools/merge";
import { shopify } from "../tools/shopify";
import { split } from "../tools/split";
import type { Tool } from "../tools/types";
import { xml } from "../tools/xml";
import { zeros } from "../tools/zeros";
import type { Request } from "./protocol";
import { zipFiles } from "./zip";

const registry = {
  split, zeros, columns, encoding, duplicates, merge, compare, dates, shopify,
  json, jsontable, xml, base64, edi850: edi("850"), edi810: edi("810"),
} satisfies Record<ToolId, unknown> as unknown as Record<ToolId, Tool<unknown, unknown, unknown, unknown>>;

/** Answers requests. The worker runs one of these, and so do the unit tests. */
export function createHandler() {
  /** The files being worked on. They live here, in memory, until the next ones replace them. */
  const open = new Map<string, { tool: ToolId; files: File[]; state: unknown }>();

  return async (request: Request, ctx: Context): Promise<unknown> => {
    if (request.op === "zip") return zipFiles(request.files, request.summary, ctx);
    if (request.op === "peek") return peek(request.blob, request.read, ctx, request.rows);
    if (request.op === "detect") return detect(request.files, request.alike, ctx);
    // A batch has its own place, so it doesn't disturb the file on screen.
    const slot = request.slot ?? "screen";
    if (request.op === "forget") return void open.delete(slot);
    if (request.op === "analyze") {
      open.delete(slot);
      const { state, report } = await registry[request.tool].analyze(request.files[0], request.read, ctx, request.files);
      open.set(slot, { tool: request.tool, files: request.files, state });
      return report;
    }
    const current = open.get(slot);
    if (current?.tool !== request.tool) throw new UserError("The file is no longer loaded. Choose it again to continue.");
    const tool = registry[request.tool];
    if (request.op === "preview") return tool.preview(current.state, request.options);
    return tool.run(current.files[0], current.state, request, ctx, current.files);
  };
}
