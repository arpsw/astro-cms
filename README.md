# @arpsw/astro-cms

Astro integration for the **ARP (Laravel) CMS**. It packages the wiring every
ARP CMS site repeats — the API client, types, i18n + locale/path resolution, and
config — so a new site is *install → configure → design* instead of fork-and-sync.

Modelled on [`@storyblok/astro`](https://github.com/storyblok/monoblok/tree/main/packages/astro):
a single integration in `astro.config`, plus runtime helpers and a block
dispatcher. The CMS is multi-site; one deployment serves one site (`site` slug).

> **Status — `0.x` (pre-release).** Shipped: the `arpCms()` integration (i18n
> routing + the `virtual:arp-cms` config module), the CMS client, API types,
> i18n/path resolution, and `resolveRequest()`. Landing next: the `<CmsBlock>`
> dispatcher (you currently map block types in the site). See **Roadmap**.

## Requirements

- Astro `^6`
- Node `>= 22.12.0`
- A reachable ARP CMS API (Laravel), e.g. `https://arp-agiledrop.test` in dev

## Install

The package is published to the **public npm registry** under the `@arpsw`
scope — no registry config or auth token required:

```bash
npm install @arpsw/astro-cms
```

## Configure

Register the integration in `astro.config.ts`. Wire the values from the site's
own `.env` — the integration runs in Node before Vite, so it can't read
`import.meta.env` itself:

```ts
import { defineConfig } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';
import arpCms from '@arpsw/astro-cms';

export default defineConfig({
  adapter: cloudflare(),
  integrations: [
    arpCms({
      baseUrl: process.env.CMS_API_BASE_URL ?? 'http://arp-agiledrop.test',
      site: process.env.CMS_SITE ?? 'agiledrop',
      locales: ['en', 'sl'],          // first is the fallback default
      defaultLocale: process.env.DEFAULT_LOCALE, // optional; must be in `locales`
      menuSlug: process.env.CMS_MENU_SLUG ?? 'main',
      previewToken: process.env.CMS_PREVIEW_TOKEN,
      websiteUrls: {
        en: process.env.WEBSITE_URL_EN,
        sl: process.env.WEBSITE_URL_SL,
      },
    }),
  ],
});
```

The integration then, on `astro:config:setup`:

- sets Astro's `i18n: { locales, defaultLocale, routing: { prefixDefaultLocale: false } }`,
- applies the `publicDir` dev workaround (Astro/Vite trailing-slash bug),
- exposes the resolved config to runtime code as the **`virtual:arp-cms`** module.

You do **not** repeat the `i18n` block or the `publicDir` tweak in your own config.

## Render content

Each site keeps a thin catch-all that wraps **its own** layout and maps block
types to **its own** components. Import runtime helpers from the `/runtime`
subpath (the `.` entry is the integration, kept free of runtime imports so it's
safe in `astro.config`):

```astro
---
// src/pages/[...slug].astro
import Base from '../layouts/Base.astro';
import { resolveRequest } from '@arpsw/astro-cms/runtime';
import HomeHero from '../components/blocks/HomeHero.astro';
import Features from '../components/blocks/Features.astro';

const blocks = { home_hero: HomeHero, features: Features };

const { locale, resolved, menu, redirect } = await resolveRequest(Astro);
if (redirect) return Astro.redirect(redirect.to, redirect.code);
// resolveRequest already set Astro.response.status + Cache-Control.
---
<Base mainMenu={menu?.items ?? []}>
  {resolved?.type === 'page' &&
    resolved.data.blocks.map((block) => {
      const Cmp = blocks[block.type];
      return Cmp ? <Cmp {...block} {locale} /> : null;
    })}
</Base>
```

`resolveRequest()` encapsulates locale/path resolution → the CMS `resolve`
lookup → the nav menu fetch → the edge `Cache-Control` headers. The route stays
~15 lines; the package owns the plumbing, the site owns the design.

### Blocks that fetch their own data

A block that calls the CMS itself (a post list, a webform) and falls back to an
empty state on failure has a caching trap: headers are already streamed when the
block renders, so the empty state gets cached at the edge like a healthy page.
Define a loader, preload it in the route, and read the same result in the block.
Results are memoized per request, so the CMS is called once.

```ts
// src/lib/block-loaders.ts
import { defineBlockLoader, listPosts, type Post } from '@arpsw/astro-cms/runtime';

export const postsLoader = defineBlockLoader({
  type: 'posts_list', // the CMS block type
  load: async (data: { limit?: number }, { locale }): Promise<Post[]> =>
    (await listPosts(locale, data.limit ?? 12)).data,
  fallback: () => [],
});
```

```astro
---
// src/pages/[...slug].astro, after resolveRequest()
if (resolved?.type === 'page') {
  const ctx = { locale, url: Astro.url, request: Astro.request };
  if (!(await preloadBlocks(resolved.data.blocks, [postsLoader], ctx))) {
    applyCacheHeaders(Astro.response.headers, 'error');
  }
}
---
```

```astro
---
// the block component
const { data: posts } = await postsLoader(data, {
  locale,
  url: Astro.url,
  request: Astro.request,
});
---
```

Pass the block's `data` unchanged and the same `locale` in both places, or the
block fetches again. Let transient errors throw from `load`; for outcomes that
are fine to cache, such as `CmsNotFoundError`, catch them and return a value.

### Optional: `<CmsBlock>`

For sites whose blocks share a uniform prop signature, a generic dispatcher
saves the `block.type` switch:

```astro
import CmsBlock from '@arpsw/astro-cms/CmsBlock.astro';
import Hero from '../components/blocks/Hero.astro';
const components = { hero: Hero, features: Features };
...
{page.blocks.map((block) => <CmsBlock {block} {components} {locale} />)}
```

It renders `components[block.type]` with the whole `block` (read `block.data`)
plus any extra props; unknown types render nothing. If your blocks need
**per-type props or per-block typed `data`** (e.g. only the first block gets
`isFirst`), hand-write a renderer with a `block.type` switch instead — that
stays fully type-safe.

## Media & i18n helpers (`/runtime`)

**Media** — normalise the DAM picker shape (`MediaAsset | MediaAsset[] | null`):

```ts
import { assetSrc, assetAlt, firstAsset, assetFocalPosition } from '@arpsw/astro-cms/runtime';
const src = assetSrc(block.image, 'large');   // best size, falls back to .url
const alt = assetAlt(block.image);            // alt → title → ''
const pos = assetFocalPosition(block.image);  // "50% 30%" for object-position, or undefined
```

### Image transforms

`cfImage` / `cfSrcset` rewrite a media URL to a resized derivative. They're
string rewrites, not image processing, so they stay usable in plain markup:

```astro
---
import { assetSrc, imageUrl, imageSrcset } from '@arpsw/astro-cms/runtime';
const src = assetSrc(block.image, 'large');
---
<img
  src={imageUrl(src, { width: 1100 })}
  srcset={imageSrcset(src, [640, 1100, 1600])}
  sizes="(max-width: 768px) 100vw, 1100px"
/>
```

`imageUrl` / `imageSrcset` name the **intent**. Which URL scheme they emit is an
implementation detail chosen by `images.transform`, so a new builder never
changes a call site. (`cfImage` / `cfSrcset` / `CfImageOptions` still work as
deprecated aliases; they'll go in 1.0.)

With the default `cloudflare` mode, derivatives are produced on the fly by
**Cloudflare Image Transformations** via `/cdn-cgi/image/<options>/<path>`, built
on the **asset's own origin** (the DAM), not the site host: transformations run
on the zone that serves the URL, so any site can embed them as long as the DAM
sits behind Cloudflare with Transformations on. Every URL carries
`onerror=redirect`, so a derivative Cloudflare can't produce falls back to the
original image instead of erroring.

A URL comes back untouched when it can't be transformed: `transform: 'off'`, an
SVG, a relative path, or anything the active builder declines (for `cloudflare`:
a local host, a non-https origin, an already-transformed URL). `imageSrcset`
returns `undefined` in those cases, so the caller just omits the attribute. To
branch on it yourself, use **`canTransform(src)`** rather than comparing
`imageUrl()` output against its input.

Rich text (post bodies, content blocks) carries inline images as plain `<img>`
tags pointing at the original upload. Run that HTML through
**`transformHtmlImages(html, { sizes })`** before `set:html` so those images get
the same derivatives and `srcset` as block images:

```astro
<div class="prose" set:html={transformHtmlImages(post.body, { sizes: '(min-width: 800px) 720px, 100vw' })} />
```

It leaves untransformable images and any `<img>` that already has a `srcset`
alone, keeps every other attribute, and only adds `sizes`, `loading="lazy"` and
`decoding="async"` when the editor didn't set them.

#### Adding a transform builder

Add the mode to `ImageTransformMode` and an entry to the `BUILDERS` registry in
`src/media.ts`. The registry is typed `Record<Exclude<ImageTransformMode, 'off'>,
ImageBuilder>`, so a missing entry is a compile error and the two can't drift.

Put provider-specific preconditions in that builder's `handles()`, **not** in the
shared prelude. Most of the existing guards are Cloudflare-specific even though
they read as generic: an Astro `/_image` builder would want local hosts to be the
*good* case (sharp runs locally), would accept non-https origins, and would
recognise its own `/_image` prefix. Only "empty", "unparseable" and "SVG" are
genuinely shared. Note also that `ImageOptions` is Cloudflare-flavoured: the
`fit` values are CF's vocabulary, and `format: 'auto'` is a CF capability, so
another builder must map or reject them (Astro's endpoint returns 400 on
anything outside jpeg/png/gif/webp/avif).

#### Turning transforms off (`images.transform`)

The local-host check is a zero-config convenience for ordinary development. It
**can't** recognise a public-looking hostname with no Cloudflare in front, such
as a share tunnel or staging behind a plain proxy: there the transform URL 404s
while the original loads fine. Set the mode explicitly for those environments:

```ts
// astro.config.ts
arpCms({
  // …
  images: { transform: env.CMS_IMAGE_TRANSFORM === 'off' ? 'off' : 'cloudflare' },
});
```

```dotenv
# .env — DAM reachable, but not behind Cloudflare
CMS_IMAGE_TRANSFORM=off
```

With `'off'` the URLs pass through and the DAM serves the conversions it already
stores (`thumbnail` / `medium` / `large` / `preview`) — exactly what `assetSrc`
selects. An unrecognised value **throws** at `astro.config` time rather than
defaulting, so a typo can't quietly reintroduce broken transform URLs.

**Language switcher** — one entry per configured locale (labels from `localeMeta`):

```ts
import { languageSwitchEntries, isRTL } from '@arpsw/astro-cms/runtime';
const entries = languageSwitchEntries(Astro.url); // [{ locale, code, native, href, isActive, hreflang }]
```

**UI translations** — the package owns the *mechanism*, the site owns the
*content*. Define a per-locale dictionary and get a typed lookup:

```ts
// site src/i18n.ts
import { makeTranslator } from '@arpsw/astro-cms/runtime';
export const t = makeTranslator({
  en: { footer: { contact: 'Contact us' } },
  sl: { footer: { contact: 'Kontaktirajte nas' } },
});
// component: const s = t(locale); s.footer.contact   (falls back to default locale)
```

## Options

| Option | Required | Default | Notes |
| --- | --- | --- | --- |
| `baseUrl` | ✓ | — | CMS API base URL; trailing slashes trimmed |
| `site` | ✓ | — | Multi-site slug (or numeric id) |
| `locales` | ✓ | — | Locale codes; first is the fallback default |
| `defaultLocale` | | `locales[0]` | Must be one of `locales`, else ignored |
| `menuSlug` | | `"main"` | Nav menu slug |
| `previewToken` | | — | Bearer for `preview/*`; omit to disable preview |
| `previewCookieTtl` | | `3600` | Preview-session cookie lifetime (seconds) |
| `previewEditorOrigins` | | origin of `baseUrl` | Origins allowed to frame `/preview/*` for click-to-edit (array or comma-separated string) |
| `cache` | | sensible defaults | Cache header overrides: browser `Cache-Control` (`page`/`notFound`/`error`/`preview`) and edge-only `Cloudflare-CDN-Cache-Control` (`pageEdge`/`notFoundEdge`). Apply them in your own routes with `applyCacheHeaders(headers, 'page' \| 'notFound' \| 'error')` |
| `images` | | `{ transform: 'cloudflare' }` | Image delivery; `'off'` disables the `/cdn-cgi/image/` rewrites (see [Image transforms](#image-transforms)) |
| `websiteUrls` | | `{}` | Per-locale canonical URLs; unset → path-prefix routing |
| `localeMeta` | | `{}` | Per-locale display data (`code`, `native`, `english?`, `dir?`) for the language switcher + RTL |

## Cache warming

Workers Cache stores a page only after it has been served once, and each deploy
starts with an empty cache. The warmer requests every URL in `/sitemap.xml`.

On a schedule, from the site's own Worker: point wrangler `main` at a custom
entry and add a Cron Trigger (`"triggers": { "crons": ["*/10 * * * *"] }`).

```ts
// src/worker.ts
import { handle } from '@astrojs/cloudflare/handler';
import { createScheduledWarmer } from '@arpsw/astro-cms/warm';

export default {
  fetch: handle,
  scheduled: createScheduledWarmer({ siteUrl: 'https://example.com', intervalMinutes: 10 }),
};
```

Each run warms one slice of `perRun` URLs (default 45, under the Free plan's 50
subrequests) and rotates, so the whole sitemap is covered every
`ceil(urls / perRun) * intervalMinutes` minutes.

After a deploy, warm everything at once by chaining the CLI to the Workers
Builds deploy command:

```sh
npx wrangler deploy && npx astro-cms-warm https://example.com --wait 30
```

## Preview sessions

Draft content lives behind the CMS `preview/*` endpoints, authed by the
server↔CMS `previewToken`. That token stays server-side — it is **not** what
authorizes a browser to view `/preview/*`. Otherwise anyone who knew the URL
could read drafts.

Instead, the package ships a "secret-to-bootstrap, cookie-to-sustain" handshake
(the same model as Payload CMS / Next.js Draft Mode):

1. An editor opens `/preview/enter?token=<previewToken>&path=/some-page`
   (typically from a "Preview" action in the CMS admin).
2. The site's enter endpoint calls `previewTokenMatches()`, then
   `createPreviewSession()` to mint a signed, httpOnly, time-boxed cookie, and
   redirects to the page. The token appears only on this one bare-redirect
   request, so it can't leak via Referer.
3. Each `/preview/*` route calls `verifyPreviewSession()` on the cookie before
   fetching drafts — no valid cookie, no CMS call.

The site owns the two routes (so it controls the UI); the package owns the
crypto. Minimal enter endpoint:

```ts
// src/pages/preview/enter.ts
import type { APIRoute } from 'astro';
import {
  createPreviewSession, isPreviewConfigured, previewCookieOptions,
  previewTokenMatches, PREVIEW_COOKIE_NAME,
} from '@arpsw/astro-cms/runtime';

export const prerender = false;

export const GET: APIRoute = async ({ url, cookies, redirect }) => {
  if (!isPreviewConfigured()) return new Response('Preview not configured.', { status: 503 });
  if (!previewTokenMatches(url.searchParams.get('token')))
    return new Response('Invalid preview token.', { status: 401 });

  const session = await createPreviewSession();
  cookies.set(PREVIEW_COOKIE_NAME, session.value,
    previewCookieOptions(url.protocol === 'https:', session.maxAge));
  return redirect('/preview' + (url.searchParams.get('path') ?? ''), 302);
};
```

Gate in the `/preview/*` route:

```ts
import { verifyPreviewSession, PREVIEW_COOKIE_NAME } from '@arpsw/astro-cms/runtime';
const authorized = await verifyPreviewSession(Astro.cookies.get(PREVIEW_COOKIE_NAME)?.value);
if (!authorized) { Astro.response.status = 401; /* render a "no session" notice */ }
```

The cookie carries `<expiryMs>.<hmac>` (HMAC-SHA256 keyed by `previewToken`); the
expiry is re-checked server-side, so a kept-alive cookie still dies on schedule.
`secure` is caller-supplied so it sets over http on localhost but is `Secure` in
prod — derive it from the request protocol as shown.

## Click-to-edit preview (CMS editor iframe)

The CMS editor can embed a preview in an iframe and let editors click a block
to jump to it in the form (Storyblok-style, refreshed on save rather than
live). Three pieces, all opt-in:

1. **Auth that survives framing.** Inside a cross-site iframe the preview
   cookie is a third-party cookie, which `SameSite=Lax` withholds and Safari
   blocks. So the editor loads `/preview/<path>?arp_preview=<grant>` (the same
   short-lived grant `/preview/enter` takes), and the route calls
   `authorizePreview({ url, cookies })`. It accepts the URL token or the
   cookie, and exchanges a grant for a session value (`urlToken`) that the
   bridge keeps on the URL, so reloads and navigation stay authorized for
   `previewCookieTtl`.
2. **Headers.** `applyPreviewHeaders(Astro.response.headers)` sets no-store,
   noindex, `frame-ancestors 'self' <previewEditorOrigins>` and
   `Referrer-Policy: same-origin` (the URL token never leaves the site in a
   Referer). `resolveRequest(ctx, { preview: true })` applies it for you.
3. **Markers + bridge.** Wrap each rendered block in
   `EditableBlock.astro` (a `display: contents` wrapper, so no layout change)
   and render `PreviewBridge.astro` once on the preview route:

```astro
---
import { authorizePreview, applyPreviewHeaders } from '@arpsw/astro-cms/runtime';
import EditableBlock from '@arpsw/astro-cms/EditableBlock.astro';
import PreviewBridge from '@arpsw/astro-cms/PreviewBridge.astro';

applyPreviewHeaders(Astro.response.headers);
const { authorized, urlToken } = await authorizePreview({ url: Astro.url, cookies: Astro.cookies });
---
{page.blocks.map((block, index) => (
  <EditableBlock {block} {index} editable>
    <Block data={block.data} />
  </EditableBlock>
))}
<PreviewBridge token={urlToken} />
```

The bridge is inert unless the page is framed. When framed it outlines the
hovered block, reports clicks to the editor (Alt/Option-click passes through to
the page, so islands stay usable), rewrites same-site links to stay under
`/preview` with the token, and obeys editor commands. Messages go only to, and
are accepted only from, `previewEditorOrigins`.

Protocol (v1). Frame to editor, `{ source: 'arp-preview', version: 1, ... }`:

| `type` | Fields | When |
|---|---|---|
| `ready` | `path`, `blocks: [{ uuid, type, index, global }]`, `scrollY` | Page loaded |
| `scroll` | `scrollY` | The page scrolled (debounced) |
| `select` | `uuid`, `blockType`, `index`, `global` | Editor clicked a block |

Editor to frame, `{ source: 'arp-cms', ... }`:

| `type` | Fields | Effect |
|---|---|---|
| `reload` | | Reload (send after a draft save) |
| `scroll` | `top` | Jump to a scroll position, instantly. To keep the position across a reload, remember the last `scroll` report and send it back on the next `ready` |
| `select` | `uuid` (null clears) | Outline the block, scroll it into view |
| `hover` | `uuid` (null clears) | Outline only (mirror form hover) |

`uuid` is the per-placement block identity the CMS mints and serializes;
`index` is the fallback for content saved before uuids existed. A `global` slug
means the block is a shared global block, edited elsewhere.

## Local development of this package

No monorepo — link a local checkout into a site while iterating:

```bash
# in this package
npm run build            # or: npm run dev  (tsup --watch)
npm link

# in the consuming site
npm link @arpsw/astro-cms
```

`npm run check` type-checks; `npm run build` emits `dist/` (ESM + `.d.ts`).

## Roadmap

- ✅ CMS client (`getPage`, `resolvePath`, `listPosts`, `getMenu`,
  `getWebform`, …), API types, i18n/path resolution (`resolveRequest`,
  `resolveLocaleAndPath`, `getLocaleUrl`, `localePath`, `linkHref`). First
  consumer: `astro-website` (agiledrop).
- ✅ `<CmsBlock>` — optional generic dispatcher (`@arpsw/astro-cms/CmsBlock.astro`).
  Per-block typed renderers remain the recommended pattern for varied props.
- later — optional `injectRoute` for the catch-all + preview routes, a
  translation (UI-strings) system + `media` helper + per-locale display
  metadata (needed before `arp-software-website` can adopt the package), and
  `types` codegen from the Laravel API resources.

## Publishing

Tag a release; CI (`.github/workflows/release.yml`) builds and publishes to the
**public npm registry** (per `publishConfig`), using npm trusted publishing
(OIDC, no token). Publishing is tag-driven and CI-only: don't run `npm publish` locally.

```bash
npm version minor        # or patch/major — bumps package.json + creates the tag
git push --follow-tags
```

Consumers pin caret ranges, and on `0.x` a caret does **not** cross a minor
(`^0.12.0` won't install `0.13.0`). After releasing, bump each consuming site's
range *and* its lockfile (`npm install`, then confirm `package-lock.json`
resolves from `registry.npmjs.org`), or the site keeps building against the old
version. Known consumers: `arp-projects/arp-software-website` and
`Sites/arp-agiledrop/astro-website`.
