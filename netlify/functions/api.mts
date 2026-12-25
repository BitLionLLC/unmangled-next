import { POST as checkout } from "../../src/app/api/checkout/route.api";
import { POST as activate } from "../../src/app/api/license/activate/route.api";
import { POST as claim } from "../../src/app/api/license/claim/route.api";
import { POST as refresh } from "../../src/app/api/license/refresh/route.api";
import { POST as portal } from "../../src/app/api/portal/route.api";
import { POST as webhook } from "../../src/app/api/stripe-webhook/route.api";

const routes: Record<string, (request: Request) => Promise<Response>> = {
  "/api/checkout": checkout,
  "/api/license/activate": activate,
  "/api/license/claim": claim,
  "/api/license/refresh": refresh,
  "/api/portal": portal,
  "/api/stripe-webhook": webhook,
};

export default async function api(request: Request) {
  const { pathname } = new URL(request.url);
  if (!Object.hasOwn(routes, pathname)) return new Response("Not found", { status: 404 });
  if (request.method !== "POST") return new Response("Method not allowed", { status: 405, headers: { Allow: "POST" } });
  return routes[pathname](request);
}

export const config = { path: "/api/*" };
