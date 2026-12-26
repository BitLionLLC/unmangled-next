import type { ToolId } from "@/config/tools";
import type { CompareReport } from "./compare";
import type { DatesPreview, DatesReport } from "./dates";
import type { JsonReport } from "./json";
import { columnName } from "./shared";
import type { ShopifyReport } from "./shopify";
import type { SplitPreview } from "./split";
import type { ZerosReport } from "./zeros";

export const differences = (r: CompareReport) => r.changedCells + r.added + r.removed + r.notCompared;

const byPreview = (_: unknown, preview: { blocked: string | null }) => preview.blocked;

const checks = {
  split: (_: unknown, p: SplitPreview) => p.problem,
  zeros: (r: ZerosReport) => r.blocked,
  compare: (r: CompareReport) => (differences(r) ? null : "There are no differences to download."),
  dates: (r: DatesReport, p: DatesPreview) =>
    !r.columns.length
      ? "Choose which column holds dates first."
      : p.undecided.length
        ? `Choose how to read the unclear dates in ${p.undecided.map((i) => columnName(r.facts.columns, i)).join(" and ")} first. You can also leave them as they are.`
        : null,
  shopify: (r: ShopifyReport) => (r.missingTitle ? "Add a Title column first. Without one there’s nothing Shopify can import." : null),
  json: (r: JsonReport) => (r.stuck ? "There’s nothing to download until that line is fixed by hand." : null),
  lookup: byPreview,
  numbers: byPreview,
  template: byPreview,
  mask: byPreview,
  bank: byPreview,
  jsontable: byPreview,
  xml: byPreview,
  base64: byPreview,
  edi850: byPreview,
  edi855: byPreview,
  edi856: byPreview,
  edi997: byPreview,
  edi810: byPreview,
};

/** Why a result can't be made yet, if it can't. */
export const blocked = (tool: ToolId, report: unknown, preview: unknown): string | null =>
  (checks as unknown as Partial<Record<ToolId, (report: unknown, preview: unknown) => string | null>>)[tool]?.(report, preview) ?? null;
