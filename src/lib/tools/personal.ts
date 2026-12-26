import { readDate } from "./dates";
import { looseName } from "./shared";

/** Kinds of personal data these checks know. */
export type Personal = "name" | "email" | "phone" | "address" | "birth" | "card" | "ssn" | "iban" | "ip" | "number" | "area";
/** Kinds that can be recognized by the value itself, wherever it stands. */
export type Findable = "email" | "phone" | "card" | "ssn" | "iban" | "ip";

/** Luhn's check, which every payment card number passes. */
export function isCard(text: string): boolean {
  const digits = text.replace(/[ -]/g, "");
  if (!/^[3-6]\d{13,18}$/.test(digits)) return false;
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let digit = Number(digits[digits.length - 1 - i]);
    if (i % 2 && (digit *= 2) > 9) digit -= 9;
    sum += digit;
  }
  return sum % 10 === 0;
}

/** The remainder check that every IBAN passes. */
export function isIban(text: string): boolean {
  const code = text.replace(/\s/g, "").toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(code)) return false;
  let rest = 0;
  for (const c of code.slice(4) + code.slice(0, 4)) {
    const value = Number.parseInt(c, 36);
    rest = (rest * (value > 9 ? 100 : 10) + value) % 97;
  }
  return rest === 1;
}

/** Digits with separators can also be a date, an amount, or a range. In a sentence, ten digits in a row are most likely a phone number. */
function isPhone(text: string, sentence: boolean): boolean {
  const digits = text.replace(/\D/g, "").length;
  if (digits < 7 || digits > 15) return false;
  if (text.startsWith("+") || text.startsWith("00")) return true;
  if (!/[\s().\/-]/.test(text)) return sentence && (digits === 10 || digits === 11);
  if (/^\d{4}[-/.]\d{1,2}[-/.]\d{1,2}(?!\d)|^\d{1,2}[-/.]\d{1,2}[-/.](?:\d{4}|\d{2})(?!\d)/.test(text) || readDate(text).kind !== "unreadable") return false;
  // 1.234.567 and 1 200 000 are amounts, unless they are as long as a phone number.
  if (/^\d{1,3}(?:([. ])\d{3})(?:\1\d{3})*$/.test(text) && digits < 9) return false;
  return !/^\d+\.\d+$/.test(text);
}

/** In the order they are looked for, so the digits of an IBAN aren't taken for a phone number. */
const patterns: [Findable, RegExp, ((text: string, sentence: boolean) => boolean)?][] = [
  ["email", /(?<![\p{L}\p{N}._%+'-])[\p{L}\p{N}._%+'-]+@[\p{L}\p{N}-]{1,63}(?:\.[\p{L}\p{N}-]{1,63}){1,8}/gu],
  ["iban", /(?<![A-Za-z0-9])[A-Za-z]{2}\d{2}(?: ?[A-Za-z0-9]{4}){2,7}(?: ?[A-Za-z0-9]{1,3})?(?![A-Za-z0-9])/g, isIban],
  ["card", /(?<![\d.-])[3-6](?:[ -]?\d){13,18}(?![\d-])/g, isCard],
  ["ssn", /(?<![\d-])(?!000|666|9\d\d)\d{3}-(?!00)\d\d-(?!0000)\d{4}(?![\d-])/g],
  ["ip", /(?<![\d.])(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?![\d.])|(?<![\w:])(?:[0-9a-f]{1,4}:){7}[0-9a-f]{1,4}(?![\w:])|(?<![\w:])(?:[0-9a-f]{1,4}:){1,6}(?::[0-9a-f]{1,4}){1,6}(?![\w:])/gi],
  ["phone", /(?<![\p{L}\p{N}.,_-])(?:\+ ?|\()?\d(?:[\s().\/-]{0,3}\d){6,14}(?![\p{L}\p{N}_-])/gu, isPhone],
];

/** How much of a match passes its check. What follows a card number, such as its expiry date, can look like more of it. */
function passing(found: string, sentence: boolean, check: (text: string, sentence: boolean) => boolean): number {
  if (check(found, sentence)) return found.length;
  for (let end = found.length - 1; end > 0; end--) if (/[\s-]/.test(found[end]) && check(found.slice(0, end), sentence)) return end;
  return 0;
}

/** Quick tests that rule most cells out before the patterns run. */
const might = (text: string) => ({ at: text.includes("@"), digits: /\d(?:[^\d\n]{0,3}\d){6}/.test(text) || text.includes("::") || /\d\.\d+\.\d+\.\d/.test(text) || /[0-9a-f]:[0-9a-f]/i.test(text) });

/** Replaces every value it recognizes, and passes each to `put`. */
export function replacePersonal(text: string, put: (kind: Findable, found: string) => string): string {
  const { at, digits } = might(text);
  if (!at && !digits) return text;
  const sentence = /\S\s+\S/.test(text) && /\p{L}/u.test(text);
  // Replacements hold no digits or @, so a later pattern can't match inside them.
  for (const [kind, pattern, check] of patterns) {
    if (kind === "email" ? !at : !digits) continue;
    text = text.replace(pattern, (found) => {
      const end = check ? passing(found, sentence, check) : found.length;
      return end ? put(kind, found.slice(0, end)) + found.slice(end) : found;
    });
  }
  return text;
}

/** What a cell holds: the kind when it's nothing else, and every kind found inside it. */
export function inspect(value: string): { whole: Findable | null; inside: Findable[] } {
  const inside: Findable[] = [];
  const text = value.trim();
  const rest = replacePersonal(text, (kind) => {
    inside.push(kind);
    return "";
  });
  return { whole: inside.length === 1 && !rest.trim() ? inside[0] : null, inside };
}

const headings: [Personal, RegExp][] = [
  ["email", /^(?:.*(?:email|emailaddress)|mail|correo|courriel)\d?$/],
  ["phone", /(?:^|home|work|cell|mobile|customer|contact|billing|shipping)(?:phone|telephone|tel|mobile|cell|cellphone|mobilephone|fax|telefon|telefono|handy)(?:number|no)?\d?$/],
  ["birth", /birth|^dob$|^born|geburt|nacimiento|naissance/],
  ["ssn", /^(?:ssn|socialsecurity(?:number|no)?)$/],
  ["iban", /^iban/],
  ["card", /(?:card|cc)(?:number|no|num)$/],
  ["ip", /^(?:.*ipaddress|ip|clientip|remoteip|userip|ipaddr)$/],
  ["number", /passport|driver.?s?licen[cs]e|national(?:id|insurance)|^taxid|^nino$|^(?:bank)?account(?:number|no)$|^accno$|medicalrecord|^mrn$|patientid/],
  ["address", /^(?:.*(?:streetaddress|addressline)\d?|(?:home|billing|shipping|mailing|postal|delivery|customer|contact)?address\d?|(?:billing|shipping)?(?:street|address|addr)\d?|strasse|straße|adresse|direccion|calle)$/],
  ["name", /^(?:(?:customer|client|contact|patient|employee|student|member|guest|user|recipient|billing|shipping|account|cardholder|holder)s?)?(?:first|last|middle|given|family|full|sur|nick|maiden)name$|^(?:customer|client|contact|patient|employee|student|member|guest|recipient|billing|shipping|cardholder|holder)s?name$|^(?:fname|lname|forename|username|surname|vorname|nachname|nombre|apellidos?|nom|prenom|prénom)$/],
  ["area", /^(?:.*(?:zip|zipcode|postalcode|postcode|plz)|city|town|billingcity|shippingcity)$/],
];
/** Headings that name a person only when the file is about people. A list of products has a "name" too. */
const maybeName = /^(?:name|customer|client|contact|patient|employee|student|member|guest|recipient|person|owner|manager|user)$/;

export function byHeading(name: string): Personal | "maybe" | null {
  const loose = looseName(name);
  return headings.find(([, test]) => test.test(loose))?.[0] ?? (maybeName.test(loose) ? "maybe" : null);
}
