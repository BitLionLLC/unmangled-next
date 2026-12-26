import { bankAmount, type BankAccount, type BankFile, readOfx } from "../bank/ofx";
import type { Context, Encoding } from "../csv/source";
import { readDocument } from "../document";
import { decimal, show } from "../edi/decimal";
import { UserError } from "../errors";
import { baseName, plural } from "../format";
import { cellText, type Table, type TableCell, type TableOptions, workbookBlocked, writeTables } from "./tables";
import type { DocumentFacts, Tool } from "./types";

export interface BankOptions extends TableOptions {
  /** "two" puts money in and money out in separate columns. */
  amounts: "one" | "two";
  order: "file" | "oldest" | "newest";
  account: "last4" | "full";
}

export interface AccountFacts {
  /** The kind and the last digits of the number, such as "Checking ending 6789". */
  name: string;
  currency: string;
  transactions: number;
  first: string;
  last: string;
  /** Null when some amounts aren't numbers. */
  moneyIn: string | null;
  moneyOut: string | null;
  balance: string;
  balanceDate: string;
}

export interface BankReport {
  facts: DocumentFacts;
  bank: string;
  accounts: AccountFacts[];
  transactions: number;
  complete: boolean;
  /** Transactions whose ID another one in the same account has too. */
  repeatedIds: number;
  badAmounts: number;
  badDates: number;
  pending: number;
  investments: number;
}

export interface BankPreview {
  header: string[];
  rows: string[][];
  total: number;
  blocked: string | null;
}

interface BankState {
  file: BankFile;
  facts: AccountFacts[];
  total: number;
}

const lastDigits = (number: string) => (number.length > 4 ? number.slice(-4) : number);
const isDate = (text: string) => /^\d{4}-\d{2}-\d{2}$/.test(text);

function factsOf(account: BankAccount): AccountFacts {
  let [moneyIn, moneyOut] = [0n, 0n];
  let counted = true;
  let [first, last] = ["", ""];
  for (const { amount, date } of account.transactions) {
    const value = decimal(amount);
    if (value === null) counted = false;
    else if (value > 0n) moneyIn += value;
    else moneyOut -= value;
    if (!isDate(date)) continue;
    if (!first || date < first) first = date;
    if (date > last) last = date;
  }
  return {
    name: account.number ? `${account.kind} ending ${lastDigits(account.number)}` : account.kind,
    currency: account.currency,
    transactions: account.transactions.length,
    first, last,
    moneyIn: counted ? show(moneyIn) : null,
    moneyOut: counted ? show(moneyOut) : null,
    balance: account.balance,
    balanceDate: account.balanceDate,
  };
}

/** The files say how they are encoded, but in their own words. */
async function declared(blob: Blob): Promise<Encoding | undefined> {
  const head = new TextDecoder("windows-1252").decode(await blob.slice(0, 600).arrayBuffer());
  if (/^\s*CHARSET\s*:\s*1252\s*$/im.test(head) || /encoding=["'](?:windows-1252|iso-8859-1)["']/i.test(head)) return "windows-1252";
  return undefined;
}

const money = (text: string): TableCell => (text && bankAmount(text) !== null ? { number: text } : text);
const day = (text: string): TableCell => (isDate(text) ? { date: text } : text);

/** The accounts' transactions as rows, up to `most`. */
function layOut({ file, facts }: BankState, options: BankOptions, most = Infinity) {
  const all = file.accounts.flatMap((account, at) => account.transactions.map((t) => ({ t, account, at })));
  // Transactions of the same day stay in the order the bank gave them.
  if (options.order !== "file") all.sort((a, b) => (a.t.date < b.t.date ? -1 : a.t.date > b.t.date ? 1 : 0) * (options.order === "newest" ? -1 : 1));
  const uses = (pick: (t: BankAccount["transactions"][number]) => string) => all.some(({ t }) => pick(t));
  const currencies = new Set(all.map(({ t, account }) => t.currency || account.currency));
  type Row = (typeof all)[number];
  const columns: [string, (row: Row) => TableCell][] = [
    ["Date", ({ t }) => day(t.date)],
    ["Description", ({ t }) => t.name || t.memo],
    ...(options.amounts === "one"
      ? ([["Amount", ({ t }) => (t.counted ? money(t.amount) : t.amount)]] as [string, (row: Row) => TableCell][])
      : ([
          ["Money in", ({ t }) => (t.counted && !t.amount.startsWith("-") ? money(t.amount) : "")],
          ["Money out", ({ t }) => (!t.counted ? t.amount : t.amount.startsWith("-") ? money(t.amount.slice(1)) : "")],
        ] as [string, (row: Row) => TableCell][])),
  ];
  if (currencies.size > 1) columns.push(["Currency", ({ t, account }) => t.currency || account.currency]);
  columns.push(["Type", ({ t }) => t.type]);
  if (all.some(({ t }) => t.memo && t.name && t.memo !== t.name)) columns.push(["Memo", ({ t }) => (t.name && t.memo !== t.name ? t.memo : "")]);
  if (uses((t) => t.check)) columns.push(["Check number", ({ t }) => t.check]);
  if (uses((t) => t.reference)) columns.push(["Reference", ({ t }) => t.reference]);
  columns.push(["Account", ({ account, at }) => (options.account === "full" && account.number ? account.number : facts[at].name)]);
  if (uses((t) => t.id)) columns.push(["Transaction ID", ({ t }) => t.id]);
  return { header: columns.map(([name]) => name), rows: all.slice(0, most).map((row) => columns.map(([, of]) => of(row))) };
}

function accountTable({ file, facts }: BankState, options: BankOptions): Table {
  return {
    name: "Accounts",
    header: ["Account", "Kind", "Currency", "Transactions", "First date", "Last date", "Money in", "Money out", "Balance", "Balance date"],
    rows: file.accounts.map((account, i) => {
      const f = facts[i];
      return [
        options.account === "full" && account.number ? account.number : f.name, account.kind, f.currency, { number: String(f.transactions) }, day(f.first), day(f.last),
        f.moneyIn === null ? "" : money(f.moneyIn), f.moneyOut === null ? "" : money(f.moneyOut), money(f.balance), day(f.balanceDate),
      ];
    }),
  };
}

export const bank: Tool<BankState, BankReport, BankOptions, BankPreview> = {
  async analyze(blob, read, ctx: Context) {
    let found = await readDocument(blob, read.encoding, ctx, "a bank file");
    // What the header claims matters only when the bytes themselves leave it open.
    const claimed = found.encodingGuessed ? await declared(blob) : undefined;
    if (claimed) found = claimed === found.encoding ? { ...found, encodingGuessed: false } : await readDocument(blob, claimed, ctx, "a bank file");
    const { text, encoding, encodingGuessed } = found;
    const file = await readOfx(text, ctx);
    const total = file.accounts.reduce((sum, a) => sum + a.transactions.length, 0);
    if (!total)
      throw new UserError(
        file.investments
          ? "This file only has investment transactions, such as buying shares. This tool reads bank and credit card transactions."
          : file.pending
            ? "This file only has pending transactions. Download it again once the bank has booked them."
            : "This file has an account but no transactions. Choose a longer period when you download it from your bank.",
      );
    const facts = file.accounts.map(factsOf);
    let repeatedIds = 0;
    for (const { transactions } of file.accounts) {
      const ids = transactions.map((t) => t.id).filter(Boolean);
      repeatedIds += ids.length - new Set(ids).size;
    }
    const all = file.accounts.flatMap((a) => a.transactions);
    return {
      state: { file, facts, total },
      report: {
        facts: { bytes: blob.size, about: plural(total, "transaction"), encoding, encodingGuessed },
        bank: file.bank,
        accounts: facts,
        transactions: total,
        complete: file.complete,
        repeatedIds,
        badAmounts: all.filter((t) => !t.counted).length,
        badDates: all.filter((t) => !isDate(t.date)).length,
        pending: file.pending,
        investments: file.investments,
      },
    };
  },

  preview(state, options) {
    const { header, rows } = layOut(state, options, 25);
    return {
      header,
      rows: rows.map((row) => row.map(cellText)),
      total: state.total,
      blocked: options.format === "xlsx" ? workbookBlocked([{ rows: state.total, columns: header.length }]) : null,
    };
  },

  async run(_, state, { options, fileName, maxRows }, ctx) {
    const { header, rows } = layOut(state, options, maxRows);
    const tables: Table[] = [{ name: "Transactions", header, rows }, accountTable(state, options)];
    const { files, notes } = await writeTables(tables, options, baseName(fileName), ctx);
    const left = state.total - rows.length;
    const { pending, investments } = state.file;
    return {
      files,
      summary: {
        read: state.total, changed: 0, removed: 0, skipped: left, written: rows.length,
        counts: [["Transactions found", state.total], ["Transactions written", rows.length], ["Transactions left out", left]],
        notes: [
          `From ${plural(state.facts.length, "account")}: ${state.facts.map((f) => f.name).join(", ")}.`,
          ...(options.account === "last4" ? ["Account numbers were shortened to their last four digits."] : []),
          "Dates are the days on which the bank booked each transaction.",
          ...(pending ? [`${plural(pending, "pending transaction")} left out, because the bank hasn't booked ${pending === 1 ? "it" : "them"} yet.`] : []),
          ...(investments ? [`${plural(investments, "investment transaction")} left out.`] : []),
          ...(left ? ["The Accounts table covers every transaction in the file, also those left out of this download."] : []),
          ...notes,
          ...(left ? [`${plural(left, "transaction")} not included because the free download stops at a set number of rows.`] : []),
        ],
      },
    };
  },
};
