import { endpoint } from "@/server/http";
import { OWNER } from "@/server/notify";
import { requireHuman } from "@/server/recaptcha";

/** Gives out the contact address, but only to someone who passed the robot check. */
export const POST = endpoint(
  "contact/email",
  ["captcha"],
  async ({ captcha }) => {
    await requireHuman(captcha);
    return { email: OWNER };
  },
  10_000, // A reCAPTCHA answer can be a few thousand characters.
  "The robot check isn’t set up on this site yet.",
);
