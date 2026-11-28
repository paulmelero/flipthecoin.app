import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

// Nitro v3 moved the Cloudflare bindings from `event.context.cloudflare` to
// `event.runtime.cloudflare` (h3 v2 / srvx). @graficos/nuxt-comments, the Better
// Auth D1 provider it registers, and `server/api/subscribe.ts` read the old
// location, so this plugin keeps it populated:
// - production (cloudflare_module preset): mirror the runtime context;
// - development (Node preset, see nuxt.config.ts): emulate the bindings with
//   wrangler's local platform proxy, sharing `.wrangler/state/v3` with cf:preview.
// shortcut: delete the mirror half once @graficos/nuxt-comments reads event.runtime, <when its next major lands>
export default defineNitroPlugin((nitroApp) => {
  const wrangler = import.meta.dev ? findWranglerConfig() : undefined;

  const devBindings = wrangler
    ? (async () => {
        const { getPlatformProxy } = await import('wrangler');
        return getPlatformProxy({
          configPath: wrangler,
          persist: { path: join(dirname(wrangler), '.wrangler/state/v3') },
        });
      })().catch((error) => {
        // Keep dev usable without bindings rather than 500ing every request.
        console.error('[cloudflare-context] dev bindings unavailable:', error);
        return undefined;
      })
    : undefined;

  nitroApp.hooks.hook('request', async (event) => {
    if (event.context.cloudflare) return;

    const cloudflare =
      event.runtime?.cloudflare ??
      (event.req as unknown as { runtime?: { cloudflare?: unknown } })?.runtime
        ?.cloudflare;
    if (cloudflare) {
      event.context.cloudflare =
        cloudflare as unknown as typeof event.context.cloudflare;
      return;
    }

    if (devBindings) {
      const proxy = await devBindings;
      if (!proxy) return;
      event.context.cf = proxy.cf as unknown as typeof event.context.cf;
      event.context.cloudflare = {
        request: event.req as unknown as Request,
        env: proxy.env as unknown as typeof event.context.cloudflare.env,
        context: proxy.ctx as unknown as ExecutionContext,
      };
    }
  });

  if (devBindings) {
    nitroApp.hooks.hook('close', async () => {
      (await devBindings)?.dispose();
    });
  }
});

function findWranglerConfig(): string | undefined {
  let dir = process.cwd();
  for (;;) {
    for (const file of ['wrangler.toml', 'wrangler.jsonc', 'wrangler.json']) {
      const path = join(dir, file);
      if (existsSync(path)) return path;
    }
    const parent = dirname(dir);
    if (parent === dir) return;
    dir = parent;
  }
}
