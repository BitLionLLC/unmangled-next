import { plural } from "../format";
import { decimal, show } from "./decimal";
import { at, explain, itemIds, nameOf, parties, type Reading, summarize, units } from "./labels";
import type { EdiCheck, EdiLine, EdiNote, EdiParty, Parsed } from "./types";
import type { Transaction } from "./x12";

/** One HL level: the shipment, an order, a pallet, a carton, or an item. */
interface Level {
  id: string;
  code: string;
  parent: Level | null;
  order: string;
  /** Numbers on the label. */
  marks: string[];
  notes: string[];
  items: EdiLine[];
}

const add = (text: string, more: string) => [text, more].filter(Boolean).join("; ");

function* upFrom(level: Level) {
  // A damaged file could make levels point at each other.
  const seen = new Set<Level>();
  for (let l: Level | null = level; l && !seen.has(l); l = l.parent) {
    seen.add(l);
    yield l;
  }
}

/**
 * Reads an 856. Its levels are a flat list in which each names its parent, and items can be
 * inside cartons or the other way around, depending on the partner.
 */
export function readShipment(source: Transaction): Parsed {
  const { segments } = source;
  const basics = segments.find((s) => s.tag === "BSN");
  const facts: Reading[] = basics ? explain("BSN", basics.values).readings : [];
  const people: EdiParty[] = [];
  const notes: EdiNote[] = [];
  const levels = new Map<string, Level>();
  const all: Level[] = [];
  const items: { line: EdiLine; level: Level }[] = [];
  const checks: EdiCheck[] = [];
  let level: Level | null = null;
  let party: EdiParty | null = null;
  let item: EdiLine | null = null;
  let orphans = 0;
  let cartonsStated = 0;
  let counts: string[] | null = null;

  const startItem = (on: Level) => {
    item = { line: String(items.length + 1), quantity: "", unit: "", price: "", amount: "", ids: [], description: "", extra: {}, more: "" };
    on.items.push(item);
    items.push({ line: item, level: on });
    return item;
  };
  /** Puts a detail where it belongs: on the item, the carton or pallet, or the shipment. */
  const place = (reading: Reading) => {
    if (item) item.more = add(item.more, `${reading.label}: ${reading.value}`);
    else if (level && !["S", "O"].includes(level.code)) level.notes.push(`${reading.label}: ${reading.value}`);
    else facts.push(level?.code === "O" && level.order ? { ...reading, label: `${reading.label} (order ${level.order})` } : reading);
  };

  for (const segment of segments) {
    const { tag, values } = segment;
    const value = (i: number) => at(segment, i);
    const { name, readings } = explain(tag, values);
    if (!["N2", "N3", "N4", "PER", "REF"].includes(tag)) party = null;
    switch (tag) {
      case "BSN":
        break;
      case "HL": {
        const parent = value(2);
        level = { id: value(1), code: value(3), parent: levels.get(parent) ?? null, order: "", marks: [], notes: [], items: [] };
        if (parent && !level.parent) orphans++;
        levels.set(level.id, level);
        all.push(level);
        item = level.code === "I" ? startItem(level) : null;
        break;
      }
      case "PRF":
        if (level) level.order = value(1);
        facts.push({ label: "Order number", value: value(1), known: true });
        if (value(4)) facts.push(readings.find((r) => r.label === "Order date")!);
        break;
      case "LIN":
      case "SN1": {
        if (!level) break;
        // Some senders list several items on one level.
        const full = item && (tag === "LIN" ? item.ids.length || item.quantity : item.quantity);
        const line: EdiLine = item && !full ? item : startItem(level);
        if (value(1)) line.line = value(1);
        if (tag === "LIN") {
          for (let i = 2; i < values.length; i += 2) if (value(i) && value(i + 1)) line.ids.push({ label: nameOf(itemIds, value(i)), value: value(i + 1) });
        } else {
          line.quantity = value(2);
          line.unit = nameOf(units, value(3));
          const rest = readings.filter((r) => !["Line", "Quantity shipped", "Unit"].includes(r.label));
          if (rest.length) line.more = add(line.more, summarize(rest));
        }
        break;
      }
      case "PID":
        if (item) (item as EdiLine).description = [(item as EdiLine).description, value(5) || value(4)].filter(Boolean).join(" ");
        else place({ label: "Description", value: value(5) || value(4), known: true });
        break;
      case "MAN":
        for (const i of [1, 4]) {
          if (!value(i + 1)) continue;
          if (level && ["P", "T"].includes(level.code)) level.marks.push(value(i + 1));
          else place(readings.find((r) => r.value === value(i + 1)) ?? { label: "Label number", value: value(i + 1), known: true });
        }
        break;
      case "N1": {
        const role = nameOf(parties, value(1));
        party = { role: level?.code === "O" && level.order ? `${role} for order ${level.order}` : role, name: value(2), lines: [], id: value(4) };
        if (item) place({ label: role, value: [value(2), value(4)].filter(Boolean).join(", "), known: true });
        else people.push(party);
        break;
      }
      case "N2":
      case "N3":
      case "N4": {
        const text = tag === "N4" ? [value(1), [value(2), value(3)].filter(Boolean).join(" "), value(4)].filter(Boolean).join(", ") : [value(1), value(2)].filter(Boolean).join(", ");
        if (party && text) party.lines.push(text);
        break;
      }
      case "REF":
      case "DTM":
        if (tag === "REF" && party && !item) party.lines.push(`${readings[0]?.value ?? tag}: ${readings.slice(1).map((r) => r.value).join(" ")}`);
        else place({ label: readings[0]?.value ?? tag, value: readings.slice(1).map((r) => r.value).join(" "), known: readings[0]?.known ?? false });
        break;
      case "TD1":
        if ((level === null || level.code === "S") && value(1).startsWith("CTN")) cartonsStated += Number(value(2)) || 0;
        place({ label: name!, value: summarize(readings), known: true });
        break;
      case "CTT":
        item = null;
        level = null;
        counts = values;
        break;
      default:
        place(name === null ? { label: tag, value: segment.raw, known: false } : { label: name, value: readings.length === 1 ? readings[0].value : summarize(readings), known: true });
    }
  }

  const cartons = all.filter((l) => l.code === "P");
  /** Pallets and cartons listed inside an item. */
  const inner = new Map<Level, Level[]>();
  for (const l of all) {
    if (!["P", "T"].includes(l.code)) continue;
    const holder = [...upFrom(l)].find((up) => up.code === "I");
    if (holder) inner.set(holder, [...(inner.get(holder) ?? []), l]);
  }
  for (const { line, level: on } of items) {
    const path = [...upFrom(on)];
    // The carton can also be inside the item, when one item fills several.
    const inside = (code: string) => [...path.filter((l) => l.code === code), ...(path[0].code === "I" && inner.get(path[0])?.filter((l) => l.code === code) || [])];
    const order = path.find((l) => l.order)?.order;
    if (order) line.extra["Order number"] = order;
    for (const [name, code] of [["Pallet", "T"], ["Carton", "P"]] as const) {
      const marks = inside(code).flatMap((l) => l.marks);
      if (marks.length) line.extra[name] = marks.join(", ");
      for (const l of inside(code)) if (l.notes.length) line.more = add(line.more, `${name}: ${l.notes.join(", ")}`);
    }
  }

  if (orphans) notes.push({ tone: "problem", text: `${plural(orphans, "level")} (HL) ${orphans === 1 ? "belongs" : "belong"} to a level that isn’t in the file, so part of the packing list can’t be placed.` });
  const marks = cartons.flatMap((l) => l.marks);
  const repeated = marks.length - new Set(marks).size;
  if (repeated) notes.push({ tone: "problem", text: `${plural(repeated, "carton number")} ${repeated === 1 ? "is" : "are"} used more than once. Each carton needs its own.` });
  const unmarked = cartons.filter((l) => !l.marks.length).length;
  if (unmarked) notes.push({ tone: "care", text: `${plural(unmarked, "carton")} ${unmarked === 1 ? "has" : "have"} no number from its label (MAN).` });

  const lines = items.map((i) => i.line);
  if (counts) {
    const [, said = "", sum = ""] = counts.map((c) => c.trim());
    // Most partners count every level here, and some count only the items.
    if (said) checks.push({ label: "Number of levels", stated: said, found: String(Number(said) === lines.length ? lines.length : all.length), agrees: [all.length, lines.length].includes(Number(said)) });
    const total = decimal(sum);
    const quantities = lines.map((l) => decimal(l.quantity));
    if (total !== null && quantities.every((q) => q !== null)) {
      const found = quantities.reduce((a, b) => a + b, 0n);
      checks.push({ label: "Sum of quantities", stated: show(total, 0), found: show(found, 0), agrees: found === total });
    }
  }
  if (cartonsStated && cartons.length) checks.push({ label: "Number of cartons", stated: String(cartonsStated), found: String(cartons.length), agrees: cartonsStated === cartons.length });

  return {
    number: (basics && at(basics, 2)) || `Control number ${source.control}`,
    facts: facts.filter((f) => f.value), parties: people, lines, adjustments: [], checks, currency: "", source, notes,
    verdict: cartons.length ? `This shipment has ${plural(lines.length, "item line")} in ${plural(cartons.length, "carton")}.` : null,
  };
}
