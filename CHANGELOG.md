# Changelog

All notable changes to `@arpsw/astro-cms` are documented here. The format is
based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and this
project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.22.0] - 2026-12-27

### Added

- **Block data loaders (`defineBlockLoader()`, `preloadBlocks()`).** A block that
  fetches its own data and swallows a failure could get its empty state cached at
  the edge, because headers are already streamed when a block renders. Loaders run
  in the route's frontmatter, report failures so the route can apply the `error`
  cache policy, and are memoized per request so the block reuses the result.

### Changed

- Releases are published with npm trusted publishing instead of a stored token.

## [0.21.0] - 2026-11-15

### Added

- **Edge-cache warmer (`@arpsw/astro-cms/warm`).** Workers Cache only stores a
  page after it has been served once, and every deploy starts with an empty
  cache, so visitors and crawlers kept landing on cold pages. `warmSitemap()`
  requests every URL in the site's `/sitemap.xml` (one request per URL fills
  the tiered cache for all locations).
  - `createScheduledWarmer({ siteUrl })` is a Worker `scheduled` handler for a
    Cron Trigger. Each run warms one rotating slice (`perRun`, default 45), which
    fits the Workers Free plan's 50 subrequests per invocation.
  - The `astro-cms-warm <siteUrl> [--wait S]` CLI warms the whole sitemap, for
    chaining after `wrangler deploy` in the Workers Builds deploy command.

## [0.20.0] - 2026-11-15

### Changed

- **`/api/purge` invalidates instead of deleting.** It now calls Workers Cache
  `cache.invalidate()` (soft purge): entries are marked stale, the next request
  gets the stale copy instantly, and the Worker re-renders in the background.
  A publish no longer leaves the whole site cold for the next visitor or
  crawler. The trade-off: the first request after a publish still sees the old
  version. Send `"hard": true` in the body to delete instead (`cache.purge()`).
  The response now reports `mode`.
- **Edge and browser cache policies are separate headers.** Pages send the
  browser `Cache-Control` (`cache.page`, default `public, max-age=0`) plus an
  edge-only `Cloudflare-CDN-Cache-Control` (`cache.pageEdge`, default
  `max-age=3600, stale-while-revalidate=2592000`), which Cloudflare strips before
  the response reaches the browser. 404s likewise get `cache.notFoundEdge`
  (`max-age=60`). The old defaults used `s-maxage`, which disables
  `stale-while-revalidate` in Workers Cache, so the background refresh never
  happened.

### Added

- **`applyCacheHeaders(headers, policy)`** in `/runtime`, for sites that set
  cache headers in their own routes (`'page'`, `'notFound'`, `'error'`).

### Migration

- If you override `cache.page` with an `s-maxage` value, move the edge part to
  `cache.pageEdge` without `s-maxage` (for example
  `pageEdge: 'max-age=2592000, stale-while-revalidate=2592000'`) and let `page`
  default.
- Routes that set `Cache-Control: config.cache.page` themselves should call
  `applyCacheHeaders(headers, 'page')` so they also send the edge policy.

## [0.19.0] - 2026-11-13

### Added

- **`transformHtmlImages(html, opts)`.** Rewrites the `<img>` tags in CMS rich
  text (post bodies, content blocks) to resized derivatives with `srcset`, `sizes`,
  `loading="lazy"` and `decoding="async"`, the way `imageUrl()` / `imageSrcset()`
  already serve block images. The editor stores the original upload URL, so inline
  images shipped at full size (a 1.3 MB JPEG where the 800px AVIF is 27 KB).
  Untransformable images, images with an existing `srcset`, and attributes the
  editor set are left alone.

### Fixed

- **`/sitemap.xml` URLs match the page's own hreflang and canonical.** `<loc>` and
  the alternates are now built from each entry's `locale` + `path` with
  `getLocaleUrl()`, absolutised against the Astro `site`, the same way the page
  head builds them. Previously the route printed the CMS's prebuilt `url`, which
  formats a locale homepage as `/sl` while the site serves and annotates `/sl/`,
  so the sitemap listed URLs that the pages themselves did not declare. The CMS
  `url` is still used when an entry has no path, its locale is not configured, or
  the site has no `site` URL.

## [0.18.0] - 2026-10-14

### Changed

- **`assetAlt()` no longer falls back to the asset title.** It returns the per-use
  alt text or `''`. A title is not a description of the image, and a silent
  fallback hides images nobody described.

## [0.17.0] - 2026-10-07

### Added

- **`Post.faq`.** Posts carry their FAQ as `faq: FaqItem[]` (`{ question, answer }`),
  empty when the post has none. Requires the CMS post FAQ release; optional in the
  type so older CMS versions still type-check.

### Fixed

- **`contentTypePath()` follows the CMS Site settings.** `resolveRequest()` now
  fetches `/config` alongside the menu, and `contentTypePath()` reads that
  `content_type_paths` first. The `contentTypePaths` integration option is only a
  fallback (offline dev kit, CMS unreachable). Previously links were built from the
  hardcoded option alone, so a prefix changed in the CMS, or a locale missing from
  the option, produced post links the CMS could not resolve (404).

## [0.16.0] - 2026-09-27

### Added

- **Click-to-edit preview for the CMS editor iframe.** `EditableBlock.astro`
  marks rendered blocks (a `display: contents` wrapper carrying the block's
  `uuid`, type, index and global slug), and `PreviewBridge.astro` turns a
  framed `/preview/*` page into a selectable canvas: hover outline, click
  reports the block to the editor via `postMessage`, and the editor can
  `reload`, `scroll`, `select` and `hover` blocks. The frame reports its
  scroll position (`scroll`) so the editor can restore it after a reload.
  Inert outside an iframe.
  See "Click-to-edit preview" in the README for the protocol.
- **`authorizePreview({ url, cookies })`**: authorizes a preview request from
  the `arp_preview` URL token (a CMS grant, exchanged for a session value, or
  an existing session value) or the preview cookie. Framed previews need this
  because the cookie is third-party inside the CMS iframe.
- **`applyPreviewHeaders(headers)`**: no-store, noindex,
  `frame-ancestors 'self' <previewEditorOrigins>` and
  `Referrer-Policy: same-origin`. `resolveRequest` uses it for previews.
- **`previewEditorOrigins` option** (default: the origin of `baseUrl`).
- **`Block.uuid`** in the API types.

## [0.15.1] - 2026-09-09

### Fixed

- **`x-default` is emitted only for a real default-locale sibling.** The sitemap
  route fell back to the first member of the group (`?? group[0]`), which
  declared a non-default variant as the page for unmatched languages: a
  Slovenian page announced as the global fallback, say. Worse, when one document
  is split across two groups (localised slugs that were never linked) each
  island declared its own `x-default`, and a conflicting `x-default` makes Google
  discard the whole cluster. A group with no default-locale member now emits
  none, on the principle that an incomplete annotation beats a wrong one.
- **`/sitemap.xml` sends an explicit `Cache-Control`**, the same page policy the
  integration is configured with, instead of being the one route left to
  Cloudflare's heuristic TTL. Invalidation is unchanged: the CMS purge webhook
  drops it on publish.

## [0.15.0] - 2026-08-??

### Added

- **Translation-group-aware hreflang grouping** in the sitemap route, and an
  alternates-aware language switcher. Locale siblings are grouped by the CMS's
  `translation_group` so linked documents keep their own localised slugs
  (`/about-us` and `/o-nas`); entries without a group fall back to the legacy
  same-slug heuristic.

  Entry backfilled after the fact, from commit `588cf4e`. The release itself was
  published without one.

## [0.14.0] - 2026-07-28

### Added

- **`imageUrl` / `imageSrcset`**, provider-neutral replacements for `cfImage` /
  `cfSrcset`. The names describe the intent; which URL scheme is emitted is an
  implementation detail chosen by `images.transform`. The old names were already
  misleading, since `transform: 'off'` emits no Cloudflare URL at all.
- **`canTransform(src)`**: whether a derivative would be produced. Use it to
  decide whether to render responsive attributes, instead of comparing
  `imageUrl()` output against its input.
- **`ImageOptions`**, replacing `CfImageOptions`.
- An internal builder registry keyed by transform mode. Adding a mode to
  `ImageTransformMode` without a matching builder is now a **compile error**
  (`Record<Exclude<ImageTransformMode, 'off'>, ImageBuilder>`), so the two can't
  drift.

### Changed

- Provider-specific preconditions moved out of the shared path into the
  Cloudflare builder's `handles()`. Most guards were Cloudflare-specific despite
  looking generic: a future Astro `/_image` builder wants local hosts to be the
  *good* case (sharp runs locally), accepts non-https origins, and recognises its
  own prefix. Only "empty", "unparseable" and "SVG" are genuinely shared. Leaving
  them shared would have silently broken the next builder.
- `imageSrcset` returns `undefined` for an empty `widths` array (previously an
  empty string, which is invalid as a `srcset` attribute).

### Deprecated

- `cfImage`, `cfSrcset`, `CfImageOptions`. They remain as aliases with identical
  behavior and will be removed in 1.0.

## [0.13.0] - 2026-07-28

### Added

- **`images.transform` option** (`'cloudflare' | 'off'`, default `'cloudflare'`)
  to switch off the `/cdn-cgi/image/` rewrites per environment. `cfImage` /
  `cfSrcset` already passed through obvious local hosts (`localhost`, `.test`,
  `.local`), but that heuristic cannot recognise a public-looking hostname with
  no Cloudflare in front (a share tunnel, staging behind a plain proxy): the
  rewrite was emitted and every image 404'd while the original loaded fine. The
  config is checked before the host heuristic, which stays as the zero-config
  fallback so ordinary local development still needs no setting. An
  unrecognised value throws at `astro.config` time instead of defaulting, since
  silently ignoring a typo would reproduce the bug the option exists to prevent.

### Changed

- **`cfImage` / `cfSrcset` now emit `onerror=redirect`.** When Cloudflare cannot
  produce a derivative (unsupported input, size limits) it redirects to the
  original image instead of returning an error. This changes every generated
  URL, so the edge cache repopulates on first hit after deploy. It only applies
  where Cloudflare handles the URL; it cannot rescue a transform URL that never
  reaches Cloudflare, which is what `images.transform: 'off'` is for.
- `src/media.ts` now reads the resolved config, so it is reachable only through
  the `/runtime` entry. It was already exported solely from there.

## [0.12.0] - 2026-07-24

### Added

- **`cfImage` / `cfSrcset`** (`/runtime`): rewrite CMS media URLs to Cloudflare
  Image Transformation derivatives (`/cdn-cgi/image/<options>/<path>`), built on
  the asset's own origin so any site can embed them. Pass-through for local
  hosts, non-https origins, SVGs, already-transformed URLs, and relative paths.

## [0.11.0] - 2026-07-17

### Added

- **`Block.anchor`**: optional in-page link target on every serialized block.
  The CMS lifts the editor-set anchor slug out of `data` at serialization time
  (no leading `#`). Frontends should render it as the block wrapper's HTML id
  so `#<anchor>` links jump to the section.

## [0.10.0] - 2026-07-07

### Changed

- **Edge caching moved to Cloudflare Workers Cache.** The in-Worker caching
  middleware (`caches.default`) and all cache warming are removed. Sites enable
  `"cache": { "enabled": true }` in their wrangler config instead: Cloudflare
  caches fetch-handler responses per their `Cache-Control` headers and serves
  hits without invoking the Worker. The platform cache is tiered across the
  network (a render anywhere populates the shared upper tier, addressing the
  per-colo cold-cache problem warming could not fix) and partitioned by Worker
  version, so every deploy starts from a cold cache and deploy-time purging is
  unnecessary.
- **`/api/purge` now purges in-process via `cache.purge()`** from
  `cloudflare:workers`, instead of calling the zone REST API. `CF_ZONE_ID` and
  `CF_PURGE_TOKEN` are no longer read or required; only `PURGE_SECRET` (webhook
  auth) remains. Reported `urls` are purged as path prefixes; `tags` pass
  through; anything else purges everything. The webhook contract is unchanged,
  so the CMS needs no changes.

### Removed

- The `./middleware` export (the integration no longer injects any middleware).
- Cache warming and the `x-arp-cache-warm` header handling.

## [0.9.3] - 2026-07-07

### Changed

- **Warm URLs concurrently instead of in sequential batches.** Sequential
  batching serialized the warm renders, so a full-sitemap warm overran the
  `ctx.waitUntil` budget and Cloudflare cancelled the leftover tasks. Warming now
  fires all targets in a single concurrent wave, so as many as possible complete
  before the budget is reached; the rest self-warm on first visit.

## [0.9.2] - 2026-07-07

### Fixed

- **Purge route threw on Astro v6.** The warming code read `locals.runtime.ctx`,
  which Astro v6 removed and replaced with a getter that throws
  (`Astro.locals.runtime.ctx has been removed ... Use 'Astro.locals.cfContext'`).
  Because it was read before the `cfContext` fallback, every `/api/purge` call
  errored after purging (so the cache cleared but warming never ran and the
  webhook returned an error). Both the route and the caching middleware now read
  `locals.cfContext` only.

## [0.9.1] - 2026-07-07

### Changed

- **Warming now covers the whole site.** A purge-everything re-fetches every page
  in `/sitemap.xml` (not just the first 30), in bounded concurrent batches, up to
  a safety cap (`MAX_WARM_URLS`, 100); any overflow self-warms on first visit and
  is logged. Targeted `{ urls }` purges warm all reported URLs. The purge response
  now reports `warming` (count scheduled) and `warmTruncated`.

## [0.9.0] - 2026-07-06

### Added

- **Cache warming after a purge.** Once a purge succeeds, `/api/purge` re-fetches
  the invalidated URLs in the background (`ctx.waitUntil`) with an
  `x-arp-cache-warm` header, so the edge cache is repopulated before a real
  visitor arrives. A targeted `{ urls }` purge warms exactly those URLs; a
  purge-everything (e.g. on deploy) warms the homepage plus up to 30 top pages
  read from `/sitemap.xml`. A warm request skips the cache read (always
  re-renders) but still stores its result, so the warmed entry is fresh even if
  the purge hasn't fully propagated. Warming is per-colo and needs
  `ctx.waitUntil`, so it no-ops off Cloudflare.

### Changed

- The caching middleware now also sources `ctx.waitUntil` from
  `locals.runtime.ctx` (the Cloudflare adapter's native location), not only
  `locals.cfContext`, so background `cache.put` works without extra site wiring.

## [0.8.1] - 2026-07-06

### Fixed

- **Caching middleware 500 on cache hits.** Serving a `caches.default` response
  directly threw `Can't modify immutable headers` in Astro's middleware
  finalizer, turning every cache hit into a 500. The cached response is now
  rebuilt with a mutable `Headers` copy before it is returned.

## [0.8.0] - 2026-07-06

### Added

- **`listPosts()` pagination.** Optional `page` argument for numbered
  pagination, used by the posts-list block.

## [0.7.0] - 2026-07-06

### Added

- **Edge caching for SSR HTML.** A Workers Cache API middleware
  (`caches.default`, injected via `addMiddleware`) caches cacheable GET HTML in
  the Worker, since Cloudflare does not store a Worker's own response. No-ops off
  Cloudflare and in `astro dev`.
- **`/api/purge` webhook.** An injected route the CMS calls on publish to
  invalidate the edge cache: Bearer `PURGE_SECRET`, then the Cloudflare purge API
  via `CF_ZONE_ID` / `CF_PURGE_TOKEN`. Body `{everything|urls|tags}`. New
  `./middleware` and `./routes/purge` package exports.

## [0.6.0] - 2026-06-17

### Added

- **Dev kit: build and preview blocks, pages, and content types against
  fixtures, with no CMS running.** One registry is the single source of truth.
  - `@arpsw/astro-cms/dev` — framework-agnostic registry: `defineBlock`,
    `defineContentType`, the `DevKitModule` shape, lookups (`findBlock`,
    `blockExampleData`, `findContentType`, `contentExampleData`), and
    `describeRegistry()`.
  - `Block`, `Content`, and the full-width `BlockGallery` components (shipped as
    source under `src/components/dev`). The gallery delineates each block with an
    overlay outline + a floating tag whose info tooltip shows the block's
    description, so the block itself renders untouched at full width.
  - A `devKit` integration option: the path to the site's dev module (which
    exports `blocks`, optional `content`, and a `Layout`). In `dev` only, the
    integration injects `/dev` (the component gallery) and `/dev/content/[type]`
    (a content type rendered through its real view), both rendered inside the
    site's own layout via an aliased dev module. Never injected into a
    production build, so the dev kit cannot ship.
- **`AGENTS.md` shipped in the package** — conventions for AI coding agents
  working in an ARP CMS site (how to add a block or content type, the `data`
  convention, wiring). A site surfaces it with one `@import` in its `CLAUDE.md`.

## [0.5.0] - 2026-06-10

### Added

- **Named content: regions & global blocks.** New client helpers, re-exported
  from `@arpsw/astro-cms/runtime`:
  - `getRegion(slug, locale)` — fetch a declared region (e.g. `footer`): its
    global blocks, locale-resolved and ordered, in the same shape as a page's
    `blocks` array so the regular block dispatcher renders them.
  - `getGlobalBlock(slug, locale)` — fetch one shared global block instance.
- Types: `Region`, `GlobalBlockResult`; `Block` gains an optional `global`
  field (the slug of the global block an inlined reference came from).
- **SSR `/sitemap.xml`**, injected into every consumer site: built per request
  from the CMS's new `/sitemap` inventory endpoint (all published routable
  content with URL + lastmod), with hreflang alternates across locales and an
  `x-default` pointing at the default-locale variant. Always current — no
  rebuild involved. The raw inventory is also exposed as
  `getSitemapInventory()` (`SitemapEntry` type) for custom sitemaps.
- `getConfig()` — fetch the site's live `/config` payload (`SiteConfig` type).
  Unlike the integration options (baked at build time), this reflects the CMS
  now; it carries `custom_scripts.head` / `custom_scripts.body` — per-locale
  raw HTML the layout injects into `<head>` / before `</body>` — so script
  changes go live without a rebuild.

## [0.4.0] - 2026-06-08

### Added

- Browser-facing **preview sessions** (`src/preview.ts`, re-exported from
  `@arpsw/astro-cms/runtime`). The server↔CMS `previewToken` is no longer
  sufficient to view drafts by visiting `/preview/*` directly: a browser must
  hold a signed, httpOnly, time-boxed cookie. New helpers:
  - `previewTokenMatches(provided)` — constant-time check of an editor-presented
    enter token against the configured secret.
  - `createPreviewSession()` — mint a signed `<expiryMs>.<hmac>` cookie value
    (HMAC-SHA256 via Web Crypto, keyed by `previewToken`; works on Cloudflare
    Workers and Node).
  - `verifyPreviewSession(value)` — validate signature + expiry.
  - `previewCookieOptions(secure, maxAge)` and `PREVIEW_COOKIE_NAME`.
  - `isPreviewConfigured()`.
- `previewCookieTtl` integration option → resolved `preview.cookieTtl` (seconds,
  default 3600).

### Notes

- Additive and backwards compatible — no changes required for sites that don't
  use the new helpers. Sites adopting the cookie gate add a `/preview/enter`
  endpoint (validate token → set cookie → redirect) and check
  `verifyPreviewSession()` in their `/preview/*` routes. See the README.

## [0.3.3] - 2026-06-05

### Fixed

- Build failure `Could not resolve "virtual:arp-cms"` in clean/registry installs
  (Linux/CI, e.g. Cloudflare). Root cause: shipped runtime code statically
  imported the `virtual:arp-cms` module, which can't survive Vite's dependency
  optimization (esbuild can't resolve a plugin-provided virtual id) or SSR
  externalization. The resolved config is now injected as a Vite `define`
  constant (`__ARP_CMS_CONFIG__`) and read inline — no virtual module is
  imported by published code — with `ssr.noExternal` ensuring the runtime is
  bundled (and thus the define applied) in the SSR build. The 0.3.2
  `optimizeDeps` mitigations are removed.

## [0.3.2] - 2026-06-05

### Fixed

- Attempted fix for the registry-install build failure via
  `vite.optimizeDeps.exclude` + `vite.ssr.noExternal`. This worked on macOS but
  **not** on Linux/CI; superseded by 0.3.3, which removes the static virtual
  import entirely.

## [0.3.1] - 2026-06-05

### Changed

- Now published to the **public npm registry** (`registry.npmjs.org`) instead of
  GitHub Packages. Install with `npm install @arpsw/astro-cms` — no registry
  config or auth token required. No functional/code changes from 0.3.0.

## [0.3.0] - 2026-06-04

### Added

- `contentTypePaths` integration option and resolved-config field — per-content-type,
  per-locale URL prefixes (e.g. `{ post: { en: 'blog' } }`), mirroring the CMS
  `/config` `content_type_paths`. Page has no prefix (it lives at the site root).
- `contentTypePath(type, locale)` runtime helper that reads the configured prefix
  for a content type in a locale (returns `undefined` when unset).

### Notes

- Additive and backwards compatible — `contentTypePaths` defaults to `{}` when
  omitted, so existing sites need no changes.
- The CMS now also exposes `content_type_paths` from `GET /sites/{site}/config`
  (the `article_root_paths` alias is retained for the Post prefix).

## [0.2.1] - prior

- Fix: `makeTranslator` accepts a partial dictionary.

## [0.2.0] - prior

- Media helpers, UI-translation mechanism, and locale metadata.

## [0.1.0] - prior

- Initial release: CMS client, types, i18n resolution, `resolveRequest`, the
  `<CmsBlock>` dispatcher, and concrete config wiring for consumers.
