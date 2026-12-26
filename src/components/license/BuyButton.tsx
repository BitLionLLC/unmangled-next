"use client";

import { type ReactNode, useState } from "react";
import { site } from "@/config/site";
import { call } from "@/lib/api";
import { formatBytes } from "@/lib/format";
import { proLicense, useLicense } from "@/lib/license";
import { type SavedWork, saveWork, TooLargeToSave, workSize } from "@/lib/work";

const open = async (plan: "pass" | "pro", from: string) =>
  (await call<{ url: string }>({ path: "checkout", body: { plan, from, token: plan === "pro" ? (proLicense()?.token ?? "") : "" } })).url;

/** Saves any open work, then goes to Stripe. If the work can't be saved, offers a new tab instead. */
export function BuyButton({
  plan,
  from,
  work,
  children,
  main = true,
}: {
  plan: "pass" | "pro";
  from: string;
  work?: SavedWork;
  children: ReactNode;
  main?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [newTab, setNewTab] = useState<string | null>(null);

  if (!site.checkoutReady)
    return (
      <p className="max-w-[60ch] border-l-4 border-care bg-care-bg px-3 py-2 text-care">
        Checkout isn’t connected yet, so no payment can be taken.
      </p>
    );

  const buy = async () => {
    setBusy(true);
    setError(null);
    try {
      let saved = true;
      if (work)
        await saveWork(work).catch((e) => {
          if (!(e instanceof TooLargeToSave)) throw e;
          saved = false;
        });
      const url = await open(plan, from);
      if (saved) window.location.assign(url);
      else setNewTab(url);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong. Try again in a minute.");
    }
    setBusy(false);
  };

  if (newTab && work)
    return (
      <div role="alert" className="max-w-[60ch] border-l-4 border-care bg-care-bg px-4 py-3 text-care">
        <p>
          <strong>Keep this tab open.</strong> Your work ({formatBytes(workSize(work))}) is too large to save in this
          browser during checkout. Pay in a new tab, then come back here. The download unlocks by itself.
        </p>
        <a href={newTab} target="_blank" rel="noopener noreferrer" className="btn btn-main mt-3">
          Open checkout in a new tab
        </a>
      </div>
    );
  return (
    <div>
      <button type="button" className={`btn ${main ? "btn-main" : "btn-plain"}`} disabled={busy} onClick={() => void buy()}>
        {busy ? "Opening checkout…" : children}
      </button>
      {error && <p role="alert" className="mt-2 max-w-[60ch] text-was">{error}</p>}
    </div>
  );
}

/** A plan's button on the pricing page. A subscriber has nothing left to buy. */
export function PlanButton({ plan, children, main }: { plan: "pass" | "pro"; children: ReactNode; main?: boolean }) {
  const license = useLicense();
  if (license?.active && license.plan === "pro")
    return <p className="font-semibold text-now">{plan === "pro" ? <>You have Pro. <a href="#license">Manage it</a></> : "Included in your Pro"}</p>;
  return <BuyButton plan={plan} from="/pricing" main={main}>{children}</BuyButton>;
}
