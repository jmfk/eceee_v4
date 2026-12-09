import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
    loadDirectRenderModel,
    loadResolvedRenderModel,
    loadVersionRenderModel,
    parseDirectRenderPath,
    parseVersionRenderPath,
} from '../directRender'
import { setCurrentTenantId } from '../../utils/tenant'

const clientApi = vi.hoisted(() => ({ get: vi.fn() }))
const previewResolver = vi.hoisted(() => ({ resolve: vi.fn(async (model) => model) }))
const pathParser = vi.hoisted(() => ({ build: vi.fn(async () => ({})) }))
vi.mock('../../api/client', () => ({ api: clientApi }))
vi.mock('../../components/resolvePagePreviewModel', () => ({ resolvePagePreviewModel: previewResolver.resolve }))
vi.mock('../../utils/pathParser', () => ({ buildPathVariablesContext: pathParser.build }))

describe('direct render URL', () => {
    beforeEach(() => {
        localStorage.clear()
        setCurrentTenantId('')
        clientApi.get.mockReset()
        previewResolver.resolve.mockClear()
        pathParser.build.mockClear()
        vi.restoreAllMocks()
    })

    it('parses a site id and nested slug path', () => {
        expect(parseDirectRenderPath('/_render/85/for-authors/review-process/')).toEqual({
            siteId: 85,
            slugPath: 'for-authors/review-process',
        })
    })

    it('supports rendering the site root', () => {
        expect(parseDirectRenderPath('/_render/85/')).toEqual({ siteId: 85, slugPath: '' })
    })

    it('rejects malformed percent-encoded paths without crashing', () => {
        expect(parseDirectRenderPath('/_render/85/%E0%A4%A')).toBeNull()
    })

    it('parses a TypeScript page-version preview route', () => {
        expect(parseVersionRenderPath('/_render-version/42/9/')).toEqual({ pageId: 42, versionId: 9 })
        expect(parseVersionRenderPath('/_render-version/42/9/', '?workspace=theme-tenant')).toEqual({
            pageId: 42,
            versionId: 9,
            tenantIdentifier: 'theme-tenant',
        })
        expect(parseVersionRenderPath('/_render-version/42/9/', '?workspace=theme-tenant&q=policy')).toEqual({
            pageId: 42, versionId: 9, tenantIdentifier: 'theme-tenant', queryString: '?q=policy',
        })
        expect(parseVersionRenderPath('/_render-version/42/not-a-version/')).toBeNull()
    })

    it('loads an exact historical version through the TypeScript renderer', async () => {
        setCurrentTenantId('theme-tenant')
        clientApi.get
            .mockResolvedValueOnce({
                data: {
                    id: 42,
                    cachedRootId: 12,
                    cachedPath: '/programme/',
                    effectiveTheme: { colors: { brand: '#current' } },
                },
            })
            .mockResolvedValueOnce({
                data: {
                    id: 9,
                    widgets: {},
                    pageCssVariables: { historicalSpacing: '2rem' },
                },
            })
            .mockResolvedValueOnce({
                data: {
                    effectiveTheme: {
                        colors: { brand: '#123456' },
                        image_styles: { partners: { template: '<h4>{{title}}</h4>' } },
                        layouts: {
                            items: [{ key: 'historical_layout', slots: {} }],
                        },
                    },
                    effectiveLayoutKey: 'historical_layout',
                    legacy: { slots: {} },
                },
            })

        const model = await loadVersionRenderModel({ pageId: 42, versionId: 9, tenantIdentifier: 'theme-tenant' })

        expect(clientApi.get.mock.calls[0][0]).toContain('/pages/42/')
        expect(clientApi.get.mock.calls[0][1]).toEqual({ headers: { 'X-Tenant-ID': 'theme-tenant' } })
        expect(clientApi.get.mock.calls[1][0]).toContain('/pages/42/versions/9/')
        expect(clientApi.get.mock.calls[2][0]).toContain('widget-inheritance/?version_id=9')
        expect(model.layout).toBe('historical_layout')
        expect(model.themeCss).toContain('--brand: #123456')
        expect(model.themeCss).toContain('--historicalSpacing: 2rem')
        expect(model.context.imageStyles).toEqual({ partners: { template: '<h4>{{title}}</h4>' } })
        expect(model.context).toMatchObject({
            tenantId: 'theme-tenant',
            siteId: 12,
            pageId: 42,
            versionId: 9,
            renderRoutePrefix: '/_render/12',
        })
    })

    it('loads the saved page using the resolved tenant', async () => {
        clientApi.get
            .mockResolvedValueOnce({
                data: {
                    siteId: 85,
                    tenantIdentifier: 'summer-study',
                    pageId: 92,
                    versionId: 125,
                    slugPath: 'for-authors/review-process',
                },
            })
            .mockResolvedValueOnce({ data: { id: 92, cachedRootHostnames: ['summerstudy.localhost'] } })
            .mockResolvedValueOnce({ data: { id: 125, codeLayout: 'main_layout', widgets: {} } })
            .mockResolvedValueOnce({ data: { slots: {} } })

        const model = await loadDirectRenderModel({ siteId: 85, slugPath: 'for-authors/review-process', queryString: '?q=policy&topic=industry&topic=climate' })

        expect(clientApi.get).toHaveBeenNthCalledWith(
            1,
            expect.stringContaining('site_id=85'),
            { skipSessionQueue: true, skipTenantHeader: true },
        )
        expect(clientApi.get).toHaveBeenCalledTimes(4)
        clientApi.get.mock.calls.slice(1).forEach(([, config]) => {
            expect(config).toEqual({ headers: { 'X-Tenant-ID': 'summer-study' } })
        })
        expect(model.context).toMatchObject({
            tenantId: 'summer-study',
            siteId: 85,
            siteHostnames: ['summerstudy.localhost'],
            pageId: 92,
            versionId: 125,
            renderRoutePrefix: '/_render/85',
            currentPath: '/for-authors/review-process',
            queryParams: { q: 'policy', topic: ['industry', 'climate'] },
        })
        expect(previewResolver.resolve).toHaveBeenCalledOnce()
    })

    it('loads the exact published version selected by the Designer', async () => {
        clientApi.get
            .mockResolvedValueOnce({ data: { id: 42, cachedRootHostnames: ['conference.example'] } })
            .mockResolvedValueOnce({ data: { id: 9, codeLayout: 'main_layout', widgets: {}, effectiveTheme: { id: 5, colors: { brand: '#123456' } } } })
            .mockResolvedValueOnce({ data: { slots: {} } })

        const model = await loadResolvedRenderModel({
            siteId: 12,
            slugPath: 'programme',
            tenantIdentifier: 'theme-tenant',
            pageId: 42,
            versionId: 9,
        })

        expect(clientApi.get.mock.calls[1][0]).toContain('/pages/42/versions/9/')
        expect(model.themeCss).toContain('--brand: #123456')
        expect(model.context).toMatchObject({ tenantId: 'theme-tenant', siteId: 12, pageId: 42, versionId: 9 })
    })

    it('parses dynamic variables from the path remainder rather than the page prefix', async () => {
        clientApi.get
            .mockResolvedValueOnce({ data: { id: 42, pathPatternKey: 'news_slug' } })
            .mockResolvedValueOnce({ data: { id: 9, codeLayout: 'main_layout', widgets: {} } })
            .mockResolvedValueOnce({ data: { slots: {} } })

        await loadResolvedRenderModel({
            siteId: 12,
            slugPath: 'news/my-article',
            pathPatternPath: 'my-article/',
            tenantIdentifier: 'theme-tenant',
            pageId: 42,
            versionId: 9,
        })

        expect(pathParser.build).toHaveBeenCalledWith(expect.any(Object), 'my-article/')
    })
})
