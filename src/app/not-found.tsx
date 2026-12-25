import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <div className="article">
      <h1 className="text-3xl">This page doesn’t exist</h1>
      <p>The address may have changed. <Link href="/#tools">See all the tools</Link>.</p>
    </div>
  );
}
