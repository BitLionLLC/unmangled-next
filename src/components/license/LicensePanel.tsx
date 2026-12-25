"use client";

import Link from "next/link";
import { useState } from "react";
import { call } from "@/lib/api";
import { activate, forgetLicense, type LicenseView, useLicense } from "@/lib/license";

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
  return license ? <Current license={license} /> : <EnterKey />;
}

function Current({ license }: { license: LicenseView }) {
  const [error, setError] = useState<string | null>(null);
  const manage = async () => {
    setError(null);
    try {
      window.location.assign((await call<{ url: string }>({ path: "portal", body: { token: license.token } })).url);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong. Try again in a minute.");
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
          <p className="mb-2">To use it on another device, enter this key there. We can’t look it up for you later, so keep a copy.</p>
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
