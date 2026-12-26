import Link from "next/link";
import { site } from "@/config/site";
import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({
  title: "Privacy: how your file stays on your device",
  description: `What ${site.name} does with your files, what it never collects, and how to check for yourself.`,
  path: "/privacy",
  card: "privacy",
});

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
        Moving between pages loads those pages, and buying or using a license sends that license, and the contact form sends what you type in it. None of the requests contain your file, its name, or the results. Column
        names are sent only if you choose to save a recipe, described below.
      </p>
      <h2>What enforces it</h2>
      <ul>
        <li>The part of the site that reads files runs separately from the page, under a browser rule that blocks it from making any network request.</li>
        <li>Pages can only connect to this site. They can’t load or contact anything from another company. The one exception is the <Link href="/about">About page</Link>, which has no file tools.</li>
        <li>Automated tests use every tool with marked files and fail if a request contains any of the marked data.</li>
      </ul>
      <h2>What isn’t here</h2>
      <ul>
        <li>No ads, analytics scripts, tracking pixels, chat widgets, or session recording.</li>
        <li>No fonts or scripts loaded from other companies on any page that opens files.</li>
        <li>No accounts, and no cookies from this site.</li>
        <li>No error reports that quote your file.</li>
      </ul>
      <h2>What the web host can see</h2>
      <p>
        Like any website, the computer that sends you these pages can see your IP address and which page you asked for. It
        can’t see what you do with your file once the page has loaded.
      </p>
      <p>
        We count page visits from our web host’s request logs. That adds no scripts or cookies to your browser, and the
        counts contain nothing about your file.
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
        Saving a recipe is your choice, and it’s the one time something about your file is sent. The recipe’s name, its
        settings, and the column and field names they use are stored with your Pro license in our database, which is run by
        Convex, so they’re there on your other devices. Your browser keeps a copy too. If you typed text
        to fill a column with, such as a country, that’s stored too. Your rows and file names aren’t part of it.
      </p>
      <p>
        Recipes are kept until you delete them, even if your subscription ends. Deleting one removes it from our database and
        from this browser. Other devices drop their copy the next time they open the recipes page with an active license.
      </p>
      <h2>If you contact us</h2>
      <p>
        The form on the <Link href="/about">About page</Link> emails us your name, email address, topic, and message, so we
        can reply. The email is kept in our mailbox, which is run by Google. The site itself doesn’t store it.
      </p>
      <p>
        That page uses Google reCAPTCHA to keep out spam. It loads only when you start the form or ask for our email
        address. Google then sees your IP address and details about your browser, and may set its own cookies, under{" "}
        <a href="https://policies.google.com/privacy" rel="noopener noreferrer">its privacy policy</a>. Leaving the page
        unloads it.
      </p>
      <h2>If you pay</h2>
      <p>
        Stripe takes the payment on its own site and handles your card and email address under its own privacy policy. This
        site stores a purchase number, a customer number from Stripe, when access ends, and a scrambled copy of your
        license key. We also get an email saying what was bought, or that a payment failed, with the amount and purchase
        number but not your name, email address, or card. None of that is connected to any file. Your license is saved in your browser so it’s there next time.
      </p>
      <p>
        If you lose your key and ask for a new one on the <Link href="/pricing">Pricing page</Link>, we ask Stripe whether the email
        address you enter has bought something here, and if so, send the key to it through Google’s mail service. The site doesn’t store the address.
      </p>
    </article>
  );
}
