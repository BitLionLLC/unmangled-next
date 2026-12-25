"use client";

import { useEffect } from "react";

const PAGE = "/about";

/**
 * Makes links to and from the About page load the new page in full. Next.js would otherwise swap
 * pages inside one document, which keeps the first page's security policy and scripts: reCAPTCHA
 * would be blocked on the way in, or would still be running beside a file tool on the way out.
 */
export function SeparateAbout() {
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      const link = event.target instanceof Element ? event.target.closest("a") : null;
      if (!link || link.origin !== location.origin || link.pathname === location.pathname) return;
      // Keeps the click from Next.js, so the browser follows the link itself.
      if (link.pathname === PAGE || location.pathname === PAGE) event.stopPropagation();
    };
    window.addEventListener("click", onClick, true);
    return () => window.removeEventListener("click", onClick, true);
  }, []);
  return null;
}
