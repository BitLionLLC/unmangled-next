"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { type ToolId, toolPath } from "@/config/tools";
import { ApiError } from "@/lib/api";
import { claim, useLicense } from "@/lib/license";
import { savedTool } from "@/lib/work";
import { LicenseKey, when } from "./LicensePanel";

type State = { step: "working" } | { step: "waiting" } | { step: "done"; tool: ToolId | null } | { step: "failed"; message: string };

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

export function CheckoutDone() {
  const [state, setState] = useState<State>({ step: "working" });
  const license = useLicense();

  const confirm = useCallback(async () => {
    const session = new URLSearchParams(window.location.search).get("session_id");
    if (!session) return setState(license ? { step: "done", tool: savedTool() } : { step: "failed", message: "This page only works right after checkout." });
    setState({ step: "working" });
    for (let attempt = 0; attempt < 10; attempt++) {
      try {
        await claim(session);
        // Take the session out of the address bar and history once it has done its job.
        window.history.replaceState(null, "", window.location.pathname);
        return setState({ step: "done", tool: savedTool() });
      } catch (error) {
        const pending = error instanceof ApiError && error.status === 409;
        if (!pending) return setState({ step: "failed", message: error instanceof Error ? error.message : "Something went wrong." });
        await pause(3000);
      }
    }
    setState({ step: "waiting" });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once per visit, not on license changes
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => void confirm());
    return () => clearTimeout(timer);
  }, [confirm]);

  if (state.step === "working")
    return (
      <>
        <h1 className="text-3xl">Confirming your payment…</h1>
        <p role="status" className="mt-3">This usually takes a few seconds.</p>
      </>
    );
  if (state.step === "waiting" || state.step === "failed")
    return (
      <>
        <h1 className="text-3xl">{state.step === "waiting" ? "Your payment is still processing" : "We couldn’t confirm the payment"}</h1>
        <p role="alert" className="mt-3 mb-5 max-w-[60ch]">
          {state.step === "waiting" ? "Some payment methods take longer. You can check again, or reopen this page later." : state.message}
        </p>
        <button type="button" className="btn btn-main" onClick={() => void confirm()}>Check again</button>
      </>
    );
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl">{license?.plan === "pro" ? "Pro is active" : "Your pass is active"}</h1>
        {license && (
          <p role="status" className="mt-3 max-w-[60ch]">
            {license.plan === "pass" ? `Until ${when(license.expiresAt)}, downloads have no row limit and you can fix several files at once. It won’t renew.` : "Downloads have no row limit, you can fix several files at once, and you can save recipes. You can cancel at any time from the Pricing page."}
          </p>
        )}
      </div>
      {license?.key && (
        <div>
          <h2 className="mb-2 text-xl">Your license key</h2>
          <p className="mb-3 max-w-[60ch]">Save this if you want to use another device. We only keep a scrambled copy, so we can’t show it to you again. If you lose it, the Pricing page can email you a new one.</p>
          <LicenseKey value={license.key} />
        </div>
      )}
      {state.tool ? (
        <Link href={toolPath(state.tool)} className="btn btn-main">Continue with your file</Link>
      ) : (
        <p className="max-w-[60ch]">
          If your file is open in another tab, go back to it. The download is unlocked there. Otherwise, <Link href="/#tools">choose a tool</Link>.
        </p>
      )}
    </div>
  );
}
