import { describe, expect, it, vi } from 'vitest';
import { buildPublishedPageModel, buildThemeErrorPageModel, normalizeHostname, type Page, type PageReader, type PublishedObject, type PublishedObjectQuery, type ReadDb, type Theme, type Version, type Widget } from '../src/model';

const page = (values: Partial<Page> & Pick<Page, 'id' | 'tenant_id' | 'parent_id' | 'slug' | 'title'>): Page => ({
  hostnames: [],
  path_pattern: '',
  enable_css_injection: true,
  page_css_variables: {},
  page_custom_css: '',
  ...values,
});
const version = (values: Partial<Version> & Pick<Version, 'id' | 'page_id'>): Version => ({
  meta_title: '',
  meta_description: '',
  code_layout: '',
  widgets: {},
  theme_id: null,
  enable_css_injection: true,
  page_css_variables: {},
  page_custom_css: '',
  ...values,
});
const root = page({ id: '1', tenant_id: '7', parent_id: null, slug: 'silent', title: 'Home', hostnames: ['example.org'] });
const child = page({ id: '2', tenant_id: '7', parent_id: '1', slug: 'news', title: 'News' });
const article = page({ id: '3', tenant_id: '7', parent_id: '2', slug: 'story', title: 'Story' });
const versions: Record<string, Version> = {
  '1': version({
    id: '8', page_id: '1', code_layout: 'main_layout', theme_id: '20',
    widgets: {
      header: [{ id: 'root-header', type: 'easy_widgets.HeaderWidget', inheritanceLevel: -1, config: {} }],
      sidebar: [{ id: 'root-side', type: 'easy_widgets.HeadlineWidget', inheritanceLevel: -1, config: { content: 'Root sidebar' } }],
    },
  }),
  '2': version({
    id: '9', page_id: '2',
    widgets: { sidebar: [{ id: 'parent-side', type: 'easy_widgets.HeadlineWidget', inheritanceLevel: -1, config: { content: 'Parent sidebar' } }] },
  }),
  '3': version({
    id: '10', page_id: '3', meta_title: 'Published story', meta_description: 'Description',
    page_css_variables: { spacing: '2rem' }, page_custom_css: '.story { color: red; }',
    widgets: {
      main: [{ type: 'easy_widgets.ContentWidget', config: { content: '<p>Hello</p>', component_style: 'card' } }],
      sidebar: [{ id: 'local-side', type: 'easy_widgets.HeadlineWidget', inheritanceBehavior: 'insert_before_parent', config: { content: 'Local sidebar' } }],
    },
  }),
};
const theme: Theme = {
  id: '20', tenant_id: '7', name: 'Public', fonts: { google_fonts: [{ family: 'Open Sans', variants: ['400', '700'], display: 'swap' }] },
  colors: { primary: '#123456' }, css_variables: {},
  design_groups: {}, html_elements: {}, sync_version: 1, updated_at: '2026-01-01T00:00:00Z',
  component_styles: { card: { template: '<article>{{{content}}}</article>', css: { default: '.card { padding: 1rem; }', sm: '.card { padding: 2rem; }' } } },
  image_styles: {}, gallery_styles: {}, carousel_styles: {}, breakpoints: { sm: 700 }, custom_css: 'body { margin: 0; }',
};
const reader: PageReader = {
  root: async hostname => hostname === 'example.org' ? root : null,
  child: async (parent, tenant, slug) => [child, article].find(candidate => candidate.parent_id === parent && candidate.tenant_id === tenant && candidate.slug === slug) ?? null,
  version: async (id, at) => at >= new Date('2026-01-01') && at < new Date('2027-01-01') ? versions[id] ?? null : null,
  theme: async (id, tenant) => id === theme.id && tenant === theme.tenant_id ? theme : null,
  defaultTheme: async tenant => tenant === theme.tenant_id ? theme : null,
  publishedPageReferences: async () => [],
  publishedNavigationPages: async () => [],
  publicMedia: async () => ({ files: [], collections: {} }),
  publishedObjects: async () => [],
};
const db: ReadDb = { withSnapshot: async read => read(reader) };

describe('public resolution', () => {
  it('passes named image styles and the saved widget title to the public renderer', async () => {
    const partners = { template: '<h4>{{title}}</h4>', variables: { title: 'Style default' } };
    const imageReader: PageReader = {
      ...reader,
      theme: async () => ({ ...theme, image_styles: { partners } }),
      version: async (id, at) => id === article.id ? version({
        ...versions[id], widgets: { main: [{
          id: 'partners', type: 'easy_widgets.ImageWidget',
          config: { title: 'Our 2027 Partners', imageStyle: 'partners', image: { url: '/partner.png' } },
        }] },
      }) : reader.version(id, at),
    };
    const model = await buildPublishedPageModel({ withSnapshot: async read => read(imageReader) },
      'example.org', '/news/story', new Date('2026-06-01'));
    expect(model?.context.imageStyles?.partners).toEqual(partners);
    expect(model?.slots.main[0].config.title).toBe('Our 2027 Partners');
    expect(model?.slots.main[0].config.imageStyle).toBe('partners');
  });

  it('resolves News Flash priority and latest stories with the configured detail path', async () => {
    const item = (id: string, priority = false): PublishedObject => ({
      id, title: `Story ${id}`, slug: `story-${id}`,
      objectType: { id: '8', name: 'article', label: 'Article', pluralLabel: 'Articles' },
      data: { newsPriority: priority }, widgets: {}, metadata: {},
      publishDate: '2026-05-01T00:00:00Z', isFeatured: false,
    });
    const publishedObjects = vi.fn(async (query: PublishedObjectQuery) => query.newsPriorityOnly
      ? [item('0', true)] : [item('3'), item('2'), item('1')]);
    const flashReader: PageReader = {
      ...reader, publishedObjects,
      version: async (id, at) => id === child.id ? version({
        id: '11', page_id: child.id, widgets: { main: [{
          id: 'flash', type: 'easy_widgets.NewsFlashWidget',
          config: { objectTypes: ['article'], newsPagePath: '/updates/' },
        }] },
      }) : reader.version(id, at),
    };
    const model = await buildPublishedPageModel({ withSnapshot: async read => read(flashReader) },
      'example.org', '/news', new Date('2026-06-01'));
    expect(model?.slots.main[0].data?.items).toMatchObject([
      { id: '0', path: '/updates/story-0/' }, { id: '3', path: '/updates/story-3/' }, { id: '2', path: '/updates/story-2/' },
    ]);
    expect(publishedObjects).toHaveBeenNthCalledWith(1, expect.objectContaining({ newsPriorityOnly: true, limit: 1 }), '7', expect.any(Date));
  });

  it('preserves News Flash placeholder data if its optional feed fails', async () => {
    const flashReader: PageReader = {
      ...reader, publishedObjects: async () => { throw new Error('temporarily unavailable'); },
      version: async (id, at) => id === child.id ? version({
        id: '11', page_id: child.id, widgets: { main: [{
          id: 'flash', type: 'easy_widgets.NewsFlashWidget', config: {},
        }] },
      }) : reader.version(id, at),
    };
    const model = await buildPublishedPageModel({ withSnapshot: async read => read(flashReader) },
      'example.org', '/news', new Date('2026-06-01'));
    expect(model?.slots.main[0].data).toEqual({ status: 'error', items: [] });
  });

  it('normalizes hosts', () => {
    expect(normalizeHostname(' Example.ORG:8443 ')).toBe('example.org');
    expect(normalizeHostname('evil.org/path')).toBeNull();
  });

  it('resolves layout, theme and a hierarchy to a serializable public model', async () => {
    const model = await buildPublishedPageModel(db, 'example.org:3000', '/news/story/', new Date('2026-06-01'));
    expect(model?.matchedPath).toBe('/news/story');
    expect(model?.layout).toBe('mainLayout');
    expect(model?.context).toMatchObject({ mode: 'public', preview: false, tenantId: '7', siteId: '1', pageId: '3', versionId: '10' });
    expect(model?.slots.main[0].config.content).toBe('<p>Hello</p>');
    expect(model?.themeCss).toContain('--primary: #123456');
    expect(model?.themeCss).toContain('--spacing: 2rem');
    expect(model?.themeCss).toContain('.card { padding: 1rem; }');
    expect(model?.fontUrl).toContain("family=Open+Sans:wght@400;700&display=swap");
    expect(model?.themeCss).not.toContain('@import');
    expect(model?.themeCss).toContain('@media (min-width: 700px)');
    expect(JSON.parse(JSON.stringify(model))).toEqual(model);
  });

  it('resolves a published descendant when the hostname root is not currently published', async () => {
    const descendantReader: PageReader = {
      ...reader,
      version: async (id, at) => id === root.id ? null : reader.version(id, at),
    };

    const model = await buildPublishedPageModel(
      { withSnapshot: async read => read(descendantReader) },
      'example.org',
      '/news',
      new Date('2026-06-01'),
    );

    expect(model?.context).toMatchObject({ siteId: root.id, pageId: child.id, versionId: versions[child.id].id });
    expect(model?.slots.sidebar[0]).toMatchObject({ id: 'parent-side' });
  });

  it('renders published sibling subsites as absolute navbar links on their first registered hostname', async () => {
    const navbarReader: PageReader = {
      ...reader,
      root: async hostname => hostname === 'example.localhost' ? { ...root, hostnames: ['example.localhost'] } : null,
      version: async (id, at) => id === root.id ? version({
        ...versions[root.id],
        widgets: { navbar: [{ id: 'nav', type: 'easy_widgets.NavbarWidget', config: { menuItems: [
          { linkData: { type: 'internal', pageId: '40', label: 'Summer Study', anchor: 'programme' } },
          { linkData: { type: 'internal', pageId: '41', label: 'Industry' } },
          { linkData: { type: 'internal', pageId: child.id, label: 'Local' } },
          { linkData: { type: 'internal', pageId: '42', label: 'Draft', publisherResolved: true } },
          { linkData: { type: 'internal', pageId: '43', label: 'Unhosted' } },
          { linkData: { type: 'internal', pageId: '44', label: 'Public subsite' } },
        ] } }] },
      }) : reader.version(id, at),
      publishedPageReferences: async () => [
        { id: '40', cached_path: '/', root_id: '40', root_hostnames: ['summerstudy.localhost', 'alias.localhost'] },
        { id: '41', cached_path: '/news/', root_id: '50', root_hostnames: ['industry.localhost'] },
        { id: child.id, cached_path: '/news/', root_id: root.id, root_hostnames: root.hostnames },
        { id: '43', cached_path: '/', root_id: '43', root_hostnames: ['default'] },
        { id: '44', cached_path: '/', root_id: '44', root_hostnames: ['summerstudy.eceee.org'] },
      ],
    };

    const model = await buildPublishedPageModel({ withSnapshot: async read => read(navbarReader) },
      'example.localhost:10115', '/', new Date('2026-06-01'));
    const links = (model?.slots.navbar[0].config.menuItems as { linkData: Record<string, unknown> }[])
      .map(item => item.linkData);
    expect(links).toMatchObject([
      { resolvedUrl: 'http://summerstudy.localhost:10115/#programme', isPublished: true, publisherResolved: true },
      { resolvedUrl: 'http://industry.localhost:10115/news/', isPublished: true },
      { resolvedUrl: '/news/', isPublished: true },
      { isActive: false, isPublished: false },
      { isActive: false, isPublished: false },
      { resolvedUrl: 'https://summerstudy.eceee.org/', isPublished: true },
    ]);
    expect(links[3]).not.toHaveProperty('publisherResolved');
  });

  it('resolves banner picker links within the tenant snapshot and disables unpublished destinations', async () => {
    const bannerReader: PageReader = {
      ...reader,
      version: async (id, at) => id === root.id ? version({ ...versions[root.id], widgets: { main: [
        { id: 'local-banner', type: 'easy_widgets.BannerWidget', config: { textContent: 'Local', link: { type: 'internal', pageId: child.id, anchor: 'papers' } } },
        { id: 'subsite-banner', type: 'easy_widgets.BannerWidget', config: { textContent: 'Subsite', link: { type: 'internal', page_id: '40' } } },
        { id: 'draft-banner', type: 'easy_widgets.BannerWidget', config: { textContent: 'Draft', link: { type: 'internal', pageId: '42', resolvedUrl: '/stale/' } } },
        { id: 'external-banner', type: 'easy_widgets.BannerWidget', config: { textContent: 'External', link: { type: 'external', url: 'https://external.example/', targetBlank: true } } },
      ] } }) : reader.version(id, at),
      publishedPageReferences: async (ids, tenant) => {
        expect(tenant).toBe(root.tenant_id);
        expect(ids).toEqual(expect.arrayContaining([child.id, '40', '42']));
        return [
          { id: child.id, cached_path: '/news/', root_id: root.id, root_hostnames: root.hostnames },
          { id: '40', cached_path: '/', root_id: '40', root_hostnames: ['summerstudy.eceee.org'] },
        ];
      },
    };
    const model = await buildPublishedPageModel({ withSnapshot: async read => read(bannerReader) }, 'example.org', '/', new Date('2026-06-01'));
    expect(model?.slots.main.map(widget => widget.config.link)).toMatchObject([
      { resolvedUrl: '/news/#papers', isPublished: true },
      { resolvedUrl: 'https://summerstudy.eceee.org/', isPublished: true },
      { isActive: false, isPublished: false },
      { type: 'external', url: 'https://external.example/', targetBlank: true },
    ]);
    expect(model?.slots.main[2].config.link).not.toHaveProperty('resolvedUrl');
  });

  it('renders an exact theme special route before a CMS page at the same path', async () => {
    const specialTheme: Theme = {
      ...theme,
      layouts: {
        schema_version: 1,
        default_layout_key: 'main_layout',
        items: [{
          id: 'layout-main',
          key: 'main_layout',
          label: 'Main',
          status: 'active',
          root: { id: 'slot-main', type: 'slot', slot_key: 'main', children: [] },
          slots: { main: {} },
        }],
        special_pages: [{
          id: 'special-login',
          key: 'login',
          label: 'Log in',
          kind: 'route',
          route: 'login',
          layout_key: 'main_layout',
          widgets: { main: [{ id: 'login-copy', type: 'easy_widgets.ContentWidget', config: { content: '<p>Theme login</p>' } }] },
        }],
      },
    };
    const childLookup = vi.fn(reader.child);
    const specialReader: PageReader = {
      ...reader,
      child: childLookup,
      root: async () => page({
        ...root,
        enable_css_injection: true,
        page_css_variables: { pageOnly: 'red' },
        page_custom_css: '.root-only { color: red; }',
      }),
      version: async (id, at) => {
        const selected = await reader.version(id, at);
        return id === root.id && selected ? version({
          ...selected,
          page_css_variables: { versionOnly: 'blue' },
          page_custom_css: '.version-only { color: blue; }',
        }) : selected;
      },
      theme: async () => specialTheme,
    };

    const model = await buildPublishedPageModel(
      { withSnapshot: async read => read(specialReader) },
      'example.org',
      '/login/',
      new Date('2026-06-01'),
    );

    expect(childLookup).not.toHaveBeenCalled();
    expect(model).toMatchObject({
      title: 'Log in',
      layout: 'mainLayout',
      matchedPath: '/login',
      remainingPath: '',
      context: { pageId: root.id, versionId: versions[root.id].id, simulatedPath: '/login/' },
    });
    expect(model?.slots.main[0]).toMatchObject({ id: 'login-copy', config: { content: '<p>Theme login</p>' } });
    expect(model?.themeCss).not.toContain('--pageOnly');
    expect(model?.themeCss).not.toContain('--versionOnly');
    expect(model?.themeCss).not.toContain('.root-only');
    expect(model?.themeCss).not.toContain('.version-only');
  });

  it('builds the requested theme-owned error page without a legacy CMS page', async () => {
    const errorTheme: Theme = {
      ...theme,
      layouts: {
        schema_version: 1,
        default_layout_key: 'main_layout',
        items: [{
          id: 'layout-error',
          key: 'error_layout',
          label: 'Error',
          status: 'active',
          root: { id: 'slot-message', type: 'slot', slot_key: 'message', children: [] },
          slots: { message: {} },
        }],
        special_pages: [{
          id: 'error-404',
          key: 'error_404',
          label: '404 — Page not found',
          kind: 'error',
          status_code: 404,
          route: '',
          layout_key: 'error_layout',
          widgets: { message: [{ id: 'error-copy', type: 'easy_widgets.HeadlineWidget', config: { content: 'Not found' } }] },
        }],
      },
    };
    const errorReader: PageReader = { ...reader, theme: async () => errorTheme };

    const model = await buildThemeErrorPageModel(
      { withSnapshot: async read => read(errorReader) },
      'example.org',
      404,
      new Date('2026-06-01'),
    );

    expect(model).toMatchObject({
      title: '404 — Page not found',
      layout: 'errorLayout',
      matchedPath: '/404',
      context: { versionId: versions[root.id].id, simulatedPath: '/404/' },
    });
    expect(model?.slots.message[0]).toMatchObject({ id: 'error-copy', config: { content: 'Not found' } });
    expect(await buildThemeErrorPageModel(
      { withSnapshot: async read => read(errorReader) },
      'example.org',
      500,
      new Date('2026-06-01'),
    )).toBeNull();
  });

  it('uses manifest error defaults for themes saved before special pages existed', async () => {
    const legacyTheme: Theme = {
      ...theme,
      layouts: {
        schema_version: 1,
        default_layout_key: 'main_layout',
        items: [{
          id: 'layout-error',
          key: 'error_layout',
          label: 'Error',
          status: 'active',
          root: { id: 'slot-message', type: 'slot', slot_key: 'message', children: [] },
          slots: { visual: {}, message: {}, actions: {} },
        }],
      },
    };
    const legacyThemeReader: PageReader = { ...reader, theme: async () => legacyTheme };

    const model = await buildThemeErrorPageModel(
      { withSnapshot: async read => read(legacyThemeReader) },
      'example.org',
      404,
      new Date('2026-06-01'),
    );

    expect(model).toMatchObject({ title: '404 — Page not found', layout: 'errorLayout' });
    expect(model?.slots.message.map(widget => widget.type)).toEqual([
      'easy_widgets.HeadlineWidget',
      'easy_widgets.ContentWidget',
    ]);
  });

  it('never serves dormant legacy error-page children as successful CMS routes', async () => {
    const childLookup = vi.fn(reader.child);
    const legacyReader: PageReader = { ...reader, child: childLookup };

    const model = await buildPublishedPageModel(
      { withSnapshot: async read => read(legacyReader) },
      'example.org',
      '/404',
      new Date('2026-06-01'),
    );

    expect(model).toBeNull();
    expect(childLookup).not.toHaveBeenCalled();
  });

  it('does not expose special routes when the site root has no published version', async () => {
    const unpublishedTheme: Theme = {
      ...theme,
      layouts: {
        schema_version: 1,
        default_layout_key: 'main_layout',
        items: [{
          id: 'layout-main',
          key: 'main_layout',
          label: 'Main',
          status: 'active',
          root: { id: 'slot-main', type: 'slot', slot_key: 'main', children: [] },
          slots: { main: {} },
        }],
        special_pages: [{
          id: 'special-login',
          key: 'login',
          label: 'Log in',
          kind: 'route',
          route: 'login',
          layout_key: 'main_layout',
          widgets: {},
        }],
      },
    };
    const unpublishedReader: PageReader = {
      ...reader,
      version: async () => null,
      defaultTheme: async () => unpublishedTheme,
    };

    expect(await buildPublishedPageModel(
      { withSnapshot: async read => read(unpublishedReader) },
      'example.org',
      '/login',
      new Date('2026-06-01'),
    )).toBeNull();
  });

  it('reads page versions sequentially on the shared snapshot client', async () => {
    let versionReadInFlight = false;
    const sequentialReader: PageReader = {
      ...reader,
      version: async (id, at) => {
        if (versionReadInFlight) throw new Error('concurrent version read');
        versionReadInFlight = true;
        await Promise.resolve();
        try {
          return await reader.version(id, at);
        } finally {
          versionReadInFlight = false;
        }
      },
    };

    const model = await buildPublishedPageModel(
      { withSnapshot: async read => read(sequentialReader) },
      'example.org',
      '/news/story',
      new Date('2026-06-01'),
    );

    expect(model?.context.versionId).toBe('10');
  });

  it('applies the public renderer inheritance behavior and ordering across ancestors', async () => {
    const model = await buildPublishedPageModel(db, 'example.org', '/news/story', new Date('2026-06-01'));
    expect(model?.slots.header).toEqual([expect.objectContaining({ id: 'root-header', inheritedFrom: { id: '1', title: 'Home', depth: 2 } })]);
    expect(model?.slots.sidebar.map(widget => widget.id)).toEqual(['local-side', 'root-side', 'parent-side']);
    expect(model?.slots.sidebar[2].inheritedFrom).toEqual({ id: '2', title: 'News', depth: 1 });
  });

  it('does not publish ancestor widgets when the theme slot disables inheritance', async () => {
    const policyTheme: Theme = {
      ...theme,
      layouts: {
        schema_version: 1,
        default_layout_key: 'main_layout',
        items: [{
          id: '00000000-0000-4000-8000-000000000001',
          key: 'main_layout',
          label: 'Main',
          status: 'active',
          root: { id: '00000000-0000-4000-8000-000000000002', type: 'slot', slot_key: 'main', children: [] },
          slots: { main: { allows_inheritance: false } },
        }],
      },
    };
    const policyReader: PageReader = {
      ...reader,
      theme: async () => policyTheme,
      version: async (id, at) => {
        const selected = await reader.version(id, at);
        if (!selected) return null;
        if (id === root.id) return version({ ...selected, widgets: { main: [{ id: 'ancestor-main', type: 'easy_widgets.ContentWidget', inheritanceLevel: -1, config: {} }] } });
        if (id === article.id) return version({ ...selected, widgets: {} });
        return selected;
      },
    };

    const model = await buildPublishedPageModel({ withSnapshot: async read => read(policyReader) }, 'example.org', '/news/story', new Date('2026-06-01'));

    expect(model?.slots.main).toEqual([]);
  });

  it('uses replacement and type policies for inherited public widgets', async () => {
    const policyTheme: Theme = {
      ...theme,
      layouts: {
        schema_version: 1,
        default_layout_key: 'main_layout',
        items: [{
          id: '00000000-0000-4000-8000-000000000011',
          key: 'main_layout',
          label: 'Main',
          status: 'active',
          root: { id: '00000000-0000-4000-8000-000000000012', type: 'slot', slot_key: 'header', children: [] },
          slots: { header: { allows_inheritance: true, allow_merge: false, inheritable_types: ['easy_widgets.HeaderWidget'] } },
        }],
      },
    };
    const policyReader: PageReader = {
      ...reader,
      theme: async () => policyTheme,
      version: async (id, at) => {
        const selected = await reader.version(id, at);
        if (!selected) return null;
        if (id === root.id) return version({ ...selected, widgets: { header: [
          { id: 'allowed-parent', type: 'easy_widgets.HeaderWidget', inheritanceLevel: -1, config: {} },
          { id: 'blocked-parent', type: 'easy_widgets.ContentWidget', inheritanceLevel: -1, config: {} },
        ] } });
        if (id === article.id) return version({ ...selected, widgets: { header: [{ id: 'local-header', type: 'easy_widgets.HeaderWidget', config: {} }] } });
        return selected;
      },
    };

    const model = await buildPublishedPageModel({ withSnapshot: async read => read(policyReader) }, 'example.org', '/news/story', new Date('2026-06-01'));

    expect(model?.slots.header.map(widget => widget.id)).toEqual(['local-header']);
  });

  it('filters scheduled, expired and non-inheritable widgets', async () => {
    const scheduledReader = {
      ...reader,
      version: async (id: string, at: Date) => {
        const selected = await reader.version(id, at);
        if (id !== '1' || !selected) return selected;
        return version({ ...selected, widgets: { header: [
          { id: 'local-only', type: 'easy_widgets.HeaderWidget', inheritanceLevel: 0, config: {} },
          { id: 'future', type: 'easy_widgets.HeaderWidget', inheritanceLevel: -1, publishEffectiveDate: '2026-07-01T00:00:00Z', config: {} },
        ] } });
      },
    };
    const model = await buildPublishedPageModel({ withSnapshot: async read => read(scheduledReader) }, 'example.org', '/news/story', new Date('2026-06-01'));
    expect(model?.slots.header).toEqual([]);
  });

  it('filters unpublished and scheduled widgets inside recursive container slots', async () => {
    const nestedReader = {
      ...reader,
      version: async (id: string, at: Date) => {
        const selected = await reader.version(id, at);
        if (id !== article.id || !selected) return selected;
        return version({ ...selected, widgets: { main: [{
          id: 'section',
          type: 'easy_widgets.SectionWidget',
          config: { slots: { content: [
            { id: 'visible', type: 'easy_widgets.HeadlineWidget', config: { content: 'Visible' } },
            { id: 'draft', type: 'easy_widgets.HeadlineWidget', isPublished: false, config: { content: 'Draft' } },
            { id: 'future', type: 'easy_widgets.HeadlineWidget', publishEffectiveDate: '2026-07-01T00:00:00Z', config: { content: 'Future' } },
            { id: 'expired', type: 'easy_widgets.HeadlineWidget', publishExpireDate: '2026-05-01T00:00:00Z', config: { content: 'Expired' } },
            { id: 'columns', type: 'easy_widgets.TwoColumnsWidget', config: { slots: { left: [
              { id: 'deep-draft', type: 'easy_widgets.ContentWidget', is_published: false, config: { content: 'Deep draft' } },
            ], right: [
              { id: 'deep-visible', type: 'easy_widgets.ContentWidget', config: { content: 'Deep visible' } },
            ] } } },
          ] } },
        }, {
          id: 'detail',
          type: 'object_storage.ObjectDetailWidget',
          config: { objectId: 41 },
        }] } });
      },
      publishedObjects: async () => [{
        id: '41',
        title: 'Nested object',
        slug: 'nested-object',
        objectType: { id: '5', name: 'article', label: 'Article', pluralLabel: 'Articles' },
        data: {},
        widgets: { body: [
          { id: 'object-draft', type: 'easy_widgets.ContentWidget', isPublished: false, config: { content: 'Object draft' } },
          { id: 'object-visible', type: 'easy_widgets.ContentWidget', config: { content: 'Object visible' } },
        ] },
        metadata: {},
        publishDate: '2026-05-01T00:00:00Z',
        isFeatured: false,
      }],
    };

    const model = await buildPublishedPageModel(
      { withSnapshot: async read => read(nestedReader) },
      'example.org',
      '/news/story',
      new Date('2026-06-01'),
    );
    const section = model?.slots.main[0];
    const nested = section?.config.slots as Record<string, Widget[]>;

    expect(nested.content.map(widget => widget.id)).toEqual(['visible', 'columns']);
    expect((nested.content[1].config.slots as Record<string, Widget[]>).left).toEqual([]);
    expect((nested.content[1].config.slots as Record<string, Widget[]>).right.map(widget => widget.id)).toEqual(['deep-visible']);
    const detailItem = model?.slots.main[1].data?.item as { widgets: Record<string, Widget[]> };
    expect(detailItem.widgets.body.map(widget => widget.id)).toEqual(['object-visible']);
  });

  it('keeps page CSS disabled when the published version enables it', async () => {
    const disabledArticle = page({
      ...article,
      enable_css_injection: false,
      page_css_variables: { pageOnly: 'red' },
      page_custom_css: '.page-only { color: red; }',
    });
    const disabledReader = {
      ...reader,
      child: async (parent: string, tenant: string, slug: string) => {
        const selected = await reader.child(parent, tenant, slug);
        return selected?.id === article.id ? disabledArticle : selected;
      },
      version: async (id: string, at: Date) => {
        const selected = await reader.version(id, at);
        return id === article.id && selected ? version({
          ...selected,
          enable_css_injection: true,
          page_css_variables: { versionOnly: 'blue' },
          page_custom_css: '.version-only { color: blue; }',
        }) : selected;
      },
    };

    const model = await buildPublishedPageModel(
      { withSnapshot: async read => read(disabledReader) },
      'example.org',
      '/news/story',
      new Date('2026-06-01'),
    );

    expect(model?.themeCss).not.toContain('--pageOnly');
    expect(model?.themeCss).not.toContain('--versionOnly');
    expect(model?.themeCss).not.toContain('.page-only');
    expect(model?.themeCss).not.toContain('.version-only');
  });

  it('uses published-version CSS values instead of merging their page fallbacks', async () => {
    const cssArticle = page({
      ...article,
      page_css_variables: { pageOnly: 'red' },
      page_custom_css: '.page-only { color: red; }',
    });
    const cssReader = {
      ...reader,
      child: async (parent: string, tenant: string, slug: string) => {
        const selected = await reader.child(parent, tenant, slug);
        return selected?.id === article.id ? cssArticle : selected;
      },
      version: async (id: string, at: Date) => {
        const selected = await reader.version(id, at);
        return id === article.id && selected ? version({
          ...selected,
          page_css_variables: { versionOnly: 'blue' },
          page_custom_css: '.version-only { color: blue; }',
        }) : selected;
      },
    };

    const model = await buildPublishedPageModel(
      { withSnapshot: async read => read(cssReader) },
      'example.org',
      '/news/story',
      new Date('2026-06-01'),
    );

    expect(model?.themeCss).toContain('--versionOnly: blue');
    expect(model?.themeCss).toContain('.version-only');
    expect(model?.themeCss).not.toContain('--pageOnly');
    expect(model?.themeCss).not.toContain('.page-only');
  });

  it('falls back to page CSS when the published version has no overrides', async () => {
    const cssArticle = page({
      ...article,
      page_css_variables: { pageFallback: 'green' },
      page_custom_css: '.page-fallback { color: green; }',
    });
    const fallbackReader = {
      ...reader,
      child: async (parent: string, tenant: string, slug: string) => {
        const selected = await reader.child(parent, tenant, slug);
        return selected?.id === article.id ? cssArticle : selected;
      },
      version: async (id: string, at: Date) => {
        const selected = await reader.version(id, at);
        return id === article.id && selected ? version({
          ...selected,
          page_css_variables: {},
          page_custom_css: '',
        }) : selected;
      },
    };

    const model = await buildPublishedPageModel(
      { withSnapshot: async read => read(fallbackReader) },
      'example.org',
      '/news/story',
      new Date('2026-06-01'),
    );

    expect(model?.themeCss).toContain('--pageFallback: green');
    expect(model?.themeCss).toContain('.page-fallback');
  });

  it('lets a local override hide all inherited widgets', async () => {
    const overrideReader = {
      ...reader,
      version: async (id: string, at: Date) => {
        const selected = await reader.version(id, at);
        if (id !== '3' || !selected) return selected;
        return version({ ...selected, widgets: { sidebar: [
          { id: 'override', type: 'easy_widgets.HeadlineWidget', inheritFromParent: false, config: { content: 'Only this' } },
        ] } });
      },
    };
    const model = await buildPublishedPageModel({ withSnapshot: async read => read(overrideReader) }, 'example.org', '/news/story', new Date('2026-06-01'));
    expect(model?.slots.sidebar.map(widget => widget.id)).toEqual(['override']);
  });

  it('rejects unpublished dates, unmatched tails and cross-tenant children', async () => {
    expect(await buildPublishedPageModel(db, 'example.org', '/news/story', new Date('2027-01-01'))).toBeNull();
    expect(await buildPublishedPageModel(db, 'example.org', '/news/story/extra')).toBeNull();
    expect(await buildPublishedPageModel(db, 'other.org', '/')).toBeNull();
    const crossTenant = { ...reader, child: async () => page({ ...article, parent_id: '1', tenant_id: '9', slug: 'story' }) };
    expect(await buildPublishedPageModel({ withSnapshot: async read => read(crossTenant) }, 'example.org', '/story')).toBeNull();
  });

  it('uses one snapshot and passes the normalized hostname to root selection', async () => {
    let snapshots = 0;
    let selectedHost = '';
    const observed = { ...reader, root: async (hostname: string) => { selectedHost = hostname; return root; } };
    await buildPublishedPageModel({ withSnapshot: async read => { snapshots++; return read(observed); } }, 'EXAMPLE.ORG:443', '/');
    expect(snapshots).toBe(1);
    expect(selectedHost).toBe('example.org');
  });

  it('resolves same-site page links and public media collections inside one snapshot', async () => {
    const inlineMediaId = '411f8c75-c95a-429b-a485-65839b868795';
    const publishedPageReferences = vi.fn(async (ids: string[], tenant: string) => ids.includes(child.id) && tenant === root.tenant_id
      ? [{ id: child.id, cached_path: '/news/', root_id: root.id, root_hostnames: root.hostnames }] : []);
    const publicMedia = vi.fn(async () => ({ files: [{ id: inlineMediaId, url: '/inline.png', type: 'image' as const, altText: 'Inline', caption: '', annotation: '', title: 'Inline', width: 1600, height: 900, thumbnailUrl: '/inline.png' }], collections: { '67d9020f-1d73-47be-bd24-1fe52d2dbef8': [{ id: 'a', url: '/logo.png', type: 'image' as const, altText: 'Partner', caption: '', annotation: '', title: 'Partner', width: 100, height: 50, thumbnailUrl: '/logo.png' }] } }));
    const enrichedReader: PageReader = {
      ...reader,
      version: async (id, at) => {
        const selected = await reader.version(id, at);
        if (id !== article.id || !selected) return selected;
        return version({ ...selected, widgets: { main: [
          { id: 'nav', type: 'easy_widgets.NavigationWidget', config: { menuItems: [{ linkData: { type: 'internal', pageId: child.id, anchor: 'agenda', label: 'News' } }, { linkData: { type: 'internal', pageId: '999', label: 'Missing' } }, { linkData: { type: 'internal', pageId: 'invalid', label: 'Invalid' } }] } },
          { id: 'copy', type: 'easy_widgets.ContentWidget', config: { content: `<p><a data-page-id="2" href="#">News</a><a href="{&quot;type&quot;:&quot;internal&quot;,&quot;pageId&quot;:2,&quot;anchor&quot;:&quot;details&quot;}">Structured</a><a href="{&quot;type&quot;:&quot;external&quot;,&quot;url&quot;:&quot;https://example.net&quot;}">External</a><a data-page-id="999" href="#">Missing</a></p>${['full', 'half', 'third'].map(width => `<div data-media-insert="true" data-media-id="${inlineMediaId}" data-width="${width}"><img src="/old.png"></div>`).join('')}` } },
          { id: 'logos', type: 'easy_widgets.ImageWidget', config: {
            collection_id: '67d9020f-1d73-47be-bd24-1fe52d2dbef8', display_type: 'gallery', image_style: 'cropped', randomize: true,
            image: { type: 'collection', id: '67d9020f-1d73-47be-bd24-1fe52d2dbef8', sample_images: [
              { id: 'sample-partner', title: 'Partner', imgproxy_base_url: '/duplicate-logo.png' },
              { id: 'sample-fallback', title: 'Fallback partner', imgproxy_base_url: '/fallback-logo.png', width: 200, height: 80 },
            ] },
            imgproxy_override: { width: 60, gravity: 'no' },
          } },
          { id: 'section', type: 'easy_widgets.SectionWidget', config: { slots: { content: [
            { id: 'nested-logos', type: 'easy_widgets.ImageWidget', config: { collection_id: '67d9020f-1d73-47be-bd24-1fe52d2dbef8' } },
            { id: 'subpages', type: 'easy_widgets.NavigationWidget', config: { navigation_style: 'sub-page-navigation', menu_items: [] } },
            { id: 'broken-collection', type: 'easy_widgets.ImageWidget', config: {
              collection_id: 'not-a-uuid',
              image: { type: 'collection', id: 'not-a-uuid', sample_images: [
                { id: 'sample-fallback', title: 'Fallback partner', imgproxy_base_url: '/fallback-logo.png', width: 200, height: 80 },
              ] },
            } },
          ] } } },
          { id: 'legacy-image', type: 'easy_widgets.ImageWidget', config: {
            image: { url: '/legacy.png', type: 'image', altText: 'Legacy image' }, image_style: 'cropped',
            imgproxyOverride: { width: 60 },
          } },
        ] } });
      },
      publishedPageReferences,
      publishedNavigationPages: async () => [{ id: '4', parent_id: article.id, title: 'Child page', label: 'Child', slug: 'child', cached_path: '/news/story/child/', sort_order: 0 }],
      publicMedia,
      theme: async (id, tenant) => id === theme.id && tenant === theme.tenant_id ? {
        ...theme,
        image_styles: { cropped: { imgproxy_config: { max_width: 80, max_height: 40, resize_type: 'fill', quality: 72, format: 'webp' } } },
      } : null,
    };

    const previousKey = process.env.PUBLISHER_IMGPROXY_KEY;
    const previousSalt = process.env.PUBLISHER_IMGPROXY_SALT;
    process.env.PUBLISHER_IMGPROXY_KEY = '00'.repeat(32);
    process.env.PUBLISHER_IMGPROXY_SALT = '11'.repeat(32);
    try {
      const model = await buildPublishedPageModel({ withSnapshot: async read => read(enrichedReader) }, 'example.org', '/news/story', new Date('2026-06-01'));
      expect(model?.slots.main[0].config.menuItems).toEqual([
        expect.objectContaining({ linkData: expect.objectContaining({ resolvedUrl: '/news/#agenda', url: '/news/#agenda' }) }),
        expect.objectContaining({ linkData: expect.objectContaining({ isActive: false, isPublished: false }) }),
        expect.objectContaining({ linkData: expect.objectContaining({ isActive: false, isPublished: false }) }),
      ]);
      expect(model?.slots.main[1].config.content).toContain('href="/news/"');
      expect(model?.slots.main[1].config.content).toContain('href="/news/#details"');
      expect(model?.slots.main[1].config.content).toContain('href="https://example.net"');
      expect(model?.slots.main[1].config.content).not.toContain('href="#"');
      expect(model?.slots.main[1].config.content).toMatch(/img-width-full[^>]*><img src="\/imgproxy\/[^\"]+resize:fit:896:504[^\"]+" srcset="[^"]+ 1x, [^"]+resize:fit:1600:900[^"]+ 2x"/);
      expect(model?.slots.main[1].config.content).toMatch(/img-width-half[^>]*><img src="\/imgproxy\/[^\"]+resize:fit:448:252[^\"]+" srcset="[^"]+ 1x, [^"]+resize:fit:896:504[^"]+ 2x"/);
      expect(model?.slots.main[1].config.content).toMatch(/img-width-third[^>]*><img src="\/imgproxy\/[^\"]+resize:fit:295:165[^\"]+" srcset="[^"]+ 1x, [^"]+resize:fit:586:330[^"]+ 2x"/);
      expect(model?.slots.main[1].config.content).toContain('width="896" height="504"');
      expect(model?.slots.main[1].config.content).toContain('width="448" height="252"');
      expect(model?.slots.main[1].config.content).toContain('width="295" height="165"');
      expect(model?.slots.main[1].config.content).not.toContain('style="width:100%');
      expect(model?.slots.main[2].config.mediaItems).toEqual([expect.objectContaining({
        url: '/logo.png',
        src: expect.stringContaining('resize:fill:60:30/gravity:no/quality:72/format:webp'),
        srcSet: expect.stringMatching(/resize:fill:60:30.* 1x, .*resize:fill:100:50.* 2x/),
        displayWidth: 60,
        displayHeight: 30,
      })]);
      const nested = (model?.slots.main[3].config.slots as Record<string, Widget[]>).content;
      expect(nested[0].config.mediaItems).toEqual([expect.objectContaining({
        src: expect.stringContaining('resize:fit:100:50'),
        displayWidth: 100,
        displayHeight: 50,
      })]);
      expect(nested[1].config.publisherNavigation).toMatchObject({
        isInherited: true,
        depth: 2,
        currentChildren: [expect.objectContaining({ label: 'Child', path: '/news/story/child/' })],
      });
      expect(nested[2].config.mediaItems).toEqual([]);
      expect(JSON.stringify(model)).not.toContain('/fallback-logo.png');
      expect(model?.slots.main[4].config.mediaItems).toEqual([expect.objectContaining({
        url: '/legacy.png',
        src: expect.stringContaining('resize:fill:60:40/quality:72/format:webp'),
        srcSet: expect.stringMatching(/resize:fill:60:40.* 1x, .*resize:fill:120:80.* 2x/),
        displayWidth: 60,
        displayHeight: 40,
      })]);
      expect(publishedPageReferences).toHaveBeenCalledWith([child.id, '999'], root.tenant_id, expect.any(Date));
      expect(publicMedia).toHaveBeenCalledWith([inlineMediaId], ['67d9020f-1d73-47be-bd24-1fe52d2dbef8'], root.tenant_id);
    } finally {
      if (previousKey === undefined) delete process.env.PUBLISHER_IMGPROXY_KEY;
      else process.env.PUBLISHER_IMGPROXY_KEY = previousKey;
      if (previousSalt === undefined) delete process.env.PUBLISHER_IMGPROXY_SALT;
      else process.env.PUBLISHER_IMGPROXY_SALT = previousSalt;
    }
  });

  it('publishes every file from a saved collection selector without an explicit type', async () => {
    const collectionId = '67d9020f-1d73-47be-bd24-1fe52d2dbef8';
    const publicMedia = vi.fn(async () => ({
      files: [],
      collections: { [collectionId]: [
        { id: 'first', url: '/ademe.png', type: 'image' as const, altText: 'Ademe', caption: '', annotation: '', title: 'Ademe', width: 100, height: 50, thumbnailUrl: '/ademe.png' },
        { id: 'second', url: '/rockwool.png', type: 'image' as const, altText: 'Rockwool', caption: '', annotation: '', title: 'Rockwool', width: 100, height: 50, thumbnailUrl: '/rockwool.png' },
      ] },
    }));
    const collectionReader: PageReader = {
      ...reader,
      version: async (id, at) => {
        const selected = await reader.version(id, at);
        if (id !== article.id || !selected) return selected;
        return version({ ...selected, widgets: { main: [{
          id: 'logos', type: 'easy_widgets.ImageWidget', config: {
            image: { id: collectionId, slug: 'summerstudy-2025-logos', file_count: 2,
              sample_images: [{ id: 'private', url: '/private-sample.png' }] },
            display_type: 'gallery',
          },
        }] } });
      },
      publicMedia,
    };

    const model = await buildPublishedPageModel({ withSnapshot: async read => read(collectionReader) }, 'example.org', '/news/story', new Date('2026-06-01'));
    expect(publicMedia).toHaveBeenCalledWith([], [collectionId], root.tenant_id);
    expect(model?.slots.main[0].config.mediaItems).toEqual([
      expect.objectContaining({ url: '/ademe.png' }),
      expect.objectContaining({ url: '/rockwool.png' }),
    ]);
    expect(model?.slots.main[0].config.image).toEqual({ id: collectionId, type: 'collection' });
    expect(JSON.stringify(model)).not.toContain('/private-sample.png');

    const privateModel = await buildPublishedPageModel({ withSnapshot: async read => read({
      ...collectionReader, publicMedia: async () => ({ files: [], collections: {} }),
    }) }, 'example.org', '/news/story', new Date('2026-06-01'));
    expect(privateModel?.slots.main[0].config.mediaItems).toEqual([]);
    expect(JSON.stringify(privateModel)).not.toContain('/private-sample.png');
  });

  it('resolves registered dynamic paths and published object list/detail data', async () => {
    const dynamicPage = page({ ...child, path_pattern: 'news_slug' });
    const publishedObjects = vi.fn(async (query: { slug?: string; activeTypeOnly?: boolean }) => [{
      id: '41', title: 'Dynamic story', slug: query.slug || 'dynamic-story',
      objectType: { id: '5', name: 'news', label: 'News', pluralLabel: 'News' },
      data: { summary: 'Resolved from a published object version.' }, widgets: {}, metadata: {},
      publishDate: '2026-05-01T00:00:00Z', isFeatured: false,
    }]);
    const dynamic = {
      ...reader,
      child: async (parent: string, tenant: string, slug: string) => parent === root.id && tenant === root.tenant_id && slug === 'news' ? dynamicPage : null,
      version: async (id: string, at: Date) => id === dynamicPage.id && at < new Date('2027-01-01') ? version({
        id: '11', page_id: dynamicPage.id, widgets: { main: [
          { id: 'list', type: 'easy_widgets.NewsListWidget', config: { objectTypes: [5], limit: 4 } },
          { id: 'detail', type: 'easy_widgets.NewsDetailWidget', config: { objectTypes: [5], slugVariableName: 'news_slug' } },
        ] },
      }) : reader.version(id, at),
      publishedObjects,
    };
    const model = await buildPublishedPageModel({ withSnapshot: async read => read(dynamic) }, 'example.org', '/news/dynamic-story', new Date('2026-06-01'));
    expect(model?.matchedPath).toBe('/news');
    expect(model?.remainingPath).toBe('dynamic-story/');
    expect(model?.context.pathVariables).toEqual({ news_slug: 'dynamic-story' });
    expect(model?.slots.main[0].data?.items).toEqual([expect.objectContaining({ path: '/news/dynamic-story/' })]);
    expect(model?.slots.main[1].data?.item).toEqual(expect.objectContaining({ slug: 'dynamic-story' }));
    expect(publishedObjects).toHaveBeenCalledTimes(2);
    expect(publishedObjects.mock.calls.every(([query]) => query.activeTypeOnly)).toBe(true);
  });

  it('keeps object widget definitions from the tenant default theme on a differently themed page', async () => {
    const typeId = '2bf85f1b-26cc-4801-8cfa-bb680f93e256';
    const widgetType = `theme_widgets.${typeId}`;
    const release = (label: string) => ({ version: 1, schema: { type: 'object', properties: { personName: { type: 'string' } } },
      template: `<p>${label}: {{personName}}</p>`, css: '', compiled_css: '', defaults: {} });
    const pageTypes = { version: 1, items: [{ id: typeId, name: 'Person', active_version: 1, releases: [release('Page')] }] };
    const objectTypes = { version: 1, items: [{ id: typeId, name: 'Person', active_version: 1, releases: [release('Object')] }] };
    const defaultTheme = vi.fn(async () => ({ ...theme, id: '21', widget_types: objectTypes }));
    const objectReader: PageReader = {
      ...reader,
      theme: async (id, tenant) => id === theme.id && tenant === theme.tenant_id ? { ...theme, widget_types: pageTypes } : null,
      defaultTheme,
      version: async (id, at) => id === child.id ? version({ id: '11', page_id: child.id, widgets: { main: [
        { id: 'page-person', type: widgetType, type_version: 1, config: { personName: 'Page Alice' } },
        { id: 'detail-one', type: 'object_storage.ObjectDetailWidget', config: { objectId: 41 } },
        { id: 'detail-two', type: 'object_storage.ObjectDetailWidget', config: { objectId: 42 } },
      ] } }) : reader.version(id, at),
      publishedObjects: async () => [{ id: '41', title: 'Object', slug: 'object', objectType: { id: '5', name: 'article', label: 'Article', pluralLabel: 'Articles' },
        data: {}, metadata: {}, publishDate: '2026-05-01T00:00:00Z', isFeatured: false,
        widgets: { main: [{ id: 'object-person', type: widgetType, type_version: 1, config: { personName: 'Object Bob' } }] } }],
    };
    const model = await buildPublishedPageModel({ withSnapshot: async read => read(objectReader) }, 'example.org', '/news', new Date('2026-06-01'));
    expect(model?.context.themeWidgetTypes).toEqual(pageTypes);
    expect(model?.slots.main[0].typeVersion).toBe(1);
    const item = model?.slots.main[1].data?.item as { themeWidgetTypes: typeof objectTypes; widgets: { main: Array<{ typeVersion: number }> } };
    expect(item.themeWidgetTypes).toEqual(objectTypes);
    expect(item.widgets.main[0].typeVersion).toBe(1);
    expect(defaultTheme).toHaveBeenCalledTimes(1);
  });

  it('re-resolves persisted object widget data against current publication state', async () => {
    const publishedObjects = vi.fn(async () => []);
    const staleReader: PageReader = {
      ...reader,
      version: async (id, at) => {
        const selected = await reader.version(id, at);
        if (id !== child.id || !selected) return selected;
        return version({ ...selected, widgets: { main: [
          {
            id: 'stale-list',
            type: 'object_storage.ObjectListWidget',
            config: { objectType: 'article' },
            data: { status: 'ready', items: [{ id: '41', title: 'Expired list item', slug: 'expired-list-item' }] },
          },
          {
            id: 'stale-detail',
            type: 'object_storage.ObjectDetailWidget',
            config: { objectType: 'article', objectSlug: 'expired-detail-item' },
            data: { status: 'ready', item: { id: '42', title: 'Expired detail item', slug: 'expired-detail-item' } },
          },
        ] } });
      },
      publishedObjects,
    };

    const model = await buildPublishedPageModel(
      { withSnapshot: async read => read(staleReader) },
      'example.org',
      '/news',
      new Date('2026-06-01'),
    );

    expect(model?.slots.main[0].data).toEqual({ status: 'empty', items: [] });
    expect(model?.slots.main[1].data).toEqual({ status: 'empty' });
    expect(publishedObjects).toHaveBeenCalledTimes(2);
  });

  it('uses semantic slug and numeric ID variables for generic object details', async () => {
    const queries: Array<{ slug?: string; objectIds?: string[] }> = [];
    const publishedObjects = vi.fn(async (query: { slug?: string; objectIds?: string[] }) => {
      queries.push(query);
      return [{
        id: query.objectIds?.[0] || '41', title: 'Dynamic object', slug: query.slug || 'numeric-object',
        objectType: { id: '5', name: 'article', label: 'Article', pluralLabel: 'Articles' },
        data: {}, widgets: {}, metadata: {}, publishDate: '2026-05-01T00:00:00Z', isFeatured: false,
      }];
    });
    const dynamicReader = (pathPattern: string): PageReader => ({
      ...reader,
      child: async (parent, tenant, slug) => parent === root.id && tenant === root.tenant_id && slug === 'news'
        ? page({ ...child, path_pattern: pathPattern })
        : null,
      version: async (id, at) => id === child.id && at < new Date('2027-01-01') ? version({
        id: '11', page_id: child.id, widgets: { main: [{
          id: 'detail', type: 'object_storage.ObjectDetailWidget', config: { objectType: 'article' },
        }] },
      }) : reader.version(id, at),
      publishedObjects,
    });

    await buildPublishedPageModel(
      { withSnapshot: async read => read(dynamicReader('date_slug')) },
      'example.org',
      '/news/2026/10/annual-report',
      new Date('2026-06-01'),
    );
    await buildPublishedPageModel(
      { withSnapshot: async read => read(dynamicReader('numeric_id')) },
      'example.org',
      '/news/41',
      new Date('2026-06-01'),
    );

    expect(queries[0]).toMatchObject({
      objectTypeNames: ['article'],
      slug: 'annual-report',
      activeTypeOnly: true,
    });
    expect(queries[1]).toMatchObject({ objectIds: ['41'], activeTypeOnly: true });
  });

  it('keeps an explicitly configured object slug ahead of a numeric route ID', async () => {
    const publishedObjects = vi.fn(async () => []);
    const numericReader: PageReader = {
      ...reader,
      child: async (parent, tenant, slug) => parent === root.id && tenant === root.tenant_id && slug === 'news'
        ? page({ ...child, path_pattern: 'numeric_id' })
        : null,
      version: async (id, at) => id === child.id && at < new Date('2027-01-01') ? version({
        id: '11', page_id: child.id, widgets: { main: [{
          id: 'detail', type: 'object_storage.ObjectDetailWidget',
          config: { objectType: 'article', objectSlug: 'configured-object' },
        }] },
      }) : reader.version(id, at),
      publishedObjects,
    };

    await buildPublishedPageModel(
      { withSnapshot: async read => read(numericReader) },
      'example.org',
      '/news/41',
      new Date('2026-06-01'),
    );

    expect(publishedObjects).toHaveBeenCalledWith(
      expect.objectContaining({ objectTypeNames: ['article'], slug: 'configured-object' }),
      root.tenant_id,
      expect.any(Date),
    );
  });

  it('resolves nested object widgets and fixed object IDs', async () => {
    const publishedObject = {
      id: '41', title: 'Selected object', slug: 'selected-object',
      objectType: { id: '5', name: 'article', label: 'Article', pluralLabel: 'Articles' },
      data: { summary: 'Resolved published data.' },
      widgets: { body: [
        { id: 'object-list', type: 'object_storage.ObjectListWidget', config: { objectType: 'article' } },
      ] },
      metadata: {},
      publishDate: '2026-05-01T00:00:00Z', isFeatured: false,
      level: 1,
      ancestors: [{
        id: '40', title: 'Parent object', slug: 'parent-object',
        objectType: { id: '5', name: 'article', label: 'Article', pluralLabel: 'Articles' },
      }],
      children: [{
        id: '42', title: 'Child object', slug: 'child-object',
        objectType: { id: '5', name: 'article', label: 'Article', pluralLabel: 'Articles' },
        publishDate: '2026-05-02T00:00:00Z',
      }],
    };
    const publishedObjects = vi.fn(async () => [publishedObject]);
    const nestedReader: PageReader = {
      ...reader,
      version: async (id, at) => {
        const selected = await reader.version(id, at);
        if (id !== child.id || !selected) return selected;
        return version({ ...selected, widgets: { main: [
          { id: 'section', type: 'easy_widgets.SectionWidget', config: { slots: { content: [
            { id: 'nested-list', type: 'object_storage.ObjectListWidget', config: { objectType: 'article' } },
          ] } } },
          { id: 'fixed-detail', type: 'object_storage.ObjectDetailWidget', config: { objectId: 41 } },
        ] } });
      },
      publishedObjects,
    };

    const model = await buildPublishedPageModel(
      { withSnapshot: async read => read(nestedReader) },
      'example.org',
      '/news',
      new Date('2026-06-01'),
    );
    const nested = (model?.slots.main[0].config.slots as Record<string, Widget[]>).content[0];
    expect(nested.data?.items).toEqual([expect.objectContaining({ id: '41', path: '/news/selected-object/' })]);
    expect(model?.slots.main[1].data?.item).toEqual(expect.objectContaining({ id: '41' }));
    const resolvedObject = model?.slots.main[1].data?.item as PublishedObject;
    expect(resolvedObject.ancestors).toEqual([expect.objectContaining({ path: '/news/parent-object/' })]);
    expect(resolvedObject.children).toEqual([expect.objectContaining({ path: '/news/child-object/' })]);
    const objectWidgets = resolvedObject.widgets as Record<string, Widget[]>;
    expect(objectWidgets.body[0].data?.items).toEqual([expect.objectContaining({ id: '41' })]);
    expect(publishedObjects).toHaveBeenCalledWith(
      expect.objectContaining({ objectIds: ['41'], limit: 1, includeHierarchy: true }),
      root.tenant_id,
      expect.any(Date),
    );
  });

  it('stops self-referential and mutual published object widget cycles', async () => {
    const object = (id: string, nestedId: string): PublishedObject => ({
      id,
      title: `Object ${id}`,
      slug: `object-${id}`,
      objectType: { id: '5', name: 'article', label: 'Article', pluralLabel: 'Articles' },
      data: {},
      widgets: { body: [{ id: `detail-${nestedId}`, type: 'object_storage.ObjectDetailWidget', config: { objectId: nestedId } }] },
      metadata: {},
      publishDate: '2026-05-01T00:00:00Z',
      isFeatured: false,
    });
    const runCycle = async (objects: Record<string, PublishedObject>) => {
      const publishedObjects = vi.fn(async (query: { objectIds?: string[] }) => {
        const selected = objects[String(query.objectIds?.[0])];
        return selected ? [selected] : [];
      });
      const cycleReader: PageReader = {
        ...reader,
        version: async (id, at) => {
          const selected = await reader.version(id, at);
          if (id !== child.id || !selected) return selected;
          return version({ ...selected, widgets: { main: [
            { id: 'cycle-root', type: 'object_storage.ObjectDetailWidget', config: { objectId: 41 } },
          ] } });
        },
        publishedObjects,
      };
      const model = await buildPublishedPageModel(
        { withSnapshot: async read => read(cycleReader) },
        'example.org',
        '/news',
        new Date('2026-06-01'),
      );
      return { model, publishedObjects };
    };

    const selfCycle = await runCycle({ '41': object('41', '41') });
    const selfNested = ((selfCycle.model?.slots.main[0].data?.item as PublishedObject).widgets as Record<string, Widget[]>).body[0];
    expect((selfNested.data?.item as PublishedObject).widgets).toEqual({});
    expect(selfCycle.publishedObjects).toHaveBeenCalledTimes(2);

    const mutualCycle = await runCycle({ '41': object('41', '42'), '42': object('42', '41') });
    const firstNested = ((mutualCycle.model?.slots.main[0].data?.item as PublishedObject).widgets as Record<string, Widget[]>).body[0];
    const secondNested = (((firstNested.data?.item as PublishedObject).widgets as Record<string, Widget[]>).body[0]);
    expect((secondNested.data?.item as PublishedObject).widgets).toEqual({});
    expect(mutualCycle.publishedObjects).toHaveBeenCalledTimes(3);
  });

  it('selects two or three featured stories by publication date', async () => {
    const queries: Array<{ limit: number; featuredOnly?: boolean; activeTypeOnly?: boolean; sortOrder?: string }> = [];
    const publishedObjects = vi.fn(async (query: { limit: number; featuredOnly?: boolean; activeTypeOnly?: boolean; sortOrder?: string }) => {
      queries.push(query);
      return [];
    });
    const topNewsReader: PageReader = {
      ...reader,
      version: async (id, at) => {
        const selected = await reader.version(id, at);
        if (id !== child.id || !selected) return selected;
        return version({ ...selected, widgets: { main: ['1x2', '1x3'].map(layout => ({
          id: `top-${layout}`,
          type: 'easy_widgets.TopNewsPlugWidget',
          config: { objectTypes: ['news'], layout },
        })) } });
      },
      publishedObjects,
    };

    await buildPublishedPageModel(
      { withSnapshot: async read => read(topNewsReader) },
      'example.org',
      '/news',
      new Date('2026-06-01'),
    );

    expect(queries.map(query => query.limit)).toEqual([2, 3]);
    expect(queries.every(query => query.featuredOnly && query.sortOrder === '-publish_date')).toBe(true);
    expect(queries.every(query => query.activeTypeOnly)).toBe(true);
  });

  it('uses configured news routes for home widgets without changing page-relative lists', async () => {
    const publishedObject: PublishedObject = {
      id: '41', title: 'Breaking', slug: 'breaking',
      objectType: { id: '5', name: 'news', label: 'News', pluralLabel: 'News' },
      data: {}, widgets: {}, metadata: {}, publishDate: '2026-05-01T00:00:00Z', isFeatured: false,
    };
    const topNewsReader: PageReader = {
      ...reader,
      version: async (id, at) => {
        const selected = await reader.version(id, at);
        if (id !== root.id || !selected) return selected;
        return version({ ...selected, widgets: { main: [
          { id: 'top', type: 'easy_widgets.TopNewsPlugWidget', config: { newsPagePath: '/updates/' } },
          { id: 'sidebar', type: 'easy_widgets.SidebarTopNewsWidget', config: { newsPagePath: '/updates/' } },
          { id: 'list', type: 'easy_widgets.NewsListWidget', config: {} },
        ] } });
      },
      publishedObjects: async () => [publishedObject],
    };

    const model = await buildPublishedPageModel(
      { withSnapshot: async read => read(topNewsReader) },
      'example.org',
      '/',
      new Date('2026-06-01'),
    );

    type LinkedObject = PublishedObject & { path: string };
    expect((model?.slots.main[0].data?.items as LinkedObject[])[0].path).toBe('/updates/breaking/');
    expect((model?.slots.main[1].data?.items as LinkedObject[])[0].path).toBe('/updates/breaking/');
    expect((model?.slots.main[2].data?.items as LinkedObject[])[0].path).toBe('/breaking/');
  });

  it('uses Article for the related sidebar default without altering custom types', async () => {
    const queries: PublishedObjectQuery[] = [];
    const relatedReader: PageReader = {
      ...reader,
      version: async (id, at) => {
        const selected = await reader.version(id, at);
        if (id !== root.id || !selected) return selected;
        return version({ ...selected, widgets: { main: [
          { id: 'related', type: 'easy_widgets.SidebarTopNewsWidget', config: { relatedToCurrentArticle: true, objectTypes: ['news'] } },
          { id: 'custom', type: 'easy_widgets.SidebarTopNewsWidget', config: { relatedToCurrentArticle: true, objectTypes: ['custom'] } },
        ] } });
      },
      publishedObjects: async query => { queries.push(query); return []; },
    };
    await buildPublishedPageModel({ withSnapshot: async read => read(relatedReader) }, 'example.org', '/', new Date('2026-06-01'));
    expect(queries.some(query => query.objectTypeNames?.includes('article'))).toBe(true);
    expect(queries.some(query => query.objectTypeNames?.includes('custom'))).toBe(true);
    expect(queries.some(query => query.objectTypeNames?.includes('news'))).toBe(false);
  });

  it('does not repeat related enrichment before shared-reference hydration', async () => {
    const mediaId = '11111111-1111-4111-8111-111111111111';
    const current: PublishedObject = { id: '1', title: 'Current', slug: 'current', objectType: { id: '8', name: 'article', label: 'Article', pluralLabel: 'Articles' }, data: {}, widgets: {}, metadata: {}, publishDate: '2026-05-01', isFeatured: false, relatedTagIds: ['tag'] };
    const related: PublishedObject = { ...current, id: '2', slug: 'related', data: { featuredImage: { id: mediaId } } };
    const publicMedia = vi.fn<PageReader['publicMedia']>().mockResolvedValue({ files: [{ id: mediaId, url: '/image.jpg', type: 'image', altText: '', caption: '', annotation: '', title: '', width: 400, height: 800, thumbnailUrl: '/image.jpg' }], collections: {} });
    const relatedReader: PageReader = {
      ...reader, publicMedia,
      version: async (id, at) => {
        const selected = await reader.version(id, at);
        if (id !== root.id || !selected) return selected;
        return version({ ...selected, widgets: { main: [
          { id: 'related', type: 'easy_widgets.SidebarTopNewsWidget', config: { relatedToCurrentArticle: true } },
        ] } });
      },
      publishedObjects: async query => query.newsPriorityOnly ? [] : query.relatedTagIds ? [related] : [current],
    };
    const model = await buildPublishedPageModel({ withSnapshot: async read => read(relatedReader) }, 'example.org', '/', new Date('2026-06-01'));
    // One enrichment plus the page builder's existing shared-reference hydration.
    expect(publicMedia.mock.calls.filter(([ids]) => ids.includes(mediaId))).toHaveLength(2);
    expect((model?.slots.main[0].data?.items as PublishedObject[])[0].data.featuredImage).toMatchObject({ width: 400, height: 800 });
  });

  it('keeps Featured priority out of latest-news queries', async () => {
    const queries: PublishedObjectQuery[] = [];
    const newsReader: PageReader = {
      ...reader,
      version: async (id, at) => {
        const selected = await reader.version(id, at);
        if (id !== root.id || !selected) return selected;
        return version({ ...selected, widgets: { main: [
          { id: 'latest', type: 'easy_widgets.SidebarTopNewsWidget', config: { limit: 4 } },
        ] } });
      },
      publishedObjects: async query => { queries.push(query); return []; },
    };
    await buildPublishedPageModel({ withSnapshot: async read => read(newsReader) }, 'example.org', '/', new Date('2026-06-01'));
    expect(queries).toHaveLength(1);
    expect(queries[0]).toMatchObject({ objectTypeNames: ['news'], limit: 4, sortOrder: '-publish_date', featuredOnly: false });
    expect(queries[0].featuredFirst).toBeUndefined();
    expect(queries[0].pinnedFirst).toBeUndefined();
  });

  it('preserves Django object-type defaults for NewsList and top-news widgets', async () => {
    const queries: Array<{
      objectTypeIds?: string[];
      objectTypeNames?: string[];
      allActiveTypes?: boolean;
    }> = [];
    const publishedObjects = vi.fn(async (query: {
      objectTypeIds?: string[];
      objectTypeNames?: string[];
      allActiveTypes?: boolean;
    }) => {
      queries.push(query);
      return [];
    });
    const defaultReader: PageReader = {
      ...reader,
      version: async (id, at) => {
        const selected = await reader.version(id, at);
        if (id !== child.id || !selected) return selected;
        return version({ ...selected, widgets: { main: [
          { id: 'news-list', type: 'easy_widgets.NewsListWidget', config: {} },
          { id: 'news-list-invalid', type: 'easy_widgets.NewsListWidget', config: { objectTypes: [''] } },
          { id: 'news-list-null', type: 'easy_widgets.NewsListWidget', config: { objectTypes: null } },
          { id: 'top-default', type: 'easy_widgets.TopNewsPlugWidget', config: {} },
          { id: 'sidebar-default', type: 'easy_widgets.SidebarTopNewsWidget', config: {} },
          { id: 'top-empty', type: 'easy_widgets.TopNewsPlugWidget', config: { objectTypes: [] } },
          { id: 'sidebar-empty', type: 'easy_widgets.SidebarTopNewsWidget', config: { object_types: [] } },
          { id: 'top-null', type: 'easy_widgets.TopNewsPlugWidget', config: { objectTypes: null } },
          { id: 'sidebar-invalid', type: 'easy_widgets.SidebarTopNewsWidget', config: { object_types: 'news' } },
        ] } });
      },
      publishedObjects,
    };

    await buildPublishedPageModel(
      { withSnapshot: async read => read(defaultReader) },
      'example.org',
      '/news',
      new Date('2026-06-01'),
    );

    expect(queries[0]).toMatchObject({ objectTypeIds: [], allActiveTypes: true });
    expect(queries[1]).toMatchObject({ objectTypeIds: [], allActiveTypes: false });
    expect(queries[2]).toMatchObject({ objectTypeIds: [], allActiveTypes: false });
    expect(queries[3].objectTypeNames).toEqual(['news']);
    expect(queries[4].objectTypeNames).toEqual(['news']);
    expect(queries[5].objectTypeNames).toEqual([]);
    expect(queries[6].objectTypeNames).toEqual([]);
    expect(queries[7].objectTypeNames).toEqual([]);
    expect(queries[8].objectTypeNames).toEqual([]);
  });

  it('loads ObjectList hierarchy only when it is configured for display', async () => {
    const queries: Array<{ includeHierarchy?: boolean }> = [];
    const publishedObjects = vi.fn(async (query: { includeHierarchy?: boolean }) => {
      queries.push(query);
      return [];
    });
    const listReader: PageReader = {
      ...reader,
      version: async (id, at) => {
        const selected = await reader.version(id, at);
        if (id !== child.id || !selected) return selected;
        return version({ ...selected, widgets: { main: [
          { id: 'hierarchy', type: 'object_storage.ObjectListWidget', config: { objectType: 'article', show_hierarchy: true } },
          { id: 'flat', type: 'object_storage.ObjectListWidget', config: { objectType: 'article', showHierarchy: false } },
        ] } });
      },
      publishedObjects,
    };

    await buildPublishedPageModel(
      { withSnapshot: async read => read(listReader) },
      'example.org',
      '/news',
      new Date('2026-06-01'),
    );

    expect(queries.map(query => query.includeHierarchy)).toEqual([true, false]);
  });

  it('forwards snake- and camel-case ObjectList status filters and requires an active type', async () => {
    const queries: Array<{ status?: string; activeTypeOnly?: boolean }> = [];
    const statusReader: PageReader = {
      ...reader,
      version: async (id, at) => {
        const selected = await reader.version(id, at);
        if (id !== child.id || !selected) return selected;
        return version({ ...selected, widgets: { main: [
          {
            id: 'camel-status',
            type: 'object_storage.ObjectListWidget',
            config: { objectType: 'article', statusFilter: 'archived' },
          },
          {
            id: 'snake-status',
            type: 'object_storage.ObjectListWidget',
            config: { object_type: 'article', status_filter: 'draft' },
          },
        ] } });
      },
      publishedObjects: async query => {
        queries.push(query);
        return [];
      },
    };

    await buildPublishedPageModel(
      { withSnapshot: async read => read(statusReader) },
      'example.org',
      '/news',
      new Date('2026-06-01'),
    );

    expect(queries).toEqual([
      expect.objectContaining({ status: 'archived', activeTypeOnly: true }),
      expect.objectContaining({ status: 'draft', activeTypeOnly: true }),
    ]);
  });

  it('rejects unknown, malformed and unmatched dynamic paths', async () => {
    const unknown = { ...reader, child: async () => page({ ...child, path_pattern: 'unknown' }) };
    expect(await buildPublishedPageModel({ withSnapshot: async read => read(unknown) }, 'example.org', '/news/story')).toBeNull();
    const dynamic = { ...reader, child: async () => page({ ...child, path_pattern: 'date_slug' }) };
    expect(await buildPublishedPageModel({ withSnapshot: async read => read(dynamic) }, 'example.org', '/news/not-a-date')).toBeNull();
  });
});
