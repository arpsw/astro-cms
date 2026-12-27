/**
 * Data loaders for blocks that fetch their own data (post lists, webforms, ...).
 *
 * Such a block usually swallows a failed fetch and renders an empty state. By
 * then Astro has already streamed the response headers, so the block cannot
 * downgrade the cache policy, and one CMS hiccup pins the empty state at the
 * edge. The fix is to load the data in the route's frontmatter, where headers
 * can still change. Results are memoized per request, so the block reads what
 * the route already loaded and the CMS is called once.
 */
import type { Locale } from './types';

export interface BlockLoaderContext {
  /** Active locale; pass the same value from the route and the block. */
  locale: Locale;
  /** `Astro.url` */
  url: URL;
  /** `Astro.request`; results are shared by everything rendering this request. */
  request: Request;
}

export interface BlockLoaderResult<T> {
  /** The loaded data, or the loader's fallback when loading failed. */
  data: T;
  /** True when `load` threw: the response must not be cached. */
  failed: boolean;
}

export interface BlockLoaderDefinition<D, T> {
  /** CMS block type this loader belongs to, e.g. `posts_list`. */
  type: string;
  /**
   * Fetch the block's data. Let transient errors throw. Catch the outcomes that
   * are fine to cache (e.g. `CmsNotFoundError`) and return a value for them.
   */
  load: (data: D, ctx: BlockLoaderContext) => Promise<T>;
  /** What the block renders when `load` throws. */
  fallback: (data: D, ctx: BlockLoaderContext) => T;
}

export interface BlockLoader<D, T> {
  (data: D, ctx: BlockLoaderContext): Promise<BlockLoaderResult<T>>;
  readonly type: string;
}

/** Define a per-request memoized loader. The returned function never rejects because of `load`. */
export function defineBlockLoader<D, T>(
  definition: BlockLoaderDefinition<D, T>,
): BlockLoader<D, T> {
  const { type, load, fallback } = definition;
  const requests = new WeakMap<Request, Map<string, Promise<BlockLoaderResult<T>>>>();

  const run = async (data: D, ctx: BlockLoaderContext): Promise<BlockLoaderResult<T>> => {
    try {
      return { data: await load(data, ctx), failed: false };
    } catch (e) {
      console.warn(`[astro-cms] ${type} loader failed:`, e instanceof Error ? e.message : e);
      return { data: fallback(data, ctx), failed: true };
    }
  };

  const loader = (data: D, ctx: BlockLoaderContext): Promise<BlockLoaderResult<T>> => {
    let results = requests.get(ctx.request);
    if (!results) {
      results = new Map();
      requests.set(ctx.request, results);
    }
    const key = JSON.stringify([ctx.locale, data]);
    let result = results.get(key);
    if (!result) {
      result = run(data, ctx);
      results.set(key, result);
    }
    return result;
  };

  return Object.assign(loader, { type });
}

/**
 * Run the matching loader for every block, in parallel. Resolves to `false`
 * when any of them failed; the route should then call
 * `applyCacheHeaders(Astro.response.headers, 'error')`.
 */
export async function preloadBlocks(
  blocks: readonly { type: string; data?: unknown }[] | null | undefined,
  // `any`: loaders for different block types have unrelated data shapes.
  loaders: readonly BlockLoader<any, unknown>[],
  ctx: BlockLoaderContext,
): Promise<boolean> {
  const results = await Promise.all(
    (blocks ?? []).flatMap((block) =>
      loaders
        .filter((loader) => loader.type === block.type)
        .map((loader) => loader(block.data, ctx)),
    ),
  );
  return results.every((result) => !result.failed);
}
