// Nitro v3 moved the Cloudflare bindings from `event.context.cloudflare` to
// `event.runtime.cloudflare` (h3 v2 / srvx). @graficos/nuxt-comments, the Better
// Auth D1 provider it registers, and `server/api/subscribe.ts` still read the
// old location through the `nitroLegacy` layer, so mirror the runtime context
// onto it until those modules migrate.
// shortcut: delete this plugin once @graficos/nuxt-comments reads event.runtime, <when its next major lands>
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('request', (event) => {
    const cloudflare =
      event.runtime?.cloudflare ??
      (event.req as unknown as { runtime?: { cloudflare?: unknown } })?.runtime
        ?.cloudflare;
    if (cloudflare && !event.context.cloudflare) {
      event.context.cloudflare =
        cloudflare as unknown as typeof event.context.cloudflare;
    }
  });
});
