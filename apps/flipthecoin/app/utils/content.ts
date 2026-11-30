/**
 * Whether a content item should be listed. Content v3 exposes `published` at the top
 * level; older data nested it under `meta`. Draft pages 404 at render time (see
 * `pages/blog/[post].vue`), so listings must not link them.
 */
export function isPostPublished(
  post:
    | { published?: boolean; meta?: { published?: boolean } }
    | null
    | undefined,
): boolean {
  return post?.published !== false && post?.meta?.published !== false;
}
