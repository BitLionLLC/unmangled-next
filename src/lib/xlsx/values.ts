/** How a cell's number should be written: Excel stores dates, codes, and amounts all as plain numbers. */
export type NumberKind =
  | { as: "number" }
  /** Leading zeros or dashes that exist only in the cell's format, such as 00000 or 000-00-0000. */
  | { as: "code"; pattern: string }
  | { as: "date"; date: boolean; time: boolean }
  /** Hours that go past 24, as [h]:mm shows them. */
  | { as: "duration" };

const plain: NumberKind = { as: "number" };

/** Built-in formats that files refer to by number only. 27 to 36 and 50 to 58 are East Asian dates. */
function builtIn(id: number): NumberKind {
  if ((id >= 14 && id <= 17) || (id >= 27 && id <= 31) || id === 36 || (id >= 50 && id <= 58)) return { as: "date", date: true, time: false };
  if ((id >= 18 && id <= 21) || (id >= 32 && id <= 35) || id === 45 || id === 47) return { as: "date", date: false, time: true };
  if (id === 22) return { as: "date", date: true, time: true };
  return id === 46 ? { as: "duration" } : plain;
}

export function kindOfFormat(id: number, code: string | undefined): NumberKind {
  if (code === undefined) return builtIn(id);
  // Only the first part applies to ordinary numbers. The others are for negatives, zero, and text.
  const first = /^(?:"[^"]*"|\\.|\[[^\]]*\]|[^;"\\[])*/.exec(code)![0];
  if (/\[(?:h+|m+|s+)\]/i.test(first)) return { as: "duration" };
  const pattern = first.replace(/\[[^\]]*\]/g, "").replace(/"([- ]*)"|\\([- ])/g, "$1$2");
  if (/^0[0 -]*0$/.test(pattern)) return { as: "code", pattern };
  // What's left after quoted text, escaped characters, padding, and the word General.
  const marks = pattern.replace(/"[^"]*"|\\.|[_*]./g, "").replace(/general/gi, "").toLowerCase();
  const time = /[hs]/.test(marks);
  const date = /[ydg]|e(?![+-])/.test(marks) || (marks.includes("m") && !time);
  return date || time ? { as: "date", date, time } : plain;
}

/**
 * Excel keeps 15 digits, but files hold the nearest binary fraction, such as
 * 0.30000000000000004. This writes the 15 digits, and never a form such as 1.2E+11.
 */
export function writeNumber(value: number): string {
  const text = String(Number(value.toPrecision(15)));
  const m = /^(-?)(\d)(?:\.(\d+))?e([+-]\d+)$/.exec(text);
  if (!m) return text;
  const [, sign, whole, fraction = "", power] = m;
  const digits = whole + fraction;
  const point = 1 + Number(power);
  if (point > 60 || point < -60) return text;
  if (point <= 0) return `${sign}0.${"0".repeat(-point)}${digits}`;
  return sign + digits.padEnd(point, "0");
}

const two = (n: number) => String(n).padStart(2, "0");

function writeDate(serial: number, date: boolean, from1904: boolean): string | null {
  // The last day Excel knows is December 31, 9999.
  if (serial < 0 || serial >= (from1904 ? 2_957_004 : 2_958_466)) return null;
  let days = Math.floor(serial);
  let seconds = Math.round((serial - days) * 86_400);
  if (seconds === 86_400) [days, seconds] = [days + 1, 0];
  const clock = `${two(Math.floor(seconds / 3600))}:${two(Math.floor(seconds / 60) % 60)}${seconds % 60 ? `:${two(seconds % 60)}` : ""}`;
  // A time of day without a date is stored as a fraction of day 0.
  if (!days && !from1904) return clock;
  // Excel counts a February 29, 1900 that never was, so earlier days are off by one.
  if (!from1904 && days === 60) return null;
  const epoch = from1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, days < 60 ? 31 : 30);
  const day = new Date(epoch + days * 86_400_000).toISOString().slice(0, 10);
  return seconds || !date ? `${day} ${clock}` : day;
}

/** A number as text, the way the cell means it. */
export function writeValue(value: number, kind: NumberKind, from1904: boolean): string {
  switch (kind.as) {
    case "code": {
      if (!Number.isInteger(value) || value < 0 || value > 999_999_999_999_999) break;
      const places = kind.pattern.replace(/[^0]/g, "").length;
      const digits = String(value).padStart(places, "0");
      let at = digits.length - places;
      const lead = digits.slice(0, at);
      return lead + kind.pattern.replace(/0/g, () => digits[at++]);
    }
    case "date": {
      const text = writeDate(value, kind.date, from1904);
      if (text) return text;
      break;
    }
    case "duration": {
      if (value < 0) break;
      const seconds = Math.round(value * 86_400);
      return `${Math.floor(seconds / 3600)}:${two(Math.floor(seconds / 60) % 60)}:${two(seconds % 60)}`;
    }
    case "number":
  }
  return writeNumber(value);
}
