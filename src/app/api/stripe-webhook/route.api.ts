import type Stripe from "stripe";
import { handleEvent } from "@/server/entitlements";
import { stripe, webhookSecret } from "@/server/env";
import { report } from "@/server/http";
import { store } from "@/server/store";

export async function POST(request: Request) {
  let event: Stripe.Event;
  try {
    const client = stripe();
    const secret = webhookSecret();
    const signature = request.headers.get("stripe-signature") ?? "";
    const body = await request.text();
    try {
      event = client.webhooks.constructEvent(body, signature, secret);
    } catch {
      return new Response("Bad signature", { status: 400 });
    }
    return Response.json({ result: await handleEvent(client, store(), event) });
  } catch (error) {
    report("stripe-webhook", error);
    // Any error status makes Stripe send the event again later.
    return new Response("Try again later", { status: 500 });
  }
}
