"use client";

import { useEffect, useRef, useState } from "react";
import type { PDFDocumentLoadingTask, PDFDocumentProxy } from "pdfjs-dist";
import { openPdf } from "@/lib/pdf";

/** Draws one page of a PDF at a time, as a picture. */
export function PdfPages({ blob }: { blob: Blob }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [page, setPage] = useState(1);
  const [state, setState] = useState<"loading" | "shown" | "locked" | "failed">("loading");

  useEffect(() => {
    let gone = false;
    let task: PDFDocumentLoadingTask | null = null;
    void openPdf(blob)
      .then(async (opened) => {
        task = opened;
        if (gone) return void opened.destroy();
        const document = await opened.promise;
        if (!gone) setPdf(document);
      })
      .catch((error: { name?: string }) => !gone && setState(error?.name === "PasswordException" ? "locked" : "failed"));
    return () => {
      gone = true;
      void task?.destroy();
    };
  }, [blob]);

  useEffect(() => {
    if (!pdf || !canvas.current) return;
    let cancel = () => {};
    let gone = false;
    const target = canvas.current;
    void (async () => {
      const sheet = await pdf.getPage(page);
      if (gone) return;
      const natural = sheet.getViewport({ scale: 1 });
      // Sharp on dense screens, but never big enough to run a phone out of memory.
      const viewport = sheet.getViewport({ scale: Math.min(2, 1600 / Math.max(natural.width, natural.height)) });
      target.width = Math.ceil(viewport.width);
      target.height = Math.ceil(viewport.height);
      const drawing = sheet.render({ canvas: target, viewport });
      cancel = () => drawing.cancel();
      await drawing.promise;
      if (!gone) setState("shown");
    })().catch(() => !gone && setState("failed"));
    return () => {
      gone = true;
      cancel();
    };
  }, [pdf, page]);

  if (state === "locked") return <p>This PDF needs a password, so it can’t be shown here. You can still download it.</p>;
  if (state === "failed") return <p>This PDF can’t be shown here. It may be damaged or cut short. You can still download it.</p>;
  return (
    <figure>
      <canvas ref={canvas} role="img" aria-label={`Page ${page} of the PDF`} data-testid={state === "shown" ? "pdf-page" : undefined} className="max-h-[36rem] max-w-full rounded-md border border-rule bg-white" />
      <figcaption className="mt-2 flex flex-wrap items-center gap-x-4">
        {pdf ? `Page ${page} of ${pdf.numPages}` : "Drawing the first page…"}
        {pdf && pdf.numPages > 1 && (
          <>
            <button type="button" className="btn-link" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous page</button>
            <button type="button" className="btn-link" disabled={page === pdf.numPages} onClick={() => setPage(page + 1)}>Next page</button>
          </>
        )}
      </figcaption>
    </figure>
  );
}
