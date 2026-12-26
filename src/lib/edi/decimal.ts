/** Exact decimal arithmetic: amounts are whole numbers of 1/100,000,000. */
const SCALE = 8;
export const ONE = 10n ** BigInt(SCALE);

export function decimal(text: string): bigint | null {
  const m = /^([+-]?)(\d*)(?:\.(\d*))?$/.exec(text.trim());
  if (!m || (!m[2] && !m[3]) || (m[3]?.length ?? 0) > SCALE) return null;
  const value = BigInt(m[2] || "0") * ONE + BigInt((m[3] ?? "").padEnd(SCALE, "0") || "0");
  return m[1] === "-" ? -value : value;
}

/** Rounds to `places` decimals, half away from zero. */
export const round = (value: bigint, places = 2) => {
  const unit = 10n ** BigInt(SCALE - places);
  const half = value < 0n ? -unit / 2n : unit / 2n;
  return ((value + half) / unit) * unit;
};

export function show(value: bigint, least = 2): string {
  const digits = (value < 0n ? -value : value).toString().padStart(SCALE + 1, "0");
  const fraction = digits.slice(-SCALE).replace(/0+$/, "").padEnd(least, "0");
  return `${value < 0n ? "-" : ""}${digits.slice(0, -SCALE)}${fraction && `.${fraction}`}`;
}
