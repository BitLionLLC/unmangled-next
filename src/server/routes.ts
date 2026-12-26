/** What the files in netlify/functions share: they differ only in their addresses and limits. */
type Route = (request: Request) => Promise<Response>;

/** Answers POST requests to these addresses, given without "/api/". */
export function serve(routes: Record<string, Route>) {
  return async (request: Request): Promise<Response> => {
    const name = new URL(request.url).pathname.replace(/^\/api\//, "");
    if (!Object.hasOwn(routes, name)) return new Response("Not found", { status: 404 });
    if (request.method !== "POST") return new Response("Method not allowed", { status: 405, headers: { Allow: "POST" } });
    return routes[name](request);
  };
}
