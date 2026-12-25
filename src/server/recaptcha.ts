import { recaptchaSecret, SetupError } from "./env";
import { RequestError } from "./http";

/** Codes that mean the visitor's answer is no good, as opposed to a wrong setting. */
const VISITOR = ["missing-input-response", "invalid-input-response", "timeout-or-duplicate"];

/**
 * Asks Google whether a reCAPTCHA answer is real. Each answer works once, for two minutes.
 * The visitor's IP address is optional, so it isn't sent.
 */
export async function requireHuman(answer: string): Promise<void> {
  const secret = recaptchaSecret();
  if (!answer) throw new RequestError("Tick the “I’m not a robot” box first.", 422);
  const response = await fetch("https://www.google.com/recaptcha/api/siteverify", {
    method: "POST",
    body: new URLSearchParams({ secret, response: answer }),
    signal: AbortSignal.timeout(5_000),
  });
  if (!response.ok) throw new Error("reCAPTCHA didn't answer");
  const result = (await response.json()) as { success?: boolean; "error-codes"?: string[] };
  if (result.success === true) return;
  const wrongSetting = result["error-codes"]?.find((code) => !VISITOR.includes(code));
  if (wrongSetting) throw new SetupError(`reCAPTCHA refused the request: ${wrongSetting}`);
  throw new RequestError("The robot check expired. Tick the box again.", 422);
}
