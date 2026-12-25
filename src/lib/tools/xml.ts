import { SAXParser } from "sax";
import { limits } from "@/config/site";
import { type Context, type Encoding, readText } from "../csv/source";
import { chooseEncoding } from "../document";
import { CancelledError, UserError } from "../errors";
import { baseName, formatCount, plural } from "../format";
import { headings } from "./jsontable";
import { cellText, numberColumns, type TableCell, type TableOptions, workbookBlocked, writeTables } from "./tables";
import { encodingNames } from "./shared";
import type { DocumentFacts, Tool } from "./types";

/** One kind of element, wherever it appears under the same parents. */
interface Node {
  id: number;
  name: string;
  path: string;
  parent: Node | null;
  children: Map<string, Node>;
  attributes: Map<string, { count: number; sample: string }>;
  count: number;
  /** The most of these found inside one parent. */
  most: number;
  texts: number;
  sample: string;
  mixed: boolean;
}

export interface XmlField {
  /** Unique within one choice of record. */
  key: string;
  label: string;
  sample: string;
  /** Can appear more than once in a record. */
  repeats: boolean;
  /** Comes from around the record, so it's the same for several rows. */
  outside: boolean;
}

export interface XmlReport {
  facts: DocumentFacts;
  root: string;
  /** Elements that could be the rows. The first is the best guess. */
  records: { id: number; path: string; count: number }[];
  /** Fields for each of those, in the same order. */
  fields: XmlField[][];
  mixed: string | null;
}

export interface XmlOptions extends TableOptions {
  record: number;
  fields: string[];
  join: string;
}

export interface XmlPreview {
  columns: string[];
  /** The value, and whether it joins several. */
  rows: { text: string; joined: boolean }[][];
  before: string;
  rowsTotal: number;
  /** Other repeated elements that the chosen rows don't cover. */
  others: { path: string; count: number }[];
  blocked: string | null;
}

interface XmlState {
  nodes: Node[];
  head: string;
  complete: boolean;
  encoding: Encoding;
}

const HEAD = 1_000_000;
const MAX_KINDS = 20_000;

/** Reads the encoding the file claims to have, when it's one this tool knows. */
async function declared(blob: Blob): Promise<Encoding | undefined> {
  const start = new TextDecoder("windows-1252").decode(await blob.slice(0, 200).arrayBuffer());
  const label = /^\s*<\?xml[^>]*encoding=["']([\w-]+)["']/.exec(start)?.[1];
  if (!label) return undefined;
  try {
    const known = new TextDecoder(label).encoding;
    return Object.hasOwn(encodingNames, known) ? (known as Encoding) : undefined;
  } catch {
    return undefined;
  }
}

interface Handlers {
  open(name: string, attributes: Record<string, string>): void;
  text(text: string): void;
  close(): void;
}

function parser(handlers: Handlers) {
  const sax = new SAXParser(true, { strictEntities: true, maxTagDepth: 1000 });
  sax.onopentag = (tag) => handlers.open(tag.name, tag.attributes);
  sax.ontext = sax.oncdata = (text) => handlers.text(text);
  sax.onclosetag = () => handlers.close();
  return sax;
}

async function parse(blob: Blob, encoding: Encoding, ctx: Context, handlers: Handlers, stop: () => boolean = () => false) {
  let opened = false;
  const sax = parser({
    open(name, attributes) {
      opened = true;
      handlers.open(name, attributes);
    },
    text: (text) => handlers.text(text),
    close: () => handlers.close(),
  });
  let failed = 0;
  // The library's message can quote the file, so only the line number is used.
  sax.onerror = () => void (failed ||= sax.line + 1);
  try {
    for await (const part of readText(blob, encoding, ctx)) {
      sax.write(part);
      if (stop()) return;
    }
    sax.close();
  } catch (error) {
    if (error instanceof CancelledError) throw error;
    failed ||= sax.line + 1;
  }
  if (failed)
    throw new UserError(
      opened
        ? `This XML is broken at or just before line ${formatCount(failed)}. Usual causes are a tag that isn't closed, a plain & that should be &amp;, or a file that was cut short. Fix that line, or export the file again.`
        : "This doesn't look like XML. An XML file starts with a tag, such as <orders>.",
    );
}

const ancestors = (node: Node) => {
  const list: Node[] = [];
  for (let n = node.parent; n; n = n.parent) list.push(n);
  return list;
};

function everyNode(node: Node, visit: (node: Node) => void) {
  visit(node);
  for (const child of node.children.values()) everyNode(child, visit);
}

/** The path from `from` down to `node`, without `from` itself. */
const below = (node: Node, from: Node) => {
  const names: string[] = [];
  for (let n: Node | null = node; n && n !== from; n = n.parent) names.unshift(n.name);
  return names;
};

interface Slot extends XmlField {
  node: Node;
  attribute: string | null;
  /** The element around the record that this value belongs to. */
  owner: Node | null;
}

/** Everything that can become a column when `record` is the row. */
function slotsFor(record: Node): Slot[] {
  const slots: Slot[] = [];
  const add = (node: Node, names: string[], repeats: boolean, owner: Node | null) => {
    const label = names.join(".");
    const at = { repeats, outside: owner !== null, node, owner };
    for (const [attribute, { sample }] of node.attributes) slots.push({ ...at, key: `${node.id}@${attribute}`, label: [...names, attribute].join("."), sample, attribute });
    if (node.texts || (!node.children.size && !node.attributes.size)) slots.push({ ...at, key: String(node.id), label: label || node.name, sample: node.sample, attribute: null });
  };
  const inside = (node: Node, repeats: boolean) => {
    add(node, below(node, record), repeats, null);
    for (const child of node.children.values()) inside(child, repeats || child.most > 1);
  };
  inside(record, false);
  // Single values around the record, such as the order number above each line item.
  const path = new Set([record, ...ancestors(record)]);
  for (const owner of ancestors(record)) {
    const around = (node: Node) => {
      if (node !== owner && (path.has(node) || node.most > 1)) return;
      add(node, [owner.name, ...below(node, owner)], false, owner);
      for (const child of node.children.values()) around(child);
    };
    around(owner);
  }
  return slots;
}

/** Gathers rows as the file goes by. Values around a record are shared, so they can arrive after it. */
class Gatherer implements Handlers {
  rows: { cells: string[][]; around: Map<Node, string[][]> }[] = [];
  private stack: { node: Node; text: string; around: string[][] | null }[] = [];
  private current: { cells: string[][]; around: Map<Node, string[][]> } | null = null;
  private byNode = new Map<Node, { index: number; slot: Slot }[]>();
  private owners: Set<Node>;

  constructor(private root: Node, private record: Node, private slots: Slot[], private most: number) {
    slots.forEach((slot, index) => this.byNode.set(slot.node, [...(this.byNode.get(slot.node) ?? []), { index, slot }]));
    this.owners = new Set(slots.flatMap((s) => s.owner ?? []));
  }

  private put(slot: Slot, index: number, value: string) {
    const cells = slot.owner ? this.stack.find((s) => s.node === slot.owner)?.around : this.current?.cells;
    if (cells) (cells[index] ??= []).push(value);
  }

  open(name: string, attributes: Record<string, string>) {
    const parent = this.stack.at(-1)?.node;
    const node = parent ? parent.children.get(name)! : this.root;
    this.stack.push({ node, text: "", around: this.owners.has(node) ? [] : null });
    if (node === this.record && !this.full) {
      this.current = { cells: [], around: new Map(this.stack.flatMap((s) => (s.around ? [[s.node, s.around] as const] : []))) };
      this.rows.push(this.current);
    }
    for (const { index, slot } of this.byNode.get(node) ?? [])
      if (slot.attribute !== null && Object.hasOwn(attributes, slot.attribute)) this.put(slot, index, attributes[slot.attribute]);
  }

  text(text: string) {
    const top = this.stack.at(-1);
    if (top && this.byNode.has(top.node)) top.text += text;
  }

  close() {
    const { node, text } = this.stack.at(-1)!;
    const value = text.trim();
    if (value) for (const { index, slot } of this.byNode.get(node) ?? []) if (slot.attribute === null) this.put(slot, index, value);
    this.stack.pop();
    if (node === this.record) this.current = null;
  }

  get full() {
    return this.rows.length >= this.most;
  }

  get idle() {
    return this.full && !this.current;
  }

  values(row: Gatherer["rows"][number]): string[][] {
    return this.slots.map((slot, i) => (slot.owner ? row.around.get(slot.owner)?.[i] : row.cells[i]) ?? []);
  }
}

function chosen(state: XmlState, options: XmlOptions) {
  const record = state.nodes[options.record];
  const wanted = new Set(options.fields);
  const slots = slotsFor(record).filter((s) => wanted.has(s.key));
  return { record, slots, columns: headings(slots.map((s) => s.label)) };
}

export const xml: Tool<XmlState, XmlReport, XmlOptions, XmlPreview> = {
  async analyze(blob, read, ctx) {
    const { encoding, encodingGuessed } = await chooseEncoding(blob, read.encoding, ctx, "XML");
    const claimed = encodingGuessed ? await declared(blob) : undefined;
    const how = claimed ?? encoding;

    const nodes: Node[] = [];
    const create = (name: string, parent: Node | null): Node => {
      const node: Node = {
        id: nodes.length, name, path: parent ? `${parent.path}/${name}` : name, parent, children: new Map(), attributes: new Map(),
        count: 0, most: 0, texts: 0, sample: "", mixed: false,
      };
      nodes.push(node);
      if (nodes.length > MAX_KINDS) throw new UserError("This XML uses thousands of different tag names, so it can't be laid out as a table.");
      return node;
    };
    const stack: { node: Node; text: string; inside: Map<Node, number> | null }[] = [];
    let tooMany: Error | null = null;
    await parse(blob, how, ctx, {
      open(name, attributes) {
        const top = stack.at(-1);
        let node = top ? top.node.children.get(name) : nodes[0];
        if (!node) {
          try {
            node = create(name, top?.node ?? null);
          } catch (error) {
            tooMany = error as Error;
            throw error;
          }
          top?.node.children.set(name, node);
        }
        node.count++;
        const times = top ? ((top.inside ??= new Map()).get(node) ?? 0) + 1 : 1;
        top?.inside!.set(node, times);
        if (times > node.most) node.most = times;
        for (const key in attributes) {
          const known = node.attributes.get(key);
          if (known) known.count++;
          else node.attributes.set(key, { count: 1, sample: attributes[key].slice(0, 80) });
        }
        stack.push({ node, text: "", inside: null });
      },
      text(text) {
        const top = stack.at(-1);
        if (top && top.text.length < 200) top.text += text;
      },
      close() {
        const { node, text } = stack.pop()!;
        const value = text.trim();
        if (!value) return;
        node.texts++;
        node.sample ||= value.slice(0, 80);
        if (node.children.size) node.mixed = true;
      },
    }).catch((error) => {
      throw tooMany ?? error;
    });

    // Rows are the outermost elements that repeat; how much they hold decides between several.
    const size = (node: Node) => {
      let fields = 0;
      everyNode(node, (n) => (fields += n.attributes.size + (n.texts ? 1 : 0)));
      return node.count * Math.max(1, fields - 0.5);
    };
    const repeated = nodes.filter((n) => n.most > 1);
    let best = repeated.reduce<Node | null>((top, n) => (!top || size(n) > size(top) ? n : top), null);
    if (best) best = ancestors(best).filter((n) => n.most > 1).at(-1) ?? best;
    const others = repeated.filter((n) => n !== best).sort((a, b) => size(b) - size(a));
    const records = [...(best ? [best] : []), ...others, nodes[0]].filter((n, i, all) => all.indexOf(n) === i).slice(0, 60);
    const fields = records.map((n) => slotsFor(n).slice(0, 1000).map(({ key, label, sample, repeats, outside }) => ({ key, label, sample, repeats, outside })));

    const parts: string[] = [];
    let length = 0;
    for await (const part of readText(blob, how, { isCancelled: ctx.isCancelled, progress: () => {} })) {
      parts.push(part);
      if ((length += part.length) >= HEAD) break;
    }
    return {
      state: { nodes, head: parts.join("").slice(0, HEAD), complete: length < HEAD, encoding: how },
      report: {
        facts: { bytes: blob.size, about: plural(records[0].count, "record"), encoding: how, encodingGuessed: encodingGuessed && !claimed },
        root: nodes[0].name,
        records: records.map(({ id, path, count }) => ({ id, path, count })),
        fields,
        mixed: nodes.find((n) => n.mixed)?.path ?? null,
      },
    };
  },

  preview(state, options) {
    const { record, slots, columns } = chosen(state, options);
    const gatherer = new Gatherer(state.nodes[0], record, slots, 25);
    const sax = parser(gatherer);
    sax.onerror = () => {};
    try {
      sax.write(state.head);
    } catch {
      // The head stops in the middle of the file, so an incomplete end is expected.
    }
    const at = new RegExp(`<${record.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[\\s/>]`).exec(state.head)?.index ?? 0;
    const covered = new Set<Node>([record, ...ancestors(record)]);
    everyNode(record, (n) => covered.add(n));
    return {
      columns,
      rows: gatherer.rows.map((row) => gatherer.values(row).map((v) => ({ text: v.join(options.join).slice(0, 200), joined: v.length > 1 }))),
      before: state.head.slice(state.head.lastIndexOf("\n", at) + 1, at + 1200),
      rowsTotal: record.count,
      others: state.nodes.filter((n) => n.most > 1 && !covered.has(n) && !(n.parent && n.parent.most > 1 && !covered.has(n.parent))).map(({ path, count }) => ({ path, count })).slice(0, 5),
      blocked: !slots.length
        ? "Choose at least one field."
        : options.format === "xlsx"
          ? workbookBlocked([{ rows: record.count, columns: slots.length }])
          : record.count * slots.length > limits.xmlCells
            ? `This would make ${plural(record.count * slots.length, "cell")}, more than this tool can hold in memory. Choose fewer fields.`
            : null,
    };
  },

  async run(blob, state, { options, fileName, maxRows }, ctx) {
    const { record, slots, columns } = chosen(state, options);
    const gatherer = new Gatherer(state.nodes[0], record, slots, maxRows);
    // Values around the records can come after them, so those need the whole file.
    const early = !slots.some((s) => s.owner);
    await parse(blob, state.encoding, ctx, gatherer, () => early && gatherer.idle);
    let joined = 0;
    const rows: TableCell[][] = gatherer.rows.map((row) =>
      gatherer.values(row).map((values) => {
        if (values.length > 1) joined++;
        return values.join(options.join);
      }),
    );
    if (options.format === "xlsx") numberColumns(rows, columns.length);
    const { files, notes } = await writeTables([{ name: record.name, header: columns, rows }], options, baseName(fileName), ctx);
    const left = record.count - rows.length;
    const unused = slotsFor(record).length - slots.length;
    const empty = rows.filter((row) => row.every((cell) => !cellText(cell))).length;
    return {
      files,
      summary: {
        read: record.count, changed: 0, removed: 0, skipped: left, written: rows.length,
        counts: [["Records found", record.count], ["Rows written", rows.length], ["Rows left out", left]],
        notes: [
          `Each row is one “${record.path}”.`,
          ...(joined ? [`${plural(joined, "cell")} ${joined === 1 ? "holds" : "hold"} several values joined together.`] : []),
          ...(unused ? [`${plural(unused, "field")} you didn't choose ${unused === 1 ? "was" : "were"} left out.`] : []),
          ...(empty ? [`${plural(empty, "row")} ${empty === 1 ? "is" : "are"} empty in the chosen fields.`] : []),
          "Spaces at the start and end of values were left out.",
          ...notes,
          ...(left ? [`${plural(left, "row")} not included because the free download stops at a set number of rows.`] : []),
        ],
      },
    };
  },
};
