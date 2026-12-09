import { expect, test } from '@playwright/test'
import { RENDER_WIDGET_FIXTURES } from '../src/rendering/fixtures'
import { defaultTextOutlineStyles } from '../src/utils/textOutlineStyles'
import { compileRenderStyles } from '../src/rendering/themeCssCompiler'

const widgets = Object.values(RENDER_WIDGET_FIXTURES).map((widget, index) => ({
  ...structuredClone(widget),
  id: `visual-${index}`,
}))

const compiledTheme = compileRenderStyles({
  theme: {
    fonts: { googleFonts: [{ family: 'Source Sans 3', variants: ['300', '400', '500', '600', '700'], display: 'swap' }] },
    customCss: `
      body{color:#172033;background:#f8fafc;font-family:"Source Sans 3",ui-sans-serif,system-ui,-apple-system,sans-serif}
      h1{font-size:41px;line-height:44px;font-weight:600}h1,h2{margin-bottom:11px}h2{font-size:36px;line-height:43px;font-weight:500}
      h3{font-size:22px;line-height:26px;font-weight:600;margin-top:22px}h3,p{margin-bottom:11px}p{font-size:16px;line-height:22px;font-weight:300}
      ul{list-style-type:disc}ol,ul{margin-top:11px;margin-bottom:11px;padding-left:1.5em}ol{list-style-type:decimal}li{font-size:16px;line-height:22px;font-weight:300}
      a{color:#2563eb;text-decoration:none}a:hover{text-decoration:underline}.main-layout-wrapper{padding:24px;background:white}
      .widget-item{margin-bottom:18px}.content-widget,.content-card-widget,.banner-widget,.bio-widget,.hero-widget,.section-widget{padding:16px;border:1px solid #dbe3ef;border-radius:8px}
      .content-card-header,.form-description,.news-excerpt{margin:0}
      h1,h2,h3{color:#123e68}a{color:#1264a3}.news-items{grid-template-columns:repeat(auto-fit,minmax(220px,1fr))}
    `,
  },
})

const model = {
  layout: 'main_layout',
  slots: { header: [], navbar: [], hero: [], main: widgets, sidebar: [], footer: [] },
  context: { preview: true as const },
  themeCss: compiledTheme.css,
  fontUrl: compiledTheme.fontUrl,
}

const designerModel = {
  ...model,
  designer: {
    catalog: {
      layouts: [{ key: 'main_layout', slots: [{ name: 'main', label: 'Main content' }] }],
      designGroups: [{ id: 'content-group', label: 'Content', widgetTypes: ['easy_widgets.ContentWidget'], slots: ['main'], parts: [], elements: [{ id: 'content-heading', label: 'Heading', element: 'h2' }], assetKeys: [] }],
    },
    texts: {}, images: {}, assets: [],
  },
}

const viewports = [
  { name: 'mobile', width: 375, height: 900 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'desktop', width: 1440, height: 1000 },
]

const openRender = async (page, renderModel) => {
  if (new URL(page.url()).pathname !== '/__render-frame') {
    await page.goto('/__render-frame')
  }
  await page.locator('html[data-eceee-render-frame-ready="true"]').waitFor({ state: 'attached' })
  await page.evaluate((nextModel) => {
    window.dispatchEvent(new MessageEvent('message', {
      source: window,
      data: { source: 'eceee-render-host', action: 'render', model: nextModel },
    }))
  }, renderModel)
  await expect(page.locator('.site-renderer')).toBeVisible()
}

const expectCanonicalStyles = async (page) => {
  const renderStyles = page.locator('style[data-eceee-render-css]')
  await expect(renderStyles).toHaveCount(1)
  expect(await renderStyles.textContent()).toBe(compiledTheme.css)
  await expect(page.locator('link[data-eceee-render-font]')).toHaveCount(1)
}

test('banner links cover the banner while text links and keyboard focus remain reachable', async ({ page }) => {
  const theme = compileRenderStyles({})
  for (const width of [1440, 375]) {
    await page.setViewportSize({ width, height: 900 })
    await openRender(page, {
      layout: 'main_layout', themeCss: theme.css, context: { preview: true },
      slots: { main: [{ id: 'linked-banner', type: 'easy_widgets.BannerWidget', config: {
        bannerMode: 'text', textContent: '<h3>Proceedings</h3><p><a href="/details/">Details</a></p>',
        link: { type: 'external', url: 'https://www.eceee.org/', label: 'Visit eceee' },
      } }] },
    })
    const banner = page.locator('.banner-widget')
    const box = await banner.boundingBox()
    const link = page.getByRole('link', { name: 'Visit eceee' })
    const linkBox = await link.boundingBox()
    expect(linkBox!.width).toBeCloseTo(box!.width, 0)
    expect(linkBox!.height).toBeCloseTo(box!.height, 0)
    await expect(link).toHaveAttribute('href', 'https://www.eceee.org/')
    const details = page.getByRole('link', { name: 'Details', exact: true })
    const detailsBox = await details.boundingBox()
    expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('a')?.getAttribute('href'), {
      x: detailsBox!.x + detailsBox!.width / 2, y: detailsBox!.y + detailsBox!.height / 2,
    })).toBe('/details/')
    await details.focus()
    await details.press('Tab')
    await expect(link).toBeFocused()
    expect(await link.evaluate(element => getComputedStyle(element).outlineStyle)).toBe('solid')
    await link.press('Enter')
    await expect(page).toHaveURL(/__render-frame$/)
  }
})

test('background-only banners keep their height after the last text is cleared', async ({ page }) => {
  const theme = compileRenderStyles({})
  const banner = structuredClone(RENDER_WIDGET_FIXTURES['easy_widgets.BannerWidget'])
  banner.config = {
    bannerMode: 'header', headerContent: 'Temporary text', backgroundColor: '#123456',
    backgroundImageUrl: 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="800" height="140"%3E%3Crect width="100%25" height="100%25" fill="%23f0a000"/%3E%3C/svg%3E',
  }
  const renderModel = {
    layout: 'main_layout', themeCss: theme.css, context: { preview: true },
    slots: { main: [banner] },
  }
  await openRender(page, renderModel)
  await expect(page.locator('.banner-text')).toHaveText('Temporary text')

  banner.config.headerContent = ''
  await openRender(page, renderModel)
  await expect(page.locator('.banner-text')).toBeEmpty()
  await expect(page.locator('.banner-widget')).toBeVisible()
  await expect(page.locator('.banner-widget')).toHaveCSS('height', '140px')
  await expect(page.locator('.banner-widget')).toHaveCSS('background-color', 'rgb(18, 52, 86)')
  await expect(page.locator('.banner-background')).toBeVisible()
  await expect(page.locator('.banner-background')).toHaveCSS('height', '140px')
  await expect(page.locator('.banner-background')).toHaveCSS('background-image', /data:image\/svg\+xml/)
})

test('banner palette colors and outlines override theme typography in the render frame', async ({ page }) => {
  const theme = compileRenderStyles({ theme: {
    colors: { paper: '#ffffff', ocean: '#082f49' }, textOutlineStyles: defaultTextOutlineStyles(),
    customCss: '.cms-content h2,.cms-content h3,.cms-content p{color:#b91c1c}',
  } })
  await openRender(page, {
    layout: 'main_layout', themeCss: theme.css,
    context: { preview: true, componentStyles: { passthrough: { template: '{{passthru}}' } } },
    slots: { main: [{ id: 'banner-colors', type: 'easy_widgets.BannerWidget', config: {
      bannerMode: 'text', textContent: '<h3>Readable heading</h3><p>Readable body</p>',
      textColor: 'paper', backgroundColor: 'ocean', textOutline: 'dark', componentStyle: 'passthrough',
    } }] },
  })
  await expect(page.locator('.banner-widget')).toHaveCSS('background-color', 'rgb(8, 47, 73)')
  for (const tag of ['h3', 'p']) {
    await expect(page.locator(`.banner-text ${tag}`)).toHaveCSS('color', 'rgb(255, 255, 255)')
    await expect(page.locator(`.banner-text ${tag}`)).not.toHaveCSS('text-shadow', 'none')
  }
})

for (const viewport of viewports) {
  test(`two-column spacing follows widget siblings at ${viewport.name}`, async ({ page }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height })
    const content = (id) => ({ id, type: 'easy_widgets.ContentWidget', config: { content: '<p>Section content</p>' } })
    const columns = (id, left = [content(`${id}-left`)]) => ({
      id, type: 'easy_widgets.TwoColumnsWidget',
      config: { layoutStyle: '3:3', slots: { left, right: [content(`${id}-right`)] } },
    })
    const section = {
      id: 'section', type: 'easy_widgets.SectionWidget',
      config: { slots: { content: [columns('nested-columns'), content('section-content')] } },
    }
    await openRender(page, {
      layout: 'main_layout',
      context: { preview: true, componentStyles: { wrappedColumns: { template: '<section class="custom-columns">{{{content}}}</section>' } } },
      themeCss: compileRenderStyles({}).css,
      slots: { main: [
        columns('before-section'),
        section,
        columns('last-columns', [columns('columns-in-column'), content('after-nested-columns')]),
      ], sidebar: [{
        ...columns('wrapped-last-columns'),
        config: { ...columns('wrapped-last-columns').config, componentStyle: 'wrappedColumns' },
      }] },
    })

    const beforeSection = page.locator('[data-widget-id="before-section"] > .two-columns-widget')
    await expect(beforeSection).toHaveCSS('margin-bottom', '30px')
    const columnsBox = await beforeSection.boundingBox()
    const sectionBox = await page.locator('[data-widget-id="section"]').boundingBox()
    expect(sectionBox.y - (columnsBox.y + columnsBox.height)).toBe(30)
    await expect(page.locator('[data-widget-id="nested-columns"] > .two-columns-widget')).toHaveCSS('margin-bottom', '30px')
    await expect(page.locator('[data-widget-id="last-columns"] > .two-columns-widget')).toHaveCSS('margin-bottom', '0px')
    await expect(page.locator('[data-widget-id="columns-in-column"] > .two-columns-widget')).toHaveCSS('margin-bottom', '0px')
    await expect(page.locator('[data-widget-id="wrapped-last-columns"] .two-columns-widget')).toHaveCSS('margin-bottom', '0px')
  })

  test(`editor and designer render the shared fixtures at ${viewport.name}`, async ({ page }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height })
    await openRender(page, model)
    await expect(page.locator('.content-card-header').first()).toHaveCSS('margin', '0px')
    await expect(page.locator('.form-description').first()).toHaveCSS('margin', '0px')
    await expect(page.locator('.news-excerpt').first()).toHaveCSS('margin', '0px')
    await expect(page.locator('.table-caption').first()).toHaveCSS('text-align', 'left')
    const documentWidth = await page.evaluate(() => ({
      client: document.documentElement.clientWidth,
      scroll: document.documentElement.scrollWidth,
    }))
    expect(documentWidth.scroll).toBe(documentWidth.client)
    await expectCanonicalStyles(page)

    await openRender(page, designerModel)
    await expect(page.locator('.designer-preview')).toBeVisible()
    await expectCanonicalStyles(page)
  })
}
