import Link from "next/link";
import { BuyButton } from "@/components/license/BuyButton";
import { LicensePanel } from "@/components/license/LicensePanel";
import { limits, site } from "@/config/site";
import { formatCount } from "@/lib/format";
import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({
  title: `Pricing: free checks, a $${site.pass.priceUsd} pass, or Pro`,
  description: `Checking and previewing are free. A ${site.pass.hours}-hour pass is $${site.pass.priceUsd}, and Pro is $${site.pro.priceUsd} per month.`,
  path: "/pricing",
  card: "pricing",
});

export default function Page() {
  return (
    <>
      <h1 className="text-3xl sm:text-4xl">Pay only for bigger jobs</h1>
      <p className="mt-3 max-w-[60ch] text-lg text-quiet">
        Checking a file and previewing the fix are free at any size, with no account. So are downloads up to{" "}
        {formatCount(site.freeRows)} rows. Fixing JSON and decoding Base64 never need a pass.
      </p>
      <div className="mt-8 divide-y divide-rule rounded-lg border border-edge bg-sheet">
        <section className="flex flex-wrap items-center justify-between gap-5 p-5 sm:p-6">
          <div className="max-w-[52ch]">
            <h2 className="text-xl">{site.pass.hours}-hour pass: ${site.pass.priceUsd}</h2>
            <p className="mt-1">
              For {site.pass.hours} hours from payment, downloads have no row limit in any tool, and you can fix up to{" "}
              {limits.batchFiles} files at once with the same settings. You pay once, and it doesn’t renew.
            </p>
          </div>
          <BuyButton plan="pass" from="/pricing">Buy a pass for ${site.pass.priceUsd}</BuyButton>
        </section>
        <section className="flex flex-wrap items-center justify-between gap-5 p-5 sm:p-6">
          <div className="max-w-[52ch]">
            <h2 className="text-xl">Pro: ${site.pro.priceUsd} per month</h2>
            <p className="mt-1">
              Everything in the pass, for as long as you subscribe, plus <Link href="/recipes">saved recipes</Link>: keep a
              series of steps, such as “remove duplicates by SKU, fix the dates, split at 5,000 rows”, and run it on new
              files. It renews every month until you cancel, which you can do here at any time. You keep access until the
              end of the month you paid for.
            </p>
          </div>
          <BuyButton plan="pro" from="/pricing" main={false}>Subscribe for ${site.pro.priceUsd} per month</BuyButton>
        </section>
      </div>
      <h2 className="mt-12 mb-4 text-2xl">Your license</h2>
      <LicensePanel />
    </>
  );
}
