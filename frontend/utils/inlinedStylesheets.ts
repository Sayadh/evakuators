/**
 * Which `<link rel="stylesheet">` tags in a server-rendered `<head>` only
 * repeat CSS that is already inlined in that same `<head>`.
 *
 * Why this exists (2026-12-16, PageSpeed): Nuxt's `features.inlineStyles`
 * (on by default) copies the CSS of every component it rendered into `<style>`
 * tags, but still emits a `<link rel="stylesheet">` for each CSS chunk the
 * route imports. A city page had 15 of them, ~1 KB each, every one
 * render-blocking — over HTTP/1.1 that was ~1 s of a phone's first paint spent
 * downloading rules the page already had.
 *
 * The rule is deliberately the strictest one that works: a link is dropped
 * only when EVERY top-level rule of its file appears verbatim in the inlined
 * styles. A chunk that is even partly not inlined — a component that renders
 * only on the client (an empty state, a skeleton), a CSS import that is not a
 * `.vue` style — keeps its link, so nothing the page needs can go missing.
 * On the client nothing changes: Vite's preload helper adds and awaits any
 * stylesheet a chunk needs before that chunk runs, link or no link.
 *
 * Pure (no I/O) so it is unit-tested; the Nitro plugin
 * `server/plugins/dedupe-inlined-css.ts` supplies the file contents.
 */

const STYLESHEET_LINK = /<link\b[^>]*\brel="stylesheet"[^>]*>/g
const NUXT_CSS_HREF = /\bhref="(\/_nuxt\/[^"?#]+\.css)"/
const STYLE_BLOCK = /<style\b[^>]*>([\s\S]*?)<\/style>/g

/** Top-level rules of a minified stylesheet — `@media {…}` and `@keyframes {…}` stay whole. */
export function topLevelRules(css: string): string[] {
  const rules: string[] = []
  let depth = 0
  let start = 0
  for (let i = 0; i < css.length; i++) {
    const char = css[i]
    if (char === '{') depth++
    else if (char === '}') {
      depth--
      if (depth === 0) {
        const rule = css.slice(start, i + 1).trim()
        if (rule) rules.push(rule)
        start = i + 1
      }
    }
  }
  return rules
}

/** Every `/_nuxt/*.css` href linked as a stylesheet in these head chunks. */
export function linkedStylesheetHrefs(head: string[]): string[] {
  const hrefs = new Set<string>()
  for (const chunk of head) {
    for (const tag of chunk.match(STYLESHEET_LINK) ?? []) {
      const href = NUXT_CSS_HREF.exec(tag)?.[1]
      if (href) hrefs.add(href)
    }
  }
  return [...hrefs]
}

/**
 * The head with every fully-inlined stylesheet link removed.
 * `rulesFor` returns a file's rules, or `undefined` when it could not be read
 * — an unreadable file always keeps its link.
 */
export function dropInlinedStylesheets(
  head: string[],
  rulesFor: (href: string) => string[] | undefined,
): string[] {
  const inlined = new Set<string>()
  for (const chunk of head) {
    for (const match of chunk.matchAll(STYLE_BLOCK)) {
      for (const rule of topLevelRules(match[1] ?? '')) inlined.add(rule)
    }
  }
  if (inlined.size === 0) return head

  const isDuplicate = (tag: string): boolean => {
    const href = NUXT_CSS_HREF.exec(tag)?.[1]
    if (!href) return false
    const rules = rulesFor(href)
    return rules !== undefined && rules.length > 0 && rules.every((rule) => inlined.has(rule))
  }

  return head.map((chunk) => chunk.replace(STYLESHEET_LINK, (tag) => (isDuplicate(tag) ? '' : tag)))
}
