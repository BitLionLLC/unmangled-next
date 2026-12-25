/**
 * What Shopify's own help pages say about product CSVs. Every rule here was read from the
 * pages below on the date shown. Nothing comes from memory. Where the pages disagree or say
 * nothing, the checker asks the visitor to look instead of calling it an error.
 */
export const shopifySources = {
  verified: "2026-12-24",
  format: "https://help.shopify.com/en/manual/products/import-export/using-csv",
  problems: "https://help.shopify.com/en/manual/products/import-export/common-import-issues",
  importing: "https://help.shopify.com/en/manual/products/import-export/import-products",
  template: "https://help.shopify.com/cdn/shopifycloud/product-knowledge/production/csv/product_template.csv",
} as const;

/** Column names: the current template first, then the older names Shopify still shows and accepts. */
export const shopifyColumns = {
  title: ["Title"],
  handle: ["URL handle", "Handle"],
  description: ["Description", "Body (HTML)"],
  vendor: ["Vendor"],
  type: ["Type"],
  tags: ["Tags"],
  published: ["Published on online store", "Published"],
  status: ["Status"],
  sku: ["SKU", "Variant SKU"],
  barcode: ["Variant Barcodes", "Barcodes", "Variant Barcode", "Barcode"],
  option1Name: ["Option1 name", "Option1 Name"],
  option1: ["Option1 value", "Option1 Value"],
  option2Name: ["Option2 name", "Option2 Name"],
  option2: ["Option2 value", "Option2 Value"],
  option3Name: ["Option3 name", "Option3 Name"],
  option3: ["Option3 value", "Option3 Value"],
  price: ["Price", "Variant Price"],
  compareAt: ["Compare-at price", "Variant Compare-at Price"],
  cost: ["Cost per item"],
  taxable: ["Charge tax", "Variant Taxable"],
  tracker: ["Inventory tracker", "Variant Inventory Tracker"],
  quantity: ["Inventory quantity", "Variant Inventory Qty"],
  oversell: ["Continue selling when out of stock", "Variant Inventory Policy"],
  grams: ["Weight value (grams)", "Variant Grams"],
  weightUnit: ["Weight unit for display"],
  shipping: ["Requires shipping", "Variant Requires Shipping"],
  fulfillment: ["Fulfillment service", "Variant Fulfillment Service"],
  image: ["Product image URL", "Image Src"],
  imagePosition: ["Image position"],
  alt: ["Image alt text", "Image Alt Text"],
  variantImage: ["Variant image URL"],
  giftCard: ["Gift card"],
  seoTitle: ["SEO title"],
  seoDescription: ["SEO description"],
  packedLength: ["Packed product length"],
  packedWidth: ["Packed product width"],
  packedHeight: ["Packed product height"],
  packedUnit: ["Packed product dimension unit"],
} as const satisfies Record<string, readonly string[]>;

export type Field = keyof typeof shopifyColumns;

export const shopifyLimits = {
  fileBytes: 15_000_000,
  images: 250,
  alt: 512,
  barcodes: 20,
  tags: 250,
  seoTitle: 70,
  seoDescription: 320,
} as const;

export const allowedValues: Partial<Record<Field, readonly string[]>> = {
  published: ["true", "false"],
  status: ["active", "draft", "archived"],
  oversell: ["deny", "continue"],
  tracker: ["shopify", "shipwire", "amazon_marketplace_web"],
  weightUnit: ["g", "kg", "lb", "oz"],
  shipping: ["true", "false"],
  taxable: ["true", "false"],
  giftCard: ["true", "false"],
  packedUnit: ["cm", "in"],
};

export const yesNoFields: readonly Field[] = ["published", "shipping", "taxable", "giftCard"];
export const moneyFields: readonly Field[] = ["price", "compareAt", "cost"];
