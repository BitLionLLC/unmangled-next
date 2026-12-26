/** The one place to change the name, address, prices, and limits. */
export const site = {
  name: "Unmangled",
  promise: "Fix your file without uploading it. No ads. No trackers.",
  url: (process.env.NEXT_PUBLIC_SITE_URL ?? "https://unmangled.com").replace(/\/$/, ""),
  owner: { name: "BitLion, LLC", url: "https://www.thebitlion.com" },
  developer: { name: "Grant Reighard", role: "CEO" },
  currency: "USD",
  pass: { priceUsd: 9, hours: 24 },
  /** After a failed renewal, Pro keeps working this long while Stripe retries the card. */
  pro: { priceUsd: 15, graceDays: 3 },
  freeRows: 1_000,
  /** Turn on once the Stripe settings are in place. Until then the offer says so plainly. */
  checkoutReady: process.env.NEXT_PUBLIC_CHECKOUT === "1",
} as const;

/** Technical ceilings. Each one is explained to the visitor when it is reached. */
export const limits = {
  /** Work larger than this isn't saved in the browser before checkout. */
  savedWorkBytes: 500_000_000,
  /** Excel: 1,048,576 rows per sheet, one of which is the header. */
  excelDataRows: 1_048_575,
  excelColumns: 16_384,
  excelCellChars: 32_767,
  /** The workbook is assembled in memory, so very large ones could crash the tab. */
  xlsxCells: 4_000_000,
  /** Cells a comparison can hold in memory, over both files. */
  compareCells: 80_000_000,
  /** The file that a lookup searches is held in memory. The other one isn't. */
  lookupBytes: 300_000_000,
  /** JSON, Base64, EDI, and bank files are held in memory while they are read. */
  documentBytes: 100_000_000,
  /** Values an XML export can hold in memory while the file is read. */
  xmlCells: 20_000_000,
  /** An Excel workbook, and what one of its parts may unpack to. */
  workbookFileBytes: 200_000_000,
  workbookBytes: 1_500_000_000,
  mergeFiles: 50,
  batchFiles: 100,
  /** Recipes stored with one license, and in one browser. */
  recipes: 100,
  recipeName: 80,
  /** The size of one stored recipe. Keeps a full list small enough to send at once. */
  recipeChars: 40_000,
  splitFiles: 1_000,
  /** ZIP files without the ZIP64 extension stop at 4 GB; stay well clear. */
  zipBytes: 2_000_000_000,
} as const;
