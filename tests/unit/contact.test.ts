import { createTransport } from "nodemailer";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { POST as reveal } from "@/app/api/contact/email/route.api";
import { POST as send } from "@/app/api/contact/route.api";
import { contact } from "@/config/contact";

vi.mock("nodemailer", () => ({ createTransport: vi.fn() }));
const sendMail = vi.fn();
const google = vi.fn<typeof fetch>();
const log = vi.spyOn(console, "error").mockImplementation(() => {});

beforeEach(() => {
  sendMail.mockReset();
  log.mockClear();
  vi.mocked(createTransport).mockReset().mockReturnValue({ sendMail } as never);
  google.mockReset().mockImplementation(async () => Response.json({ success: true }));
  vi.stubGlobal("fetch", google);
  for (const [name, value] of Object.entries({ SMTP_USER: "sender@site.test", SMTP_PASS: "smtp-password", RECAPTCHA_SECRET_KEY: "captcha-secret" }))
    vi.stubEnv(name, value);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const good = { name: "Ada Lovelace", email: "ada@example.com", topic: "Bug report", message: "It broke.\nTwice.", captcha: "answer" };
async function post(route: (request: Request) => Promise<Response>, body: unknown, origin = "https://site.test") {
  const response = await route(new Request("https://site.test/api", { method: "POST", body: JSON.stringify(body), headers: { origin, host: "site.test" } }));
  expect([403, 404]).not.toContain(response.status);
  return { status: response.status, body: await response.json() };
}

it("emails the owner, with the visitor as the reply address", async () => {
  expect(await post(send, good)).toEqual({ status: 200, body: { sent: true } });
  expect(sendMail).toHaveBeenCalledOnce();
  expect(sendMail.mock.calls[0][0]).toEqual({
    from: { name: "Unmangled", address: "sender@site.test" },
    to: "grant@thebitlion.com",
    replyTo: { name: "Ada Lovelace", address: "ada@example.com" },
    subject: "Unmangled contact: Bug report",
    text: "From: Ada Lovelace <ada@example.com>\nTopic: Bug report\n\nIt broke.\nTwice.",
  });
  const [url, init] = google.mock.calls[0];
  expect(url).toBe("https://www.google.com/recaptcha/api/siteverify");
  expect(String(init?.body)).toBe("secret=captcha-secret&response=answer");
});

it("accepts the longest message, and flattens a name with line breaks", async () => {
  expect((await post(send, { ...good, message: "é\"".repeat(contact.messageChars / 2), captcha: "x".repeat(4_000) })).status).toBe(200);
  await post(send, { ...good, name: "Ada\r\nBcc: all@example.com" });
  expect(sendMail.mock.calls[1][0].replyTo.name).toBe("Ada Bcc: all@example.com");
});

it("refuses bad fields before asking Google", async () => {
  const bad = [
    { name: " " }, { name: "a".repeat(101) }, { email: "ada" }, { email: "a@example.com, b@example.com" }, { email: "a@example.com\nBcc: b@example.com" },
    { topic: "Spam" }, { message: " " }, { message: "a".repeat(contact.messageChars + 1) },
  ];
  for (const change of bad) expect((await post(send, { ...good, ...change })).status, JSON.stringify(change).slice(0, 60)).toBe(422);
  expect((await post(send, { ...good, extra: "x" })).status).toBe(400);
  expect((await post(send, good, "https://evil.test")).status).toBe(400);
  expect(google).not.toHaveBeenCalled();
  expect(sendMail).not.toHaveBeenCalled();
});

it("gives nothing away without a passed robot check", async () => {
  google.mockImplementation(async () => Response.json({ success: false, "error-codes": ["timeout-or-duplicate"] }));
  for (const captcha of ["", "used"]) {
    expect((await post(send, { ...good, captcha })).status).toBe(422);
    const { status, body } = await post(reveal, { captcha });
    expect(status).toBe(422);
    expect(JSON.stringify(body)).not.toContain("@");
  }
  google.mockRejectedValue(new Error("offline"));
  expect((await post(reveal, { captcha: "x" })).status).toBe(502);
  expect(sendMail).not.toHaveBeenCalled();
});

it("shows the address after the robot check", async () => {
  expect(await post(reveal, { captcha: "answer" })).toEqual({ status: 200, body: { email: "grant@thebitlion.com" } });
});

it("tells the visitor when a message wasn't sent, and logs no personal data", async () => {
  sendMail.mockRejectedValue(Object.assign(new Error("535 ada@example.com smtp-password"), { code: "EAUTH" }));
  expect((await post(send, good)).status).toBe(502);
  google.mockImplementation(async () => Response.json({ success: false, "error-codes": ["invalid-input-secret"] }));
  expect(await post(send, good)).toMatchObject({ status: 503, body: { error: expect.stringMatching(/contact form isn’t set up/) } });
  vi.stubEnv("RECAPTCHA_SECRET_KEY", "");
  expect((await post(reveal, { captcha: "x" })).status).toBe(503);
  expect(log.mock.calls).toEqual([
    ["[contact]", "Error EAUTH"],
    ["[contact]", "reCAPTCHA refused the request: invalid-input-secret"],
    ["[contact/email]", "RECAPTCHA_SECRET_KEY is not set"],
  ]);
});
