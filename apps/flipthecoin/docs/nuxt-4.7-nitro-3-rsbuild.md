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
- **`buildCompat` inline module** (`nitro:config` + `rsbuild:config` hooks):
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

**Bindings in dev** (`server/plugins/cloudflare-context.ts`): the deprecated
`nitro-cloudflare-dev` module solved this on Nitro 2 with wrangler's `getPlatformProxy()`;
Nitro 3's built-in emulation only exists inside the workerd dev preset (which this app
can't use, see above). The plugin therefore calls `getPlatformProxy()` itself, guarded by
`import.meta.dev`, so dev gets real D1/KV bindings backed by `.wrangler/state/v3` —
shared with `cf:preview` — and the production bundle tree-shakes `wrangler` out
(verified: no `getPlatformProxy` in `.output/server`). Comments, auth and the
newsletter KV write work in `pnpm dev` again, with the same data as `cf:preview`.
`pnpm cf:preview` (wrangler dev on the built `.output`) remains the full-fidelity check
for the worker runtime — verified 200s there for `/`, get-session, comments, subscribe,
the glossary API and the sitemap.

## `process is not defined` in the client (Rsbuild define gap)

Symptom: every page errored during hydration with `H3Error: process is not defined`,
plus a hydration mismatch on the error page. Cause: `@nuxt/rsbuild-builder`'s
`getNuxtDefines()` defines `process.dev`, `process.client`, `process.server`, … but **not**
`process.env.NODE_ENV`, while `@nuxt/vite-builder` does define it
(`"process.env.NODE_ENV": JSON.stringify(nuxt.options.vite.mode)`). `better-auth`'s Vue
client store reads `process.env.NODE_ENV` at module scope, so the chunk throws on import.
Fix in `nuxt.config.ts` (`buildCompat` module, `rsbuild:config` hook), client environment only:

```ts
source.define['process.env'] = JSON.stringify({
  NODE_ENV: nuxt.options.dev ? 'development' : 'production',
});
```

Defining `process.env` (not just `process.env.NODE_ENV`) also covers the other
`process.env.*` reads in client-side deps (`nuxt-i18n-micro` reads
`process.env.NUXT_I18N_DEFAULT_LOCALE`). `experimental.clientNodeCompat: true` is on too
(it aliases `node:` builtins for the client, as in graficos.net) but it does not provide a
`process` global — the define is what fixes this.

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
  SSR'd from D1 on every hit. The `buildCompat` inline module (last in `modules`, so its
  hook runs after the i18n module's) re-adds `/sitemap.xml` to the seeds; `/robots.txt` is a
  static public file and needs nothing. Verified: 205 prerendered routes (was 204), the
  sitemap ships as a 49 KB static `application/xml` file in `.output/public/`, and
  `wrangler dev` serves it with 200 without touching D1.
- `wrangler.toml` `main` triggers a harmless Nitro warning ("Wrangler config main is
  overridden"): Nitro generates `.output/server/wrangler.json` with its own `main`.

## Known warnings that are not regressions

- **Iconify hydration mismatch** (`viewBox 0 0 24 24` on the server vs the 16×16
  placeholder on the client). `@iconify/vue` fetches icon data from the Iconify API at
  runtime; during hydration it renders its placeholder until data arrives. The
  `@iconify-json/*` packages in `devDependencies` are not loaded by anything. Pre-existing
  and unrelated to the migration; fix by adopting `@nuxt/icon` (or preloading collections
  with `addCollection`). Vue reports it as check-only, the DOM is not rectified.
- **`/_fonts/*` 404s in `pnpm dev`.** `@nuxt/fonts` 1.2.1 serves fonts in dev from an
  in-memory map through an inline function dev handler
  (`addDevServerHandler({ handler: { nuxt, nitro2 } })`). Nitro 3 runs its dev server in a
  worker and cannot carry an inline function across that boundary: the handler is absent from
  `.nuxt/dev/index.mjs` and both real and bogus `/_fonts/*.woff2` requests fall through to the
  Nuxt renderer (while Nitro routes like `/sitemap.xml` are served). The browser therefore
  falls back to the system font in dev. Production is unaffected — fonts are written to
  `.output/public/_fonts/` and served as static assets (verified in `wrangler dev`).
  **Fixed upstream in [nuxt/fonts#988](https://github.com/nuxt/fonts/pull/988)**: in dev the
  module now writes rendered fonts into the cache directory it already registers as a Nitro
  public asset directory, so they are served from disk on any builder and Nitro version.
  Verified against this app (Rsbuild + `nitro@3.0.261103-rc`: 48 fonts cached, `/_fonts/*`
  200 on a cold start) and with the module's full test suite (208 passing). Remove this note
  once the release lands and `@nuxt/fonts` is bumped.
- **`@nuxtjs/mdc` dynamic-import warning** under Rspack: "Rspack cannot determine which
  modules to bundle" for `@nuxtjs/mdc/dist/runtime/parser/utils/plugins.js`. Harmless.

## Upstream issues worth reporting

1. **`@nuxt/rsbuild-builder` does not define `process.env.NODE_ENV` for the client**
   (`getNuxtDefines()`), unlike `@nuxt/vite-builder`. Any dependency reading it at module
   scope throws `process is not defined`; `better-auth` does exactly that. Our workaround
   is the `process.env` define in `buildCompat`.
2. **Nitro v3's Cloudflare dev emulation is only available inside the workerd dev preset.**
   Projects whose server has Node-native dependencies (`@nuxt/content`'s local SQLite via
   `better-sqlite3`) cannot use that preset, so there is no built-in way to get bindings in
   a Node-preset dev server. `nitro-cloudflare-dev` is deprecated in favour of the workerd
   preset, which leaves `getPlatformProxy()` as the only option (what our plugin does).
   A "bindings without workerd" dev mode would remove the need for that plugin.
3. **Nitro v3 RC's workerd dev preset fails to boot this app's dev bundle**: rolldown build
   → `Disallowed operation called within global scope … crypto_random`; `NITRO_BUILDER=rollup`
   → heap OOM, then `Cannot read properties of undefined (reading 'extend')` in Vue's CJS
   build. The same bundle runs fine in workerd via `wrangler dev`.
4. **`@nuxt/fonts` 1.2.1 dev handler is not served on the Nitro v3 Node preset.**
   `@nuxt/nitro-v3-server` only rewrites/handles the `nitro2` and unversioned dev handler
   variants, and an inline function cannot cross into the dev worker, so the `nuxt` variant is
   left unserved and every `/_fonts/<hash>.woff2` 404s in dev. **Fixed in
   [nuxt/fonts#988](https://github.com/nuxt/fonts/pull/988)** (served from the public asset
   directory instead of a dev handler).

## Checks

```sh
pnpm install --no-frozen-lockfile   # re-links with publicHoistPattern
pnpm build                          # → cloudflare_module + prerender
pnpm --filter @flipthecoin/app test:run
pnpm dev                            # Node preset; needs .env secrets
pnpm cf:preview                     # workerd; bindings work
```
