import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isPostPublished } from '../../app/utils/content';

// A post whose `series` has no matching series document produces a link to a
// series page that renders "not found" — and Nitro prerenders it, so the build
// ships a 200 page for a series that does not exist.
const root = process.cwd();

function frontmatter(file: string): string {
  const source = readFileSync(join(root, 'content/blog', file), 'utf8');
  return source.match(/^---\n([\s\S]*?)\n---/)?.[1] ?? '';
}

function field(frontmatter: string, name: string): string | undefined {
  return frontmatter
    .match(new RegExp(`^${name}:\\s*(.+)$`, 'm'))?.[1]
    ?.trim()
    .replace(/^['"]|['"]$/g, '');
}

const series = new Set(
  readdirSync(join(root, 'content/series'))
    .filter((file) => file.endsWith('.yml'))
    .map((file) => {
      const source = readFileSync(join(root, 'content/series', file), 'utf8');
      const slug = source.match(/^slug:\s*(.+)$/m)?.[1]?.trim();
      const locale = source.match(/^_locale:\s*(.+)$/m)?.[1]?.trim();
      return `${locale}/${slug}`;
    }),
);

const publishedPosts = readdirSync(join(root, 'content/blog'))
  .filter((file) => file.endsWith('.md'))
  .map((file) => ({ file, data: frontmatter(file) }))
  .filter(({ data }) => field(data, 'published') !== 'false');

describe('blog content', () => {
  it('treats drafts as unpublished wherever the flag is stored', () => {
    expect(isPostPublished({ published: false })).toBe(false);
    expect(isPostPublished({ meta: { published: false } })).toBe(false);
    expect(isPostPublished({ published: true })).toBe(true);
    expect(isPostPublished(undefined)).toBe(true);
  });

  it('only references series that exist for the post locale', () => {
    const missing = publishedPosts
      .filter(({ data }) => field(data, 'series'))
      .map(({ file, data }) => ({
        file,
        series: field(data, 'series'),
        locale: field(data, '_locale'),
      }))
      .filter(({ series: slug, locale }) => !series.has(`${locale}/${slug}`));

    expect(missing).toEqual([]);
  });
});
