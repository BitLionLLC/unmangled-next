import type { Metadata } from "next";
import { CheckoutDone } from "@/components/license/CheckoutDone";

export const metadata: Metadata = { title: "Checkout", robots: { index: false } };

export default function Page() {
  return <CheckoutDone />;
}
