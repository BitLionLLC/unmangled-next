import type { ToolId } from "@/config/tools";
import type { Headline } from "./RunResults";
import { base64Ui } from "./Base64Tool";
import { columnsUi } from "./ColumnsTool";
import { datesUi } from "./DatesTool";
import { duplicatesUi } from "./DuplicatesTool";
import { edi810Ui, edi850Ui } from "./EdiTool";
import { encodingUi } from "./EncodingTool";
import { jsonUi } from "./JsonTool";
import { jsonTableUi } from "./JsonTableTool";
import { shopifyUi } from "./ShopifyTool";
import { splitUi } from "./SplitTool";
import type { Reported, ToolUi } from "./ToolShell";
import { xmlUi } from "./XmlTool";
import { zerosUi } from "./ZerosTool";

type AnyUi = ToolUi<Reported, unknown, unknown>;

/** The tools a recipe can use. */
const uis = {
  split: splitUi, zeros: zerosUi, columns: columnsUi, encoding: encodingUi, duplicates: duplicatesUi, dates: datesUi, shopify: shopifyUi,
  json: jsonUi, jsontable: jsonTableUi, xml: xmlUi, base64: base64Ui, edi850: edi850Ui, edi810: edi810Ui,
} as unknown as Partial<Record<ToolId, AnyUi>>;

export const uiFor = (tool: ToolId) => uis[tool];
export const headlineFor: Headline = (tool, report) => uis[tool]?.headline(report as Reported) ?? "";
