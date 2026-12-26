import type { Context } from "../csv/source";
import { pauser } from "../document";
import { UserError } from "../errors";

export interface BankTransaction {
  /** Year-month-day, or the text of the file when it isn't a date. */
  date: string;
  /** The amount with a dot before its decimals, or the text of the file. */
  amount: string;
  /** False when the amount isn't a number. */
  counted: boolean;
  type: string;
  name: string;
  memo: string;
  check: string;
  reference: string;
  id: string;
  /** Only when it differs from the currency of the account. */
  currency: string;
}

export interface BankAccount {
  kind: string;
  number: string;
  bank: string;
  currency: string;
  from: string;
  to: string;
  balance: string;
  balanceDate: string;
  available: string;
  transactions: BankTransaction[];
}

export interface BankFile {
  accounts: BankAccount[];
  bank: string;
  /** The closing tag at the end is there. */
  complete: boolean;
  /** Things in the file that this reader leaves out. */
  pending: number;
  investments: number;
}

/** One group of values. OFX 1 leaves out the closing tags of values, so a tree has to be built by hand. */
interface Group {
  name: string;
  values: Map<string, string>;
  groups: Group[];
}

const entities: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const decode = (text: string) =>
  text.includes("&")
    ? text.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]+));/gi, (all, decimal?: string, hex?: string, name?: string) => {
        if (name) return Object.hasOwn(entities, name.toLowerCase()) ? entities[name.toLowerCase()] : all;
        const code = decimal ? Number(decimal) : Number.parseInt(hex!, 16);
        return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
      })
    : text;

const TAG = /<(\/?)([A-Za-z][A-Za-z0-9_.]*)\s*(\/?)>([^<]*)/g;

async function readGroups(text: string, ctx: Context): Promise<Group> {
  const pause = pauser(ctx);
  // A tag without a value is a group only if the file closes it somewhere.
  const closed = new Set<string>();
  for (const [, name] of text.matchAll(/<\/([A-Za-z][A-Za-z0-9_.]*)\s*>/g)) closed.add(name.toUpperCase());
  const root: Group = { name: "", values: new Map(), groups: [] };
  const stack = [root];
  let done = 0;
  for (const match of text.matchAll(TAG)) {
    if ((++done & 0x3fff) === 0) {
      ctx.progress(match.index, text.length);
      await pause();
    }
    const name = match[2].toUpperCase();
    if (match[1]) {
      const at = stack.findLastIndex((g) => g.name === name);
      if (at > 0) stack.length = at;
      continue;
    }
    const value = decode(match[4]).trim();
    const top = stack.at(-1)!;
    if (value) {
      if (!top.values.has(name)) top.values.set(name, value);
    } else if (!match[3] && closed.has(name)) {
      const group: Group = { name, values: new Map(), groups: [] };
      top.groups.push(group);
      stack.push(group);
      if (stack.length > 200) throw new UserError("This bank file is damaged: its parts are nested without end.");
    }
  }
  return root;
}

function* every(group: Group, name: string): Generator<Group> {
  for (const child of group.groups) {
    if (child.name === name) yield child;
    else yield* every(child, name);
  }
}
const first = (group: Group, name: string): Group | undefined => every(group, name).next().value ?? undefined;
const valueOf = (group: Group | undefined, name: string) => group?.values.get(name) ?? "";

/** 20260302120000[-5:EST] becomes 2026-03-02. The day is the bank's own, so no time zone is applied. */
export function bankDate(text: string): string {
  const m = /^(\d{4})(\d{2})(\d{2})/.exec(text);
  if (!m) return text;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const real = new Date(Date.UTC(year, month - 1, day));
  return year > 0 && real.getUTCMonth() === month - 1 && real.getUTCDate() === day ? `${m[1]}-${m[2]}-${m[3]}` : text;
}

/** The standard allows a comma before the decimals, and nothing between thousands. */
export function bankAmount(text: string): string | null {
  const m = /^([+-]?)(\d*)(?:[.,](\d*))?$/.exec(text.replace(/\s/g, ""));
  if (!m || (!m[2] && !m[3])) return null;
  const whole = m[2].replace(/^0+(?=\d)/, "") || "0";
  const amount = whole + (m[3] ? `.${m[3]}` : "");
  return m[1] === "-" && /[1-9]/.test(amount) ? `-${amount}` : amount;
}

const accountKinds: Record<string, string> = { CHECKING: "Checking", SAVINGS: "Savings", MONEYMRKT: "Money market", CREDITLINE: "Line of credit", CD: "Certificate of deposit" };
export const transactionTypes: Record<string, string> = {
  CREDIT: "Credit", DEBIT: "Debit", INT: "Interest", DIV: "Dividend", FEE: "Fee", SRVCHG: "Service charge", DEP: "Deposit", ATM: "ATM", POS: "Card purchase", XFER: "Transfer",
  CHECK: "Check", PAYMENT: "Electronic payment", CASH: "Cash withdrawal", DIRECTDEP: "Direct deposit", DIRECTDEBIT: "Direct debit", REPEATPMT: "Repeating payment", HOLD: "Hold", OTHER: "Other",
};
const nameOf = (names: Record<string, string>, code: string) => (Object.hasOwn(names, code.toUpperCase()) ? names[code.toUpperCase()] : code);

function readTransaction(group: Group, currency: string): BankTransaction {
  const raw = valueOf(group, "TRNAMT");
  const amount = bankAmount(raw);
  const payee = first(group, "PAYEE");
  // ORIGCURRENCY only says what the amount was before the bank converted it.
  const own = valueOf(first(group, "CURRENCY"), "CURSYM");
  return {
    date: bankDate(valueOf(group, "DTPOSTED") || valueOf(group, "DTUSER")),
    amount: amount ?? raw,
    counted: amount !== null,
    type: nameOf(transactionTypes, valueOf(group, "TRNTYPE")),
    name: valueOf(group, "NAME") || valueOf(payee, "NAME"),
    memo: valueOf(group, "MEMO"),
    check: valueOf(group, "CHECKNUM"),
    reference: valueOf(group, "REFNUM"),
    id: valueOf(group, "FITID"),
    currency: own && own !== currency ? own : "",
  };
}

export const looksLikeOfx = (text: string) => /^\s*(?:OFXHEADER\s*:|(?:<\?xml[^>]*>\s*)?(?:<\?OFX\b|<OFX>))/i.test(text);

export async function readOfx(text: string, ctx: Context): Promise<BankFile> {
  const from = text.search(/<OFX>/i);
  if (from < 0) {
    if (/^\s*!(?:Type|Account|Option):/i.test(text)) throw new UserError("This is a QIF file, an older Quicken format that this tool doesn't read. Banks that offer QIF usually offer OFX, QFX, or QBO too.");
    throw new UserError("This doesn't look like a bank file. OFX, QFX, and QBO files have an <OFX> tag near the top.");
  }
  const root = await readGroups(text.slice(from), ctx);
  const accounts: BankAccount[] = [];
  let pending = 0;
  let investments = 0;
  for (const [tag, card] of [["STMTRS", false], ["CCSTMTRS", true], ["INVSTMTRS", false]] as const)
    for (const statement of every(root, tag)) {
      const invest = tag === "INVSTMTRS";
      const account = first(statement, card ? "CCACCTFROM" : invest ? "INVACCTFROM" : "BANKACCTFROM");
      const list = first(statement, invest ? "INVTRANLIST" : "BANKTRANLIST");
      const currency = valueOf(statement, "CURDEF");
      const balance = first(statement, "LEDGERBAL");
      const amountOf = (group: Group | undefined) => bankAmount(valueOf(group, "BALAMT")) ?? valueOf(group, "BALAMT");
      pending += [...every(statement, "STMTTRNP")].length;
      if (invest) investments += (list?.groups ?? []).filter((g) => g.name !== "INVBANKTRAN").length;
      const transactions: BankTransaction[] = [];
      if (list) for (const group of every(list, "STMTTRN")) transactions.push(readTransaction(group, currency));
      accounts.push({
        kind: card ? "Credit card" : invest ? "Investment" : nameOf(accountKinds, valueOf(account, "ACCTTYPE")) || "Bank account",
        number: valueOf(account, "ACCTID"),
        bank: valueOf(account, "BANKID") || valueOf(account, "BROKERID"),
        currency,
        from: bankDate(valueOf(list, "DTSTART")),
        to: bankDate(valueOf(list, "DTEND")),
        balance: amountOf(balance),
        balanceDate: bankDate(valueOf(balance, "DTASOF")),
        available: amountOf(first(statement, "AVAILBAL")),
        transactions,
      });
    }
  if (!accounts.length) throw new UserError("This bank file has no account statement in it. It may be an error message from the bank, so download it again.");
  return { accounts, bank: valueOf(first(root, "FI"), "ORG"), complete: /<\/OFX\s*>\s*$/i.test(text), pending, investments };
}
