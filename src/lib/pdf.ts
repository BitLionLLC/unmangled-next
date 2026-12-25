import type * as Pdf from "pdfjs-dist";

let library: Promise<typeof Pdf> | null = null;

/** Loads the PDF reader early, so a preview still works if the connection drops afterwards. */
export function warmPdf(): Promise<typeof Pdf> {
  library ??= import("pdfjs-dist").then((pdf) => {
    pdf.GlobalWorkerOptions.workerPort = new Worker(new URL("./pdf.worker.ts", import.meta.url), { type: "module" });
    return pdf;
  });
  library.catch(() => (library = null));
  return library;
}

/**
 * Opens a PDF for drawing. Pages become pictures: scripts, links, forms, and attachments in
 * the file are never run or shown. Its own warnings are off, because they could quote the file.
 */
export async function openPdf(blob: Blob) {
  const pdf = await warmPdf();
  return pdf.getDocument({ data: await blob.arrayBuffer(), verbosity: 0, useSystemFonts: true, enableXfa: false });
}
