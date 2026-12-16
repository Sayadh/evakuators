import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  dropInlinedStylesheets,
  linkedStylesheetHrefs,
  topLevelRules,
} from '../utils/inlinedStylesheets'

const link = (href: string) => `<link rel="stylesheet" href="${href}" crossorigin>`
const style = (css: string) => `<style>${css}</style>`

describe('topLevelRules', () => {
  it('keeps nested at-rules whole', () => {
    expect(topLevelRules('.a{x:1}@media (max-width:1px){.a{x:2}}@keyframes k{0%{o:0}to{o:1}}')).toEqual([
      '.a{x:1}',
      '@media (max-width:1px){.a{x:2}}',
      '@keyframes k{0%{o:0}to{o:1}}',
    ])
  })
})

describe('dropInlinedStylesheets', () => {
  const files: Record<string, string[]> = {
    '/_nuxt/Full.css': topLevelRules('.a{x:1}.b{y:2}'),
    '/_nuxt/Partial.css': topLevelRules('.a{x:1}.c{z:3}'),
  }
  const rulesFor = (href: string) => files[href]

  it('drops a link only when every rule is already inlined', () => {
    const head = [link('/_nuxt/Full.css') + link('/_nuxt/Partial.css') + style('.a{x:1}.b{y:2}')]
    const [out] = dropInlinedStylesheets(head, rulesFor)
    expect(out).not.toContain('Full.css')
    expect(out).toContain('Partial.css')
  })

  it('keeps a link it could not read, and links outside /_nuxt/', () => {
    const head = [link('/_nuxt/Unknown.css') + link('/fonts.css') + style('.a{x:1}')]
    expect(dropInlinedStylesheets(head, rulesFor)).toEqual(head)
  })

  it('changes nothing when the page has no inlined styles', () => {
    const head = [link('/_nuxt/Full.css')]
    expect(dropInlinedStylesheets(head, rulesFor)).toEqual(head)
  })

  it('lists only /_nuxt/ stylesheet hrefs', () => {
    expect(linkedStylesheetHrefs([link('/_nuxt/A.css') + link('/x.css') + '<link rel="preload" href="/_nuxt/B.css">'])).toEqual(['/_nuxt/A.css'])
  })
})

describe('listing pages: LCP image, heading order, sort select name', () => {
  const read = (path: string) => readFileSync(`${__dirname}/../${path}`, 'utf8')

  it('the card can load its photo eagerly at high priority', () => {
    const card = read('components/tow-truck/TowTruckCard.vue')
    expect(card).toContain(`:loading="priority ? 'eager' : 'lazy'"`)
    expect(card).toContain(`:fetchpriority="priority ? 'high' : undefined"`)
  })

  it.each([
    'pages/yerevan/[district].vue',
    'pages/regions/[region]/[city].vue',
    'components/vehicle-type/VehicleTypeListing.vue',
  ])('%s gives the list an h2 and prioritises its first photo', (file) => {
    const page = read(file)
    expect(page).toContain(`:heading="t('list.heading')"`)
    expect(page).toContain('prioritize-first')
  })

  it('the sort select has an accessible name', () => {
    expect(read('components/filters/TowTruckSort.vue')).toContain(`:aria-label="t('sort.label')"`)
  })
})
