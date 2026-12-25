import type { Metadata } from "next";
import { site } from "@/config/site";

export const metadata: Metadata = {
  title: "Privacy: how your file stays on your device",
  description: `What ${site.name} does with your files, what it never collects, and how to check for yourself.`,
  alternates: { canonical: "/privacy" },
};

export default function Page() {
  return (
    <article className="article">
      <h1 className="text-3xl sm:text-4xl">Your file stays on your device</h1>
      <p className="text-lg">
        {site.name} has no upload step. Your browser reads the file, finds the problem, and writes the new copy.
      </p>
      <h2>Check it yourself</h2>
      <ol>
        <li>Open a tool page and wait for it to load.</li>
        <li>Turn off your Wi-Fi or unplug your network cable.</li>
        <li>Drop in a file, preview the fix, and download it. It all still works.</li>
      </ol>
      <p>
        You can also open your browser’s developer tools, choose <strong>Network</strong>, and watch while you use a tool.
        Moving between pages loads those pages, and buying or using a license sends that license. None of the requests contain your file, its name, its column names, or the
        results.
      </p>
      <h2>What enforces it</h2>
      <ul>
        <li>The part of the site that reads files runs separately from the page, under a browser rule that blocks it from making any network request.</li>
        <li>Pages can only connect to this site. They can’t load or contact anything from another company.</li>
        <li>Automated tests use every tool with marked files and fail if a request contains any of the marked data.</li>
      </ul>
      <h2>What isn’t here</h2>
      <ul>
        <li>No ads, analytics, tracking pixels, chat widgets, or session recording.</li>
        <li>No fonts or scripts loaded from other companies.</li>
        <li>No accounts, and no cookies.</li>
        <li>No error reports that quote your file.</li>
      </ul>
      <h2>What the web host can see</h2>
      <p>
        Like any website, the computer that sends you these pages can see your IP address and which page you asked for. It
        can’t see what you do with your file once the page has loaded.
      </p>
      <h2>When your file is forgotten</h2>
      <p>
        Your file is held in this tab’s memory while you work. Closing or reloading the tab clears it. Files you download
        are yours, in your own downloads folder.
      </p>
      <p>
        There’s one exception. If you go to checkout with a file open, it’s saved in this browser so you can pick up where
        you left off. It’s deleted once you download the full result. Otherwise, it’s deleted the first time you visit
        after 24 hours. <strong>Clear my data</strong>, at the bottom of every page, deletes it right away.
      </p>
      <h2>Saved recipes</h2>
      <p>
        If you save a recipe, its settings and the column names they use are kept in this browser until you delete it. Your
        rows and file names aren’t part of it, and it’s never sent anywhere.
      </p>
      <h2>If you pay</h2>
      <p>
        Stripe takes the payment on its own site and handles your card and email address under its own privacy policy. This
        site stores a purchase number, a customer number from Stripe, when access ends, and a scrambled copy of your
        license key. None of that is connected to any file. Your license is saved in your browser so it’s there next time.
      </p>
    </article>
  );
}
