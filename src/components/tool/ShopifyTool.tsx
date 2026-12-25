"use client";

import { formatCount, plural } from "@/lib/format";
import { type ShopifyIssue, shopifyIssues, issueNames, type ShopifyOptions, type ShopifyPreview, type ShopifyReport } from "@/lib/tools/shopify";
import { Check, Choice, FormulaCheck, TableFrame, ToolLink, Visible } from "./parts";
import { type Finding, type SettingsProps, ToolShell, type ToolUi } from "./ToolShell";

const issueText: Record<ShopifyIssue, { title: string; why: string }> = {
  shape: { title: "Rows with broken quotes or the wrong number of columns", why: "Repair these first. Values may sit under the wrong heading." },
  noProduct: { title: "Rows that don’t say which product they belong to", why: "They have no handle and no title." },
  noTitle: { title: "Products without a title", why: "The first row of each product needs one." },
  twoTitles: { title: "One handle, two titles", why: "Two products seem to share a handle. Each product needs its own." },
  apart: { title: "Rows of one product that aren’t together", why: "Sorting a file can cause this, and it can detach images. Put each product’s rows next to each other." },
  handle: { title: "Handles with characters Shopify doesn’t allow", why: "A handle can have letters, numbers, and dashes, with no spaces." },
  sameOptions: { title: "Repeated variants", why: "Two rows of one product have the same option values, so Shopify can’t tell them apart." },
  noOptionName: { title: "Option values without an option name", why: "Check that Option1 name says what the values are, such as Size." },
  money: { title: "Prices that aren’t plain numbers", why: "Use digits only, such as 9.99, with no currency symbol." },
  unclearMoney: { title: "Prices that could mean two things", why: "1,299 could be 1299 or 1.299. Choose which one above." },
  noPrice: { title: "Variants with no price", why: "Shopify’s pages disagree: one says a blank price becomes 0.00, and another lists it as an error. Fill it in to be safe." },
  yesNo: { title: "Yes or no instead of TRUE or FALSE", why: "Shopify accepts only TRUE and FALSE here." },
  notAllowed: { title: "Values Shopify doesn’t list", why: "This column accepts a fixed set of values." },
  noStatus: { title: "Products with no status", why: "When the Status column is there, every product needs active, draft, or archived." },
  noDefault: { title: "Blank stock settings", why: "When Shopify tracks the stock, these two columns can’t be blank." },
  number: { title: "Numbers that aren’t whole numbers", why: "Quantity, weight in grams, and image position take whole numbers with no units." },
  image: { title: "Image links Shopify can’t use", why: "Use one full https:// link per row, and no file name that ends in _thumb, _small, or _medium." },
  imageHttp: { title: "Image links that start with http://", why: "Shopify’s pages disagree on whether these work. https:// is safe." },
  tooManyImages: { title: "Too many images on one product", why: "The limit is 250." },
  tooLong: { title: "Text over the limit", why: "Image alt text: 512 characters. SEO title: 70. SEO description: 320." },
  tooMany: { title: "Too many barcodes or tags", why: "The limits are 20 barcodes per variant and 250 tags per product." },
  giftCard: { title: "Gift cards", why: "New gift cards can’t be created with a CSV." },
};

const sample = () =>
  new File(
    [
      [
        "Title,URL handle,Description,Vendor,Published on online store,Status,SKU,Option1 name,Option1 value,Price,Inventory tracker,Inventory quantity,Continue selling when out of stock,Fulfillment service,Product image URL,Image position",
        'Canvas Tote,canvas tote,"Heavy cotton, two handles",Harbor Goods,yes,active,TOTE-NAT,Color,Natural,$24.00,shopify,40,,,https://example.com/tote-natural.jpg,1',
        ",canvas tote,,,,,TOTE-BLK,,Black,$24.00,shopify,25,deny,manual,https://example.com/tote-black_small.jpg,2",
        ",canvas tote,,,,,TOTE-BL2,,Black,24.00,shopify,10,deny,manual,,",
        'Wool Blanket,wool-blanket,Woven in one piece,Harbor Goods,TRUE,,BLK-01,Title,Default Title,"1,299",shopify,six,deny,manual,example.com/blanket.jpg,1',
        "Enamel Mug,enamel-mug,Holds 350 ml,Harbor Goods,TRUE,active,MUG-01,Title,Default Title,14.50,shopify,120,deny,manual,https://example.com/mug.jpg,1",
        "",
      ].join("\n"),
    ],
    "sample-products.csv",
  );

function Settings({ report, options, setOptions }: SettingsProps<ShopifyReport, ShopifyOptions, ShopifyPreview>) {
  const set = (change: Partial<ShopifyOptions>) => setOptions({ ...options, ...change });
  const { counts } = report;
  return (
    <div className="grid gap-6 md:grid-cols-2">
      <div className="space-y-2">
        {report.headings.length > 0 && (
          <Check checked={options.headings} onChange={(headings) => set({ headings })} hint="Shopify’s headings are case-sensitive.">
            Correct {plural(report.headings.length, "heading")}: {report.headings.map((h) => `${h.from.trim()} → ${h.to}`).join(", ")}
          </Check>
        )}
        {report.missingHandle ? (
          <Check checked={options.handles} onChange={(handles) => set({ handles })} hint="Products with several rows need one. It’s made from each title.">
            Add a URL handle column
          </Check>
        ) : (
          counts.handle > 0 && (
            <Check checked={options.handles} onChange={(handles) => set({ handles })} hint="If these products are already in your store, their current handles must stay the same to be updated. Turn this off to correct them yourself.">
              Correct handles
            </Check>
          )
        )}
        {counts.money > 0 && <Check checked={options.money} onChange={(money) => set({ money })}>Turn prices such as $1,299.00 into plain numbers</Check>}
        {counts.yesNo > 0 && <Check checked={options.yesNo} onChange={(on) => set({ yesNo: on })}>Turn yes and no into TRUE and FALSE</Check>}
        {counts.noDefault > 0 && (
          <Check checked={options.defaults} onChange={(defaults) => set({ defaults })} hint="deny stops sales at zero stock, and manual means you ship orders yourself. These are Shopify’s own defaults.">
            Fill blank stock settings with deny and manual
          </Check>
        )}
        <FormulaCheck
          rows={report.formulaRows ? plural(report.formulaRows, "row") : null}
          exact={options.exact}
          onChange={(exact) => set({ exact })}
          hint="Off here because the added apostrophe would show up in your store. Turn it on only if you’ll open the file in a spreadsheet and don’t trust where it came from."
        />
      </div>
      {counts.unclearMoney > 0 && (
        <Choice
          legend={`${plural(counts.unclearMoney, "price")} like 1,299`}
          value={options.comma}
          onChange={(comma) => set({ comma: comma as ShopifyOptions["comma"] })}
          options={[
            { value: "leave", label: "Leave them for me to fix" },
            { value: "thousands", label: "The comma separates thousands: 1299" },
            { value: "decimal", label: "The comma is a decimal point: 1.299" },
          ]}
        />
      )}
      {counts.noStatus > 0 && (
        <Choice
          legend={`${plural(counts.noStatus, "product")} with no status`}
          value={options.status}
          onChange={(status) => set({ status: status as ShopifyOptions["status"] })}
          options={[
            { value: "leave", label: "Leave them for me to fix" },
            { value: "draft", label: "Set to draft", hint: "Customers can’t see drafts." },
            { value: "active", label: "Set to active" },
          ]}
        />
      )}
    </div>
  );
}

function Preview({ report, preview }: { report: ShopifyReport; preview: ShopifyPreview }) {
  const found = issueNames.filter((name) => report.counts[name] > 0);
  return (
    <div className="space-y-3">
      {preview.addsHandles && <p>A <span className="now">URL handle</span> column will be added at the start.</p>}
      {!found.length && <p>No rows need correcting.</p>}
      {found.map((issue) => {
        const samples = preview.samples[issue];
        return (
          <details key={issue} open={found.length <= 3 || shopifyIssues[issue] === "error"} className="rounded-md border border-rule">
            <summary className="px-4 py-3">
              <strong>{issueText[issue].title}</strong>: {formatCount(report.counts[issue])}
              <span className="block pl-4 text-quiet">{issueText[issue].why}</span>
            </summary>
            {issue === "shape" ? (
              <p className="border-t border-rule px-4 py-3">
                {report.counts.shape === 1 ? "Line" : "Lines"} {samples.map((s) => formatCount(s.line)).join(", ")}{report.counts.shape > samples.length && ", and more"}. <ToolLink to="columns">Repair the columns</ToolLink>
              </p>
            ) : (
              <TableFrame label={issueText[issue].title}>
                <table className="grid-table">
                  <thead><tr><th>Line</th><th>Column</th><th>In your file</th><th>In the download</th></tr></thead>
                  <tbody>
                    {samples.map((s, i) => (
                      <tr key={i}>
                        <td>{formatCount(s.line)}</td>
                        <td>{s.column}</td>
                        <td className="break-all">{s.before ? <span className={s.after === null ? "" : "was"}><Visible text={s.before} /></span> : <span className="font-sans text-quiet">empty</span>}</td>
                        <td>{s.after === null ? <span className="font-sans text-care">{shopifyIssues[issue] === "check" ? "Unchanged. Please check." : "Unchanged. You need to fix it."}</span> : <span className="now">{s.after}</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableFrame>
            )}
            {issue !== "shape" && report.counts[issue] > samples.length && <p className="border-t border-rule px-4 py-2 text-quiet">Showing the first {samples.length}.</p>}
          </details>
        );
      })}
    </div>
  );
}

const ui: ToolUi<ShopifyReport, ShopifyOptions, ShopifyPreview> = {
  id: "shopify",
  sample,
  initialOptions: (_, previous) =>
    previous ?? { handles: true, money: true, comma: "leave", yesNo: true, defaults: true, status: "leave", headings: true, exact: true },
  headline: (r) =>
    r.missingTitle
      ? "This file has no Title column, so Shopify can’t import it."
      : r.errorRows
        ? `${formatCount(r.errorRows)} of ${plural(r.facts.rows, "row")} ${r.errorRows === 1 ? "has" : "have"} a problem.`
        : `No errors found in ${plural(r.products, "product")} and ${plural(r.facts.rows, "row")}.`,
  findings: (r) => {
    const findings: Finding[] = [];
    if (r.missingTitle) findings.push({ tone: "problem", text: "Title is the one column every product file needs. Check that the first row holds Shopify’s headings and that the separator above is right." });
    if (r.missingHandle) findings.push({ tone: "problem", text: "Some products use several rows, but there’s no URL handle column to tie those rows together." });
    if (r.bothBarcodes) findings.push({ tone: "problem", text: "The file has more than one barcode column. Shopify rejects that, so delete one of them." });
    if (r.partialPackage) findings.push({ tone: "problem", text: "The four Packed product columns go together. Add the missing ones or remove them all." });
    if (r.tooLarge) findings.push({ tone: "problem", text: "Shopify’s limit is 15 MB per file. Divide this one by hand, keeping all rows of a product in the same file." });
    if (r.facts.delimiter !== ",") findings.push({ tone: "problem", text: "Values aren’t separated by commas. The download fixes that." });
    if (r.facts.encoding !== "utf-8") findings.push({ tone: "problem", text: "The text isn’t UTF-8. The download fixes that." });
    if (r.headings.length) findings.push({ tone: "problem", text: `${plural(r.headings.length, "heading")} ${r.headings.length === 1 ? "differs" : "differ"} from Shopify’s in capital letters or spaces.` });
    for (const issue of issueNames)
      if (r.counts[issue]) findings.push({ tone: shopifyIssues[issue] === "error" ? "problem" : "care", text: `${issueText[issue].title}: ${formatCount(r.counts[issue])}.` });
    if (r.missingOptions) findings.push({ tone: "care", text: "There’s a SKU or weight column but no Option1 name and value. When you update existing products this way, Shopify deletes their variants and makes a new one." });
    if (r.unknown.length) findings.push({ tone: "care", text: `Not checked, because we have no rule for them: ${r.unknown.slice(0, 10).join(", ")}${r.unknown.length > 10 ? `, and ${r.unknown.length - 10} more` : ""}.` });
    if (!findings.length) findings.push({ tone: "ok", text: "Columns, handles, variants, prices, and image links all follow Shopify’s published rules." });
    return findings;
  },
  Settings,
  Preview,
  blocked: (r) => (r.missingTitle ? "Add a Title column first. Without one there’s nothing Shopify can import." : null),
  outputRows: (r) => r.facts.rows,
  rowsNoun: "product rows",
  next: (r) =>
    r.counts.shape
      ? { to: "columns", text: "Some rows have the wrong number of columns. Repair your original, then check it here again.", pass: "original" }
      : { to: "compare", text: "Updating products you already sell? Compare this with your latest Shopify export before you import.", pass: "result" },
};

export const ShopifyTool = () => <ToolShell ui={ui} />;
