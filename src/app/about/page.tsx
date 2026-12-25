import Link from "next/link";
import { ContactForm, EmailAddress } from "@/components/contact/ContactForm";
import { contact } from "@/config/contact";
import { site } from "@/config/site";
import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({
  title: "About and contact",
  description: `Who makes ${site.name}, and how to get help: write to the developer about a tool, a payment, a license, or a bug.`,
  path: "/about",
  card: "about",
});

export default function Page() {
  return (
    <>
      <article className="article">
        <h1 className="text-3xl sm:text-4xl">About {site.name}</h1>
        <p className="text-lg">
          {site.name} fixes broken data files in your browser, without uploading them. It’s developed by{" "}
          <strong>{site.developer.name}</strong>, {site.developer.role} of <a href={site.owner.url}>{site.owner.name}</a>.
        </p>
        <p>
          <Link href="/privacy">How your file stays on your device</Link> explains what the site can and can’t see.
        </p>
      </article>
      <section aria-labelledby="contact" className="mt-12">
        <h2 id="contact" className="text-2xl">Contact and support</h2>
        <p className="mt-3 mb-6 max-w-[60ch]">
          Have a question, a problem with a tool, or trouble with a payment? Your message goes straight to the developer.
        </p>
        {contact.recaptchaSiteKey ? (
          <>
            <noscript><p className="mb-4">The form needs JavaScript.</p></noscript>
            <ContactForm />
            <h3 className="mt-10 mb-3 text-lg">Prefer your own email app?</h3>
            <EmailAddress />
            <p className="mt-10 max-w-[60ch] text-quiet">
              To keep out spam, this page uses Google reCAPTCHA. It loads from Google only when you start the form or ask
              for the email address, and never on a page where you open a file. Google’s{" "}
              <a href="https://policies.google.com/privacy" rel="noopener noreferrer">Privacy Policy</a> and{" "}
              <a href="https://policies.google.com/terms" rel="noopener noreferrer">Terms of Service</a> apply to it.
            </p>
          </>
        ) : (
          <p>The contact form isn’t set up yet.</p>
        )}
      </section>
    </>
  );
}
