import {
  dropInlinedStylesheets,
  linkedStylesheetHrefs,
  topLevelRules,
} from '../../utils/inlinedStylesheets'

/**
 * Removes `<link rel="stylesheet">` tags whose CSS is already inlined in the
 * page — see `utils/inlinedStylesheets.ts` for why, and for the rule that
 * decides it (every rule of the file must already be on the page).
 *
 * File contents come from Nitro's own static handler (`$fetch` on a relative
 * URL never leaves the process) and are cached by href: the names are
 * content-hashed, so one href is one content for the life of the build. A
 * failed read is NOT cached and simply keeps the link — in `nuxt dev`, where
 * `/_nuxt/` belongs to Vite, that is every read, and the plugin is a no-op.
 */
const rulesCache = new Map<string, string[]>()

async function loadRules(href: string): Promise<string[] | undefined> {
  const cached = rulesCache.get(href)
  if (cached) return cached
  try {
    const css = await $fetch<string>(href, { responseType: 'text' })
    if (typeof css !== 'string' || css.length === 0) return undefined
    const rules = topLevelRules(css)
    rulesCache.set(href, rules)
    return rules
  } catch {
    return undefined
  }
}

export default defineNitroPlugin((nitroApp) => {
  // Kill switch, no rebuild needed: set it in the PM2 env and restart. For
  // comparing the page with and without this plugin, or if it ever misbehaves.
  if (process.env.DISABLE_CSS_LINK_DEDUPE === '1') return

  nitroApp.hooks.hook('render:html', async (html) => {
    const hrefs = linkedStylesheetHrefs(html.head)
    if (hrefs.length === 0) return

    const loaded = new Map<string, string[] | undefined>()
    await Promise.all(hrefs.map(async (href) => loaded.set(href, await loadRules(href))))

    html.head = dropInlinedStylesheets(html.head, (href) => loaded.get(href))
  })
})
