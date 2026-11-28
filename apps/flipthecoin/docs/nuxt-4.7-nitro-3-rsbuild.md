# Nuxt 4.7, Nitro 3 and Rsbuild

Migration notes for `flipthecoin.app`, following the graficos.net migration
(paulmelero/graficos.net#141).

## Versions

- Nuxt `4.7.0`, `@nuxt/kit` `4.7.0`, `@nuxt/rsbuild-builder` `4.7.0` with `builder: 'rsbuild'`
- Nitro `3.0.261103-rc` (the RC; Nuxt builds with it because `nitro` is in `package.json`)
- Vue `3.5.46`
- `@nuxt/content` `3.17.0`
- `@nuxt/fonts` `1.2.1`
- `@nuxtjs/color-mode` `4.1.0`
- `@nuxtjs/better-auth` stays at `0.3.3` (see below), `@graficos/nuxt-comments` at `0.5.2`
- `nuxt-i18n-micro` stays at `3.28.5` (pinned in `pnpm-workspace.yaml`)

## What changed

- `builder: 'rsbuild'`; the whole `vite` config block is gone (Rsbuild does not read it).
- `nitro.preset` is `cloudflare_module` in production builds only; see "Dev server" below.
- `nitro.devStorage` → `nitro.$development.kv` (Nitro v3 renamed storage mounts to `kv`,
  scoped under `$development`/`$prerender`).
- `experimental.staticRoutes: true` (routes are fixed at build time here).
- `nitro-cloudflare-dev` (module) is removed: Nitro 3 has its own dev emulation.
- `vite-svg-loader` is removed. The three `@brand/*.svg?component` imports became plain Vue
  components (`app/components/Icons/{Chrome,Firefox}.vue`, inline SVG in `Brand/Mark.vue`),
  like the `nuxt-svgo` migration on graficos.net. The `@brand` alias is gone with them.
- `nitroLegacy` stays **on** (the default): `@graficos/nuxt-comments` and the Better Auth D1
  provider still import from `h3`/`#imports`, so the compat layer must stay until they migrate.

## New workarounds (graficos.net playbook)

- **`pnpm-workspace.yaml`: `publicHoistPattern: ['*']`.** pnpm 11 ignores `.npmrc` for its
  settings; without the public hoist, Rspack cannot resolve Nuxt's own dependencies
  (`ofetch`, `defu`, …) from its virtual modules. This is what graficos.net does with
  `public-hoist-pattern[]=*` in `.npmrc` under pnpm 9.
- **`hooks.ready` content template patch**: Rsbuild parses `@nuxt/content`'s virtual
  `components.ts` as JavaScript, so the hook strips its `: string[]` annotations and
  resolves its relative import paths to absolute ones.
- **`nitroV3Compat` inline module** (`nitro:config` hook):
  - moves `@nuxtjs/color-mode`'s Nitro v2 `externals.inline` to `noExternals`;
  - aliases `#content/local-adapter` to `server/content-local-adapter.stub.ts` when the
    preset is Cloudflare: the worker uses D1, prerendering still needs local SQLite.
- **`server/sqlite3-wasm.cjs`** dev alias for the client-only SQLite wasm import.
- **`server/plugins/cloudflare-context.ts`**: Nitro v3 moved the Cloudflare bindings from
  `event.context.cloudflare` to `event.runtime.cloudflare` (h3 v2/srvx). The plugin mirrors
  them back onto `event.context.cloudflare` — `@graficos/nuxt-comments`, the Better Auth D1
  provider and `server/api/subscribe.ts` all still read the old location.
- **`.env` is now required for `pnpm dev`** (`NUXT_BETTER_AUTH_SECRET`, `NUXT_APP_SECRET`):
  better-auth derives a secret with crypto at startup when none is set, which workerd
  forbids at global scope.

## Dev server runs on the Node preset

Nitro v3 RC cannot boot this app's dev server inside workerd:

- default (rolldown): `Disallowed operation called within global scope … crypto_random`
  in the entry load — something in the dev bundle calls `crypto.randomBytes` at global scope
  (not reproduced in the production bundle, which runs fine in workerd via `wrangler dev`).
- `NITRO_BUILDER=rollup`: OOMs the default heap, then crashes with
  `Cannot read properties of undefined (reading 'extend')` in Vue's CJS build.

So `nitro.preset` is `cloudflare_module` only when `NODE_ENV=production`, like graficos.net.
Consequences for `pnpm dev` (Node preset):

- content, pages and the glossary API work (content uses local SQLite in dev);
- **Cloudflare bindings are absent**: comments and auth return 500 (the module throws
  "D1 binding DB not found") and the newsletter KV write is a no-op (`subscribe.ts` reads
  `event.context.cloudflare?.env?.…`);
- use `pnpm cf:preview` (wrangler dev on the built `.output`) for full-fidelity local
  testing of comments/auth/KV — verified 200s there for `/`, get-session, comments,
  subscribe and the glossary API.

## Better Auth stays at 0.3.3

`@graficos/nuxt-comments@0.5.2` overrides the `#auth/database` template, which exports only
`createDatabase`/`db`. `@nuxtjs/better-auth` ≥ 0.3.4 (0.3.14 at latest check) imports
`isRequestScopedDatabase` from it and fails prerender with a rolldown MISSING_EXPORT error.
Pinned exact (`0.3.3`, and in `.nuxtrc` setups) until the comments module ships a template
for newer better-auth.

## Pre-existing issues fixed by this migration

- `/sitemap.xml` never prerendered: `nuxt-i18n-micro`'s `prerender:routes` hook deletes every
  path its `isInternalPath` filter treats as "internal" (`/^\/sitemap.*\.xml$/`, `/robots.txt`,
  favicon, `*.xml|txt|ico|json|js|css|…`) from the prerender seed set — so the
  `'/sitemap.xml': { prerender: true }` route rule never took effect and the sitemap was
  SSR'd from D1 on every hit. The `nitroV3Compat` inline module (last in `modules`, so its
  hook runs after the i18n module's) re-adds `/sitemap.xml` to the seeds; `/robots.txt` is a
  static public file and needs nothing. Verified: 205 prerendered routes (was 204), the
  sitemap ships as a 49 KB static `application/xml` file in `.output/public/`, and
  `wrangler dev` serves it with 200 without touching D1.
- `wrangler.toml` `main` triggers a harmless Nitro warning ("Wrangler config main is
  overridden"): Nitro generates `.output/server/wrangler.json` with its own `main`.

## Checks

```sh
pnpm install --no-frozen-lockfile   # re-links with publicHoistPattern
pnpm build                          # → cloudflare_module + prerender
pnpm --filter @flipthecoin/app test:run
pnpm dev                            # Node preset; needs .env secrets
pnpm cf:preview                     # workerd; bindings work
```
