"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { contact } from "@/config/contact";
import { call } from "@/lib/api";
import { activate, forgetLicense, type LicenseView, useLicense } from "@/lib/license";

const problem = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong. Try again in a minute.");

export const when = (time: number) =>
  new Date(time).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export function LicenseKey({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <p className="flex flex-wrap items-center gap-3">
      <code className="rounded-md border border-rule bg-page px-3 py-2 font-mono break-all">{value}</code>
      <button type="button" className="btn btn-plain" onClick={() => void navigator.clipboard.writeText(value).then(() => setCopied(true), () => {})}>
        {copied ? "Copied" : "Copy key"}
      </button>
    </p>
  );
}

/** Shows the license on this device, or a place to enter one. */
export function LicensePanel() {
  const license = useLicense();
  return (
    <div className="space-y-8">
      <EmailedLink />
      {license ? <Current license={license} /> : <EnterKey />}
      {!license?.active && <Recover />}
    </div>
  );
}

const openPortal = async (token: string) => window.location.assign((await call<{ url: string }>({ path: "portal", body: { token } })).url);

const MARK = "#manage=";

/** Opens Stripe's page for someone who followed the link in our email. */
function EmailedLink() {
  const [state, setState] = useState<{ error?: string } | null>(null);
  useEffect(() => {
    const open = () => {
      const { hash, pathname } = window.location;
      if (!hash.startsWith(MARK)) return;
      // Take the token out of the address bar and history.
      window.history.replaceState(null, "", pathname);
      setState({});
      openPortal(hash.slice(MARK.length)).catch((e) => setState({ error: problem(e) }));
    };
    const timer = setTimeout(open);
    window.addEventListener("hashchange", open);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("hashchange", open);
    };
  }, []);
  if (!state) return null;
  return state.error ? <p role="alert" className="text-was">{state.error}</p> : <p role="status">Opening your subscription…</p>;
}

/** For buyers who lost their key, and subscribers who can't reach "Manage subscription". */
function Recover() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const email = String(new FormData(event.currentTarget).get("email") ?? "");
    setBusy(true);
    setError(null);
    try {
      await call({ path: "license/recover", body: { email } });
      setSent(true);
    } catch (e) {
      setError(problem(e));
    }
    setBusy(false);
  };
  return (
    <section>
      <h3 className="text-xl">Lost your key, or want to cancel?</h3>
      {sent ? (
        <p role="status" className="mt-2 max-w-[60ch]">
          If that address has an active pass or a Pro subscription, an email is on its way with a new key. For Pro, it also has a link
          for canceling. Check your spam folder if it isn’t there in a few minutes. You can ask again after 10 minutes.
        </p>
      ) : (
        <form onSubmit={(e) => void submit(e)} className="mt-2">
          <p className="mb-3 max-w-[60ch]">
            Enter the email address you used at checkout. We’ll send a new key there, and for Pro, a link to change or cancel your subscription.
          </p>
          <label>
            <span className="mb-1 block font-semibold">Email address</span>
            <input name="email" type="email" required autoComplete="email" maxLength={contact.emailChars} aria-describedby={error ? "recover-error" : undefined} className="field w-full max-w-md" />
          </label>
          <button type="submit" className="btn btn-plain mt-3" disabled={busy}>{busy ? "Sending…" : "Email me"}</button>
          {error && <p id="recover-error" role="alert" className="mt-2 text-was">{error}</p>}
        </form>
      )}
    </section>
  );
}

function Current({ license }: { license: LicenseView }) {
  const [error, setError] = useState<string | null>(null);
  const manage = async () => {
    setError(null);
    try {
      await openPortal(license.token);
    } catch (e) {
      setError(problem(e));
    }
  };
  const pass = license.plan === "pass";
  return (
    <div className="space-y-4" data-testid="license">
      {license.active ? (
        <p>
          <strong>{pass ? `Your pass is active until ${when(license.expiresAt)}.` : "Pro is active on this device."}</strong>{" "}
          Downloads have no row limit, and you can fix several files at once.{!pass && <> You can also save steps as <Link href="/recipes">recipes</Link>.</>}
        </p>
      ) : (
        <p className="text-was">
          {license.problem ?? (pass ? `Your pass ended ${when(license.expiresAt)}.` : "Connect to the internet to renew your Pro license.")}
        </p>
      )}
      {license.key && (
        <div>
          <p className="mb-2">To use it on another device, enter this key there. If you lose it, we can email you a new one.</p>
          <LicenseKey value={license.key} />
        </div>
      )}
      <div className="flex flex-wrap gap-3">
        {!pass && (
          <button type="button" className="btn btn-plain" onClick={() => void manage()}>
            Manage subscription
          </button>
        )}
        <button type="button" className="btn btn-plain" onClick={forgetLicense}>
          Remove from this device
        </button>
      </div>
      {error && <p role="alert" className="text-was">{error}</p>}
    </div>
  );
}

function EnterKey() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const key = String(new FormData(event.currentTarget).get("key") ?? "");
    setBusy(true);
    setError(null);
    try {
      await activate(key);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong. Try again in a minute.");
    }
    setBusy(false);
  };
  return (
    <form onSubmit={(e) => void submit(e)}>
      <label>
        <span className="mb-1 block font-semibold">License key</span>
        <input
          name="key"
          required
          autoComplete="off"
          spellCheck={false}
          placeholder="XXXXX-XXXXX-XXXXX-XXXXX-XXXXX"
          aria-describedby={error ? "key-error" : undefined}
          className="field w-full max-w-md font-mono"
        />
      </label>
      <button type="submit" className="btn btn-plain mt-3" disabled={busy}>
        {busy ? "Checking…" : "Use this key"}
      </button>
      {error && <p id="key-error" role="alert" className="mt-2 text-was">{error}</p>}
    </form>
  );
}
