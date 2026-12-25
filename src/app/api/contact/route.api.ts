import { contact } from "@/config/contact";
import { site } from "@/config/site";
import { endpoint, RequestError } from "@/server/http";
import { deliver } from "@/server/notify";
import { requireHuman } from "@/server/recaptcha";

export const POST = endpoint(
  "contact",
  ["name", "email", "topic", "message", "captcha"],
  async (body) => {
    // One line each, so nothing typed here can add a header to the email.
    const name = body.name.replace(/[\s\p{Cc}]+/gu, " ").trim();
    const email = body.email.trim();
    const message = body.message.trim();
    if (!name || name.length > contact.nameChars) throw new RequestError("Enter your name.", 422);
    if (email.length > contact.emailChars || !/^[^\s@<>(),;:"\\[\]]+@[^\s@<>(),;:"\\[\]]+\.[^\s@<>(),;:"\\[\]]+$/.test(email))
      throw new RequestError("Enter an email address we can reply to, such as name@example.com.", 422);
    if (!(contact.topics as readonly string[]).includes(body.topic)) throw new RequestError("Choose a topic.", 422);
    if (!message) throw new RequestError("Write a message.", 422);
    if (message.length > contact.messageChars) throw new RequestError(`Keep the message under ${contact.messageChars} characters.`, 422);
    await requireHuman(body.captcha);
    await deliver({
      subject: `${site.name} contact: ${body.topic}`,
      text: `From: ${name} <${email}>\nTopic: ${body.topic}\n\n${message}`,
      replyTo: { name, address: email },
    });
    return { sent: true };
  },
  24_000,
  "The contact form isn’t set up on this site yet.",
);
