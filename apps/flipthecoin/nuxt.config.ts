import { fileURLToPath } from 'node:url';
import { readdirSync, readFileSync } from 'node:fs';
import { rehypeKatexClassify } from './app/lib/mdc/rehypeKatexClassify';

// Blog drafts (`published: false`) must not ship as static pages. The
// `/blog/**` route rule would prerender every slug, and the page-level guard in
// pages/blog/[post].vue returns a 404 for drafts — which would abort the build.
// So we remove draft routes from the prerender set here; the SSR fallback still
// hits the guard, so a draft URL 404s at runtime too.
function draftBlogRoutes(): string[] {
  const dir = fileURLToPath(new URL('./content/blog', import.meta.url));
  const routes: string[] = [];
  for (const file of readdirSync(dir)) {
    const match = file.match(/^(.+)\.(en|es)\.md$/);
    if (!match) continue;
    const [, , locale] = match;
    const source = readFileSync(
      new URL(`./content/blog/${file}`, import.meta.url),
      'utf8',
    );
    const frontmatter = source.match(/^---\n([\s\S]*?)\n---/)?.[1];
    if (!frontmatter) continue;
    if (!/^published:\s*false\s*$/m.test(frontmatter)) continue;
    const slug = frontmatter
      .match(/^slug:\s*(.+)$/m)?.[1]
      ?.trim()
      .replace(/^['"]|['"]$/g, '');
    if (!slug) continue;
    routes.push(locale === 'es' ? `/es/blog/${slug}` : `/blog/${slug}`);
  }
  return routes;
}

// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  builder: 'rsbuild',
  alias: {
    rehypeKatexClassify: fileURLToPath(
      new URL('./app/lib/mdc/rehypeKatexClassify.ts', import.meta.url),
    ),
  },
  css: [
    '~/assets/css/main.css',
    'katex/dist/katex.min.css',
    '~/assets/css/prose-reset.css',
    '~/assets/css/katex-reset.css',
  ],
  app: {
    head: {
      link: [
        { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' },
        {
          rel: 'icon',
          type: 'image/png',
          sizes: '32x32',
          href: '/favicon-32.png',
        },
        {
          rel: 'icon',
          type: 'image/png',
          sizes: '16x16',
          href: '/favicon-16.png',
        },
        { rel: 'alternate icon', type: 'image/x-icon', href: '/favicon.ico' },
        {
          rel: 'apple-touch-icon',
          sizes: '180x180',
          href: '/apple-touch-icon.png',
        },
        { rel: 'manifest', href: '/site.webmanifest' },
      ],
      meta: [
        { name: 'theme-color', content: '#f5b806' },
        { name: 'msapplication-TileImage', content: '/mstile-150x150.png' },
        { name: 'msapplication-TileColor', content: '#f5b806' },
        { name: 'apple-mobile-web-app-capable', content: 'yes' },
        { name: 'apple-mobile-web-app-title', content: 'Flip The Coin' },
      ],
    },
  },
  router: {
    options: {
      linkActiveClass: 'active',
    },
  },
  routeRules: {
    '/': { prerender: true },
    '/extension': { prerender: true },
    '/privacy-policy': { prerender: true },
    '/terms': { prerender: true },
    '/about-us': { prerender: true },
    '/blog/**': { prerender: true },
    '/glossary/**': { prerender: true },
    '/sitemap.xml': { prerender: true },
    '/robots.txt': { prerender: true },
  },
  typescript: {
    tsConfig: {
      compilerOptions: {
        baseUrl: '.',
      },
    },
  },
  devtools: {
    enabled: true,
  },
  watch: ['!./content/**/.*.md'],
  runtimeConfig: {
    public: {
      siteUrl: '', // mapped from NUXT_PUBLIC_SITE_URL; required on Workers
    },
  },
  experimental: {
    // Routes are fixed at build time (no runtime addRoute); builds the server
    // route matcher once instead of per request.
    staticRoutes: true,
    // Polyfills `process` etc. for the client bundle. The Rsbuild builder defines
    // `process.dev`/`process.client` but not `process` itself, and better-auth /
    // nuxt-i18n-micro client code reads `process.env`, which otherwise throws
    // `process is not defined` during hydration.
    clientNodeCompat: true,
  },
  // nitroLegacy stays on (the default with `nitro` v3): @graficos/nuxt-comments
  // and @nuxtjs/better-auth server runtimes still import from `h3` / `#imports`.
  nitro: {
    // Nitro v3 RC cannot boot this app's dev server in workerd (rolldown:
    // global-scope crypto; rollup: Vue CJS crash), so dev runs on the Node
    // preset, like graficos.net. Production always builds for Workers. Bindings
    // in dev come from server/plugins/cloudflare-context.ts.
    preset:
      process.env.NODE_ENV === 'production' ? 'cloudflare_module' : undefined,
    // Nitro externalizes the client-only SQLite wasm import. Give the dev server
    // a usable URL instead of letting Node try to parse the .wasm as JavaScript.
    ...(process.env.NODE_ENV === 'production'
      ? {}
      : {
          alias: {
            'sqlite3.wasm': fileURLToPath(
              new URL('server/sqlite3-wasm.cjs', import.meta.url),
            ),
          },
        }),
    // The FS payload cache stores a route's payload at its URL path, so the
    // `/glossary` index (file) collides with `/glossary/<term>` (directory)
    // and throws ENOTDIR. Memory storage in dev avoids the collision; dev-only.
    // (Nitro v3 renamed `storage`/`devStorage` to `kv` inside `$development`.)
    $development: {
      kv: {
        'cache:nuxt:payload': { driver: 'memory' },
      },
    },
    prerender: {
      crawlLinks: true,
      // Skip invalid double-locale paths and locale-prefixed API routes: the
      // i18n module mirrors `prerender.routes` under /es, but the glossary API
      // isn't localized, so /es/api/glossary/* 404s. The canonical
      // /api/glossary/{en,es} (what useGlossary fetches) still prerenders.
      // Also skip the auth-guarded profile page: prerendering it records the
      // logged-out redirect as a static stub, which would break the page for
      // signed-in users. It must stay an on-demand SSR route.
      ignore: [
        /^\/(en|es)\/(en|es)(\/|$)/,
        /^\/(en|es)\/api\//,
        /^\/(es\/)?profile\/?$/,
        // Drafts (`published: false`) are skipped so their intentional 404
        // does not abort prerendering; the page guard still 404s them at runtime.
        ...draftBlogRoutes(),
      ],
      // Glossary index JSON is fetched client-side on hover, so it is never
      // crawled from a link — list it explicitly so it ships as a static asset.
      routes: ['/api/glossary/en', '/api/glossary/es'],
    },
  },
  compatibilityDate: '2026-08-14',
  hooks: {
    // Rsbuild parses @nuxt/content's virtual components template as JavaScript,
    // so drop its TS annotations and resolve its relative import paths.
    ready: (nuxt) => {
      const template = nuxt.options.build.templates.find(
        (t) => t.filename === 'content/components.ts',
      );
      const getContents = template?.getContents;
      if (typeof getContents === 'function') {
        template.getContents = async (context) => {
          const { resolve } = await import('node:path');
          const base = resolve(context.nuxt.options.buildDir, 'content');
          return (await getContents(context))
            .replaceAll(': string[]', '')
            .replaceAll(
              /(import\(")(\.[^"]+)("\))/g,
              (_, start, path, end) => `${start}${resolve(base, path)}${end}`,
            );
        };
      }
    },
  },
  modules: [
    '@nuxtjs/color-mode',
    '@nuxtjs/tailwindcss',
    '@nuxt/content',
    '@nuxt/fonts',
    'nuxt-i18n-micro',
    '@nuxtjs/better-auth', // also auto-added by @graficos/nuxt-comments
    '@graficos/nuxt-comments',
    // Runs last, after the modules above have registered their Nitro config.
    function buildCompat(_options, nuxt) {
      // The Rsbuild builder defines `process.dev`/`process.client` but not
      // `process.env.NODE_ENV`, which Vite's builder does. better-auth's client
      // reads `process.env.NODE_ENV` at module scope, so without this define the
      // client throws `process is not defined`. `process.env` also keeps the
      // other `process.env.*` reads in client-side deps (nuxt-i18n-micro) safe.
      nuxt.hook('rsbuild:config', (config) => {
        // @nuxtjs/mdc loads its parser plugins with a runtime `import(variable)`, which Rspack
        // cannot analyse and warns about. `importDynamic: false` leaves fully dynamic imports
        // to the runtime instead (Rspack's documented remedy for packages doing this). It has
        // to be applied through `tools.rspack`, because Rsbuild normalises `module` after the
        // `rsbuild:config` hook runs.
        const previousRspack = config.tools?.rspack;
        config.tools ||= {};
        config.tools.rspack = (rspackConfig) => {
          if (typeof previousRspack === 'function') {
            previousRspack(rspackConfig, undefined as never);
          }
          rspackConfig.module ||= {};
          rspackConfig.module.rules ||= [];
          rspackConfig.module.rules.push({
            test: /[\\/]@nuxtjs[\\/]mdc[\\/]/,
            parser: { importDynamic: false },
          });
          // sqlite-wasm resolves OPTIONS/worker URLs at runtime; leaving dynamic `new URL()`
          // alone keeps its static `new URL('sqlite3.wasm', import.meta.url)` bundled.
          rspackConfig.module.rules.push({
            test: /[\\/]@sqlite\.org[\\/]sqlite-wasm[\\/]/,
            parser: { dynamicUrl: false, worker: false },
          });
        };

        const source = config.environments?.client?.source;
        if (!source?.define) return;
        source.define['process.env'] = JSON.stringify({
          NODE_ENV: nuxt.options.dev ? 'development' : 'production',
        });
      });

      nuxt.hook('nitro:config', (config) => {
        // @nuxtjs/color-mode still sets Nitro v2's `externals.inline`; Nitro v3
        // wants the same packages in `noExternals`.
        const externals = (config as { externals?: { inline?: string[] } })
          .externals;
        if (
          externals &&
          Object.keys(externals).every((key) => key === 'inline')
        ) {
          config.noExternals = [
            ...(Array.isArray(config.noExternals) ? config.noExternals : []),
            ...(externals.inline ?? []),
          ];
          delete (config as { externals?: unknown }).externals;
          delete (nuxt.options.nitro as { externals?: unknown }).externals;
        }

        // The Cloudflare worker uses D1 (never node:fs). Prerendering still
        // needs the local SQLite adapter, so alias it to a stub that only
        // loads better-sqlite3 while prerendering.
        if (config.preset?.startsWith('cloudflare')) {
          config.alias ||= {};
          config.alias['#content/local-adapter'] = fileURLToPath(
            new URL('server/content-local-adapter.stub.ts', import.meta.url),
          );
        }
      });

      // nuxt-i18n-micro's own `prerender:routes` hook deletes every path it
      // treats as "internal" (`/sitemap.xml`, `/robots.txt`, …) from the
      // prerender seed set, so nothing links here and the sitemap would
      // otherwise SSR at runtime. This module is last in `modules`, so this
      // hook runs after it and puts the sitemap back; `/robots.txt` is a
      // static public file and needs no seed.
      nuxt.hook('prerender:routes', ({ routes }) => {
        routes.add('/sitemap.xml');
      });
    },
  ],
  comments: {
    database: { binding: 'DB' },
    auth: { database: { binding: 'DB' } }, // D1-backed Better Auth (opt-in)
    components: { prefix: '' }, // <Comments> instead of <NuxtComments>
    reactions: { enabled: true, types: ['like'] },
  },
  auth: {
    // No dedicated login page: send guarded routes home instead of a 404.
    redirects: { login: '/' },
  },
  mdc: {
    components: {
      map: {
        h1: 'FTitle',
        h2: 'FTitleH2',
        h3: 'FTitleH3',
      },
    },
  },
  content: {
    database: {
      type: 'd1',
      bindingName: 'cf_d1_flipthecoin_content',
    },
    build: {
      markdown: {
        remarkPlugins: {
          'remark-math': {},
        },
        rehypePlugins: {
          'rehype-katex': {},
          rehypeKatexClassify: { instance: rehypeKatexClassify },
        },
      },
    },
  },
  fonts: {
    families: [
      {
        name: 'Fira Sans',
        provider: 'google',
        weight: 300,
      },
      {
        name: 'Archivo',
        provider: 'google',
        variationSettings: "'wdth' 125",
        weight: 500,
      },
    ],
  },
  colorMode: {
    preference: 'system', // default theme
    dataValue: 'theme', // activate data-theme in <html> tag
    classSuffix: '',
  },
  i18n: {
    locales: [
      { code: 'en', name: 'English', iso: 'en-US' },
      { code: 'es', name: 'Español', iso: 'es-ES' },
    ],
    defaultLocale: 'en',
    translationDir: 'app/locales',
    // Persist the chosen locale so redirect logic doesn't flip users back
    // (recommended for prefix strategies with redirects).
    localeCookie: 'user-locale',
  },
});
