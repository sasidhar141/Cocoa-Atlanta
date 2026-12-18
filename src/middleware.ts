import { defineMiddleware } from "astro:middleware";

/**
 * Every page is prerendered, so nothing on the site needs Astro's on-demand image endpoint
 * (`/_image`). Left open on the Node server it lets anyone make the server re-encode any built
 * image at any size and format: one request for the full background costs tens of seconds of CPU.
 * So it's closed in production. `npm run dev` still serves images through it, so this only applies
 * to the built server. Matching the route (not the raw path) also covers `/_image/…` variants.
 */
export const onRequest = defineMiddleware((context, next) => {
  if (import.meta.env.PROD && context.routePattern === "/_image") {
    return new Response("Not found", { status: 404 });
  }
  return next();
});
