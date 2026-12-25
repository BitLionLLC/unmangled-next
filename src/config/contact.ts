/** The contact form's choices and limits, shared by the page and the server. */
export const contact = {
  topics: ["Help with a tool", "Payment or license", "Bug report", "Something else"],
  nameChars: 100,
  emailChars: 254,
  messageChars: 5_000,
  /** Public by design. Its partner, RECAPTCHA_SECRET_KEY, stays on the server. */
  recaptchaSiteKey: process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY ?? "",
} as const;
