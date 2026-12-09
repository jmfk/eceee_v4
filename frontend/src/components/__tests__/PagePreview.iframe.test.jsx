import { act, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { renderWithProviders } from '../../test/testUtils'
import PagePreview from '../PagePreview'

const previewResolver = vi.hoisted(() => ({ resolve: vi.fn(async (model) => model) }))

vi.mock('../resolvePagePreviewModel', () => ({ resolvePagePreviewModel: previewResolver.resolve }))

vi.mock('../../api', () => ({
    previewSizesApi: {
        list: vi.fn().mockResolvedValue([]),
    },
}))

describe('PagePreview iframe', () => {
    beforeEach(() => {
        previewResolver.resolve.mockClear()
    })

    it('keeps the configured viewport and allows vertical scrolling', async () => {
        renderWithProviders(<PagePreview
            webpageData={{ id: 86, hostnames: [] }}
            pageVersionData={{ id: 83 }}
        />)

        const iframe = await screen.findByTitle('Page Preview')
        expect(iframe).toHaveAttribute('src', '/__render-frame')
        expect(iframe).toHaveAttribute('sandbox', 'allow-scripts allow-same-origin')
        expect(iframe).toHaveAttribute('scrolling', 'auto')
        expect(iframe).not.toHaveStyle({ overflow: 'hidden' })
    })

    it('sends unsaved local widgets to the React frame', async () => {
        renderWithProviders(<PagePreview
            webpageData={{ id: 86, hostnames: [] }}
            pageVersionData={{ id: 83, widgets: { main: [] }, codeLayout: 'main_layout', effectiveTheme: {
                imageStyles: { partners: { template: '<h4>{{title}}</h4>' } },
            } }}
            localWidgets={{ main: [{ id: 'draft-heading', type: 'easy_widgets.ImageWidget', config: { title: 'Unsaved heading', imageStyle: 'partners' } }] }}
        />)

        const iframe = await screen.findByTitle('Page Preview')
        const postMessage = vi.spyOn(iframe.contentWindow, 'postMessage')
        act(() => {
            window.dispatchEvent(new MessageEvent('message', {
                source: iframe.contentWindow,
                data: { source: 'eceee-render-frame', action: 'ready' },
            }))
        })

        await waitFor(() => expect(postMessage).toHaveBeenCalledWith(expect.objectContaining({
            source: 'eceee-render-host',
            action: 'render',
            model: expect.objectContaining({
                slots: expect.objectContaining({ main: [expect.objectContaining({ id: 'draft-heading', config: expect.objectContaining({ title: 'Unsaved heading' }) })] }),
                context: expect.objectContaining({ imageStyles: { partners: { template: '<h4>{{title}}</h4>' } } }),
            }),
        }), '*'))
    })

    it('resolves dynamic preview data again when refreshed', async () => {
        renderWithProviders(<PagePreview
            webpageData={{ id: 86, hostnames: [] }}
            pageVersionData={{ id: 83, widgets: {}, codeLayout: 'main_layout' }}
        />)

        await waitFor(() => expect(previewResolver.resolve).toHaveBeenCalled())
        const callsBeforeRefresh = previewResolver.resolve.mock.calls.length
        act(() => screen.getByRole('button', { name: 'Refresh' }).click())

        await waitFor(() => expect(previewResolver.resolve.mock.calls.length).toBeGreaterThan(callsBeforeRefresh))
    })

    it('builds theme CSS locally for the unsaved preview', async () => {
        renderWithProviders(<PagePreview
            webpageData={{ id: 86, hostnames: [] }}
            pageVersionData={{ id: 83, effectiveTheme: { id: 5, colors: { brand: '#123456' } } }}
        />)

        await waitFor(() => expect(previewResolver.resolve).toHaveBeenCalledWith(expect.objectContaining({
            themeCss: expect.stringContaining('--brand: #123456'),
        })))
    })
})
