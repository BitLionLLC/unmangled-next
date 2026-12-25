/**
 * The security headers for every response. `next dev` uses these directly. Netlify and
 * `npm start` read the copy in netlify.toml; tests/unit/headers.test.ts keeps them the same.
 */
const policy = (directives: Record<string, string>) =>
  Object.entries(directives)
    .map(([name, value]) => `${name} ${value}`)
    .join("; ");

/** What reCAPTCHA needs, from https://developers.google.com/recaptcha/docs/faq. Only /about gets it. */
const RECAPTCHA = "https://www.google.com/recaptcha/";
export const recaptchaScripts = `${RECAPTCHA} https://www.gstatic.com/recaptcha/`;

export function securityHeaders(dev: boolean) {
  const shared = {
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), browsing-topics=()",
  };
  const pagePolicy = {
    "default-src": "'none'",
    "script-src": `'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src": `'self'${dev ? " 'unsafe-inline'" : ""}`,
    "img-src": "'self' blob: data:",
    "font-src": "'self'",
    "connect-src": `'self'${dev ? " ws:" : ""}`,
    "worker-src": "'self'",
    "manifest-src": "'self'",
    "form-action": "'none'",
    "base-uri": "'none'",
    "object-src": "'none'",
    "frame-ancestors": "'none'",
  };
  return {
    /**
     * Pages: only this site. The build also adds a per-page <meta> policy
     * (scripts/csp-hashes.mjs) that replaces 'unsafe-inline' with exact script hashes.
     * Browsers enforce both, so the stricter one wins.
     */
    page: {
      "Content-Security-Policy": policy(pagePolicy),
      ...shared,
    },
    /**
     * The About page, which has no file tools, may also load reCAPTCHA. A policy lasts as long as
     * its document, so src/components/SeparateAbout.tsx makes links to and from it load in full.
     */
    about: {
      "Content-Security-Policy": policy({
        ...pagePolicy,
        "script-src": `${pagePolicy["script-src"]} ${recaptchaScripts}`,
        "connect-src": `${pagePolicy["connect-src"]} ${RECAPTCHA}`,
        "frame-src": `${RECAPTCHA} https://recaptcha.google.com/recaptcha/`,
      }),
      ...shared,
    },
    /**
     * Scripts: a worker takes its policy from its own script's response. With
     * connect-src 'none', the code that reads files can't make a network request at all.
     */
    script: {
      "Content-Security-Policy": policy({
        "default-src": "'none'",
        "script-src": `'self'${dev ? " 'unsafe-eval'" : ""}`,
        "connect-src": dev ? "'self' ws:" : "'none'",
      }),
      ...shared,
    },
  };
}
