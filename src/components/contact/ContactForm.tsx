"use client";

import { useState } from "react";
import { contact } from "@/config/contact";
import { call } from "@/lib/api";
import { Captcha } from "./Captcha";

const problem = (error: unknown) => (error instanceof Error ? error.message : "Something went wrong. Try again in a minute.");

export function ContactForm() {
  const [started, setStarted] = useState(false);
  const [round, setRound] = useState(0);
  const [captcha, setCaptcha] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!captcha) {
      setStarted(true);
      setError("Tick the “I’m not a robot” box, then send.");
      return;
    }
    const data = new FormData(event.currentTarget);
    const text = (name: string) => String(data.get(name) ?? "");
    setBusy(true);
    setError(null);
    try {
      await call({ path: "contact", body: { name: text("name"), email: text("email"), topic: text("topic"), message: text("message"), captcha } });
      setSentTo(text("email"));
    } catch (e) {
      setError(problem(e));
      setCaptcha("");
      setRound((n) => n + 1);
    }
    setBusy(false);
  };

  if (sentTo !== null)
    return (
      <p role="status" className="rounded-lg border border-edge bg-sheet p-5">
        <strong>Your message is sent.</strong> The reply will go to <span className="break-words">{sentTo}</span>.
      </p>
    );
  return (
    <form className="max-w-xl space-y-4" onFocus={() => setStarted(true)} onChange={() => setStarted(true)} onSubmit={(e) => void submit(e)}>
      <label className="block">
        <span className="mb-1 block font-semibold">Your name</span>
        <input name="name" required autoComplete="name" maxLength={contact.nameChars} className="field w-full" />
      </label>
      <label className="block">
        <span className="mb-1 block font-semibold">Your email address</span>
        <input name="email" type="email" required autoComplete="email" maxLength={contact.emailChars} className="field w-full" />
      </label>
      <label className="block">
        <span className="mb-1 block font-semibold">Topic</span>
        <select name="topic" className="field w-full">
          {contact.topics.map((topic) => <option key={topic}>{topic}</option>)}
        </select>
      </label>
      <label className="block">
        <span className="mb-1 block font-semibold">Message</span>
        <textarea name="message" required rows={7} maxLength={contact.messageChars} aria-describedby="message-hint" className="field w-full py-2" />
      </label>
      <p id="message-hint" className="text-quiet">
        Describe the problem without pasting private data from your file. Leave out your license key too.
      </p>
      {started && <Captcha key={round} onAnswer={setCaptcha} />}
      <button type="submit" className="btn btn-main" disabled={busy}>{busy ? "Sending…" : "Send message"}</button>
      {error && <p role="alert" className="text-was">{error}</p>}
    </form>
  );
}

/** The address isn't in the page or its scripts. The server hands it over after the robot check. */
export function EmailAddress() {
  const [asked, setAsked] = useState(false);
  const [round, setRound] = useState(0);
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);

  const reveal = async (captcha: string) => {
    if (!captcha) return;
    setError(null);
    try {
      setEmail((await call<{ email: string }>({ path: "contact/email", body: { captcha } })).email);
    } catch (e) {
      setError(problem(e));
      setRound((n) => n + 1);
    }
  };

  if (email) return <p role="status"><a href={`mailto:${email}`}>{email}</a></p>;
  return (
    <div className="space-y-3">
      {asked ? (
        <Captcha key={round} onAnswer={(answer) => void reveal(answer)} />
      ) : (
        <button type="button" className="btn btn-plain" onClick={() => setAsked(true)}>Show the email address</button>
      )}
      {error && <p role="alert" className="text-was">{error}</p>}
    </div>
  );
}
