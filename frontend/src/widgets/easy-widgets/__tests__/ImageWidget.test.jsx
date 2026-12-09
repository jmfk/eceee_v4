import React from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

let externalChangeCallbacks = []
const imgproxyApi = vi.hoisted(() => ({ getUrl: vi.fn() }))
const mediaCollectionsApi = vi.hoisted(() => ({ getFiles: vi.fn() }))
const themeState = vi.hoisted(() => ({ currentTheme: null }))

vi.mock('../../../hooks/useTheme', () => ({
    useTheme: () => themeState
}))

vi.mock('../../../contexts/unified-data/context/UnifiedDataContext', () => ({
    useUnifiedData: () => ({
        useExternalChanges: vi.fn((componentId, callback) => {
            externalChangeCallbacks.push({ componentId, callback })
        }),
        publishUpdate: vi.fn(),
        getState: vi.fn()
    })
}))

vi.mock('../../../contexts/unified-data/hooks', () => ({
    useEditorContext: () => 'page'
}))

vi.mock('../../../utils/imgproxySecure', () => ({
    getImgproxyUrl: imgproxyApi.getUrl,
}))

vi.mock('../../../api/media', () => ({
    mediaCollectionsApi,
}))

vi.mock('../../../components/media/MediaSelectModal', () => ({
    default: ({ onSelect, onClose }) => <div role="dialog">
        <button onClick={() => onSelect([{ id: 'new', url: '/new.jpg', title: 'New image' }])}>Choose image</button>
        <button onClick={() => onSelect(null)}>Remove image</button>
        <button onClick={onClose}>Close</button>
    </div>
}))

import ImageWidget from '../ImageWidget'

const config = autoPlay => ({
    displayType: 'carousel',
    autoPlay,
    autoPlayInterval: 1,
    mediaItems: [
        { id: 'first', type: 'image', url: '/first.jpg', altText: 'First' },
        { id: 'second', type: 'image', url: '/second.jpg', altText: 'Second' }
    ]
})

const stateWithConfig = nextConfig => ({
    versions: {
        current: {
            widgets: {
                main: [{ id: 'image-1', type: 'easy_widgets.ImageWidget', config: nextConfig }]
            }
        }
    },
    metadata: { currentVersionId: 'current' }
})

describe('ImageWidget', () => {
    beforeEach(() => {
        externalChangeCallbacks = []
        themeState.currentTheme = null
        vi.useFakeTimers()
        vi.clearAllMocks()
        imgproxyApi.getUrl.mockImplementation(sourceUrl => Promise.resolve(`/imgproxy/resize:fit/${sourceUrl}`))
        mediaCollectionsApi.getFiles.mockImplementation(() => () => Promise.resolve({ results: [] }))
    })

    it('updates the custom image-style heading from unsaved widget settings', async () => {
        vi.useRealTimers()
        themeState.currentTheme = { imageStyles: { partners: {
            template: '{{#title}}<h4 class="partner-images-heading">{{title}}</h4>{{/title}}{{#images}}<img src="{{url}}" title="{{title}}">{{/images}}',
        } } }
        const config = { imageStyle: 'partners', title: 'Our 2026 Partners', image: { url: '/partner.png', title: 'Partner logo' } }
        const props = { mode: 'editor', widgetId: 'image-1', slotName: 'main' }
        const { rerender } = render(<ImageWidget {...props} config={config} />)

        await waitFor(() => expect(screen.getByRole('heading', { name: 'Our 2026 Partners' })).toBeVisible())
        rerender(<ImageWidget {...props} config={{ ...config, title: 'Our 2027 Partners' }} />)
        await waitFor(() => expect(screen.getByRole('heading', { name: 'Our 2027 Partners' })).toBeVisible())
        expect(screen.getByRole('img')).toHaveAttribute('title', 'Partner logo')
        rerender(<ImageWidget {...props} config={{ ...config, title: '' }} />)
        await waitFor(() => expect(screen.queryByRole('heading')).toBeNull())
    })

    it('keeps randomized images in the same order across unrelated re-renders', async () => {
        const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0.42)
        const randomizedConfig = {
            displayType: 'gallery',
            randomize: true,
            showCaptions: true,
            mediaItems: [
                { id: 'first', type: 'image', url: '/first.jpg', altText: 'First' },
                { id: 'second', type: 'image', url: '/second.jpg', altText: 'Second' },
                { id: 'third', type: 'image', url: '/third.jpg', altText: 'Third' }
            ]
        }

        const { rerender } = render(
            <ImageWidget
                mode="editor"
                widgetId="image-1"
                slotName="main"
                config={randomizedConfig}
            />
        )
        const initialOrder = (await screen.findAllByRole('img')).map(image => image.alt)

        rerender(
            <ImageWidget
                mode="editor"
                widgetId="image-1"
                slotName="main"
                config={{
                    ...randomizedConfig,
                    showCaptions: false,
                    mediaItems: randomizedConfig.mediaItems.map(item => ({ ...item }))
                }}
            />
        )

        expect((await screen.findAllByRole('img')).map(image => image.alt)).toEqual(initialOrder)
        randomSpy.mockRestore()
    })

    it('stops carousel auto-play when the editor setting is turned off', async () => {
        const { container } = render(
            <ImageWidget
                mode="editor"
                widgetId="image-1"
                slotName="main"
                config={config(true)}
            />
        )

        expect(await screen.findByTitle('Pause slideshow')).toBeInTheDocument()
        let track = container.querySelector('.flex.transition-transform')

        act(() => {
            vi.advanceTimersByTime(1000)
        })
        expect(track).toHaveStyle({ transform: 'translateX(-100%)' })

        const subscription = externalChangeCallbacks.find(
            item => item.componentId === 'imagewidget-image-1'
        )
        await act(async () => {
            subscription.callback(stateWithConfig(config(false)))
            await Promise.resolve()
        })

        expect(await screen.findByTitle('Play slideshow')).toBeInTheDocument()
        track = container.querySelector('.flex.transition-transform')
        act(() => {
            vi.advanceTimersByTime(1000)
        })
        expect(track).toHaveStyle({ transform: 'translateX(-100%)' })
    })

    it('renders the canonical single image selected by ImageInput through imgproxy', async () => {
        render(
            <ImageWidget
                mode="editor"
                widgetId="image-1"
                slotName="main"
                config={{
                    image: {
                        id: 'media-1',
                        imgproxy_base_url: '/full-size.jpg',
                        thumbnail_url: '/thumbnail.jpg',
                        title: 'The power of light',
                    },
                    displayType: 'gallery',
                }}
            />
        )

        expect(await screen.findByRole('img', { name: 'The power of light' })).toHaveAttribute(
            'src',
            '/imgproxy/resize:fit//full-size.jpg'
        )
        expect(imgproxyApi.getUrl).toHaveBeenCalledWith('/full-size.jpg', {
            width: 896,
            resize_type: 'fit',
            quality: 85,
            format: 'webp',
        })
    })

    it('signs collection images using their storage URL while retaining the stable media URL', async () => {
        const id = '0811cd9e-8132-4864-9b1a-8e3027f017d7'
        const storageUrl = 'https://media.example/uploads/ademe.png'
        mediaCollectionsApi.getFiles.mockImplementation((_collectionId, params) => () => Promise.resolve(params.page === 1
            ? { results: [{ id, fileType: 'image', imgproxyBaseUrl: storageUrl, title: 'ademe', width: 698 }], next: '?page=2' }
            : { results: [{ id: 'second', fileType: 'image', imgproxyBaseUrl: '/rockwool.png', title: 'rockwool' }], next: null }))

        render(<ImageWidget mode="editor" widgetId="image-1" slotName="main" config={{
            image: { id: 'collection-1', type: 'collection', namespace: 'default' },
            displayType: 'gallery',
        }} />)

        expect(await screen.findByRole('img', { name: 'ademe' })).toHaveAttribute(
            'src', `/imgproxy/resize:fit/${storageUrl}`
        )
        expect(await screen.findByRole('img', { name: 'rockwool' })).toBeInTheDocument()
        expect(mediaCollectionsApi.getFiles).toHaveBeenCalledWith('collection-1', { namespace: 'default', page: 2 })
        expect(imgproxyApi.getUrl).toHaveBeenCalledWith(storageUrl, {
            width: 698, resize_type: 'fit', quality: 85, format: 'webp',
        })
    })

    it('uses a stable URL for a selected library image so replacements remain visible', async () => {
        const id = '0811cd9e-8132-4864-9b1a-8e3027f017d7'
        render(<ImageWidget mode="editor" widgetId="image-1" slotName="main" config={{
            image: { id, imgproxyBaseUrl: 'https://media.example/uploads/old-version.png', title: 'Logo' },
        }} />)

        expect(await screen.findByRole('img', { name: 'Logo' })).toHaveAttribute(
            'src', `/api/v1/media/file/${id}/`
        )
        expect(imgproxyApi.getUrl).not.toHaveBeenCalled()
    })

    it('renders safe inline images when imgproxy returns the source unchanged', async () => {
        const inlineSvg = 'data:image/svg+xml,%3Csvg%20xmlns=%22http://www.w3.org/2000/svg%22/%3E'
        imgproxyApi.getUrl.mockResolvedValue(inlineSvg)

        render(
            <ImageWidget
                mode="editor"
                widgetId="image-1"
                slotName="main"
                config={{
                    displayType: 'gallery',
                    mediaItems: [{ type: 'image', url: inlineSvg, altText: 'Error page illustration' }],
                }}
            />
        )

        expect(await screen.findByRole('img', { name: 'Error page illustration' })).toHaveAttribute('src', inlineSvg)
    })

    it('does not refetch collection files when unrelated widget config changes', async () => {
        const collectionConfig = {
            displayType: 'gallery',
            mediaItems: [],
            image: {
                id: 'collection-1',
                type: 'collection',
                namespace: 'default',
            },
        }

        render(
            <ImageWidget
                mode="editor"
                widgetId="image-1"
                slotName="main"
                config={collectionConfig}
            />
        )

        await waitFor(() => expect(mediaCollectionsApi.getFiles).toHaveBeenCalledTimes(1))

        const subscription = externalChangeCallbacks.find(
            item => item.componentId === 'imagewidget-image-1'
        )
        await act(async () => {
            subscription.callback(stateWithConfig({
                ...collectionConfig,
                showCaptions: true,
                image: { ...collectionConfig.image },
                mediaItems: [],
            }))
            await Promise.resolve()
        })

        expect(mediaCollectionsApi.getFiles).toHaveBeenCalledTimes(1)
    })

    it('renders embedded collection samples when the saved collection no longer exists', async () => {
        mediaCollectionsApi.getFiles.mockImplementation(() => () => Promise.reject(new Error('Not found')))

        render(
            <ImageWidget
                mode="editor"
                widgetId="image-1"
                slotName="main"
                config={{
                    displayType: 'gallery',
                    image: {
                        id: 'missing-collection',
                        type: 'collection',
                        namespace: 'default',
                        sample_images: [
                            { id: 'sample-1', title: 'Partner logo', imgproxy_base_url: '/partner-logo.png' },
                        ],
                    },
                    mediaItems: [],
                }}
            />
        )

        expect(await screen.findByRole('img', { name: 'Partner logo' })).toHaveAttribute(
            'src',
            '/imgproxy/resize:fit//partner-logo.png'
        )
    })

    it('hides stale collection samples after a successful empty response', async () => {
        mediaCollectionsApi.getFiles.mockImplementation(() => () => Promise.resolve({ results: [], next: null }))

        const { container } = render(<ImageWidget mode="editor" widgetId="image-1" slotName="main" config={{
            displayType: 'gallery',
            image: { id: 'collection-1', type: 'collection', sample_images: [
                { id: 'sample-1', title: 'Old logo', imgproxy_base_url: '/old-logo.png' },
            ] },
            imageUrl: '/stale-legacy.png',
        }} />)

        expect(await screen.findByText('This collection has no images')).toBeInTheDocument()
        expect(screen.queryByRole('img', { name: 'Old logo' })).not.toBeInTheDocument()
        expect(container.querySelector('img')).toBeNull()
    })
})


describe('ImageWidget inline selection', () => {
    beforeEach(() => {
        vi.useRealTimers()
        vi.clearAllMocks()
        imgproxyApi.getUrl.mockImplementation(url => Promise.resolve(url))
    })

    it('offers image selection from the empty placeholder without a size control', async () => {
        const onConfigChange = vi.fn()
        render(<ImageWidget mode="editor" config={{}} onConfigChange={onConfigChange} />)
        expect(screen.getByRole('img', { name: 'No image selected' })).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: /Image size/ })).not.toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'Image' }))
        fireEvent.click(screen.getByText('Choose image'))
        expect(await screen.findByRole('img', { name: 'New image' })).toHaveAttribute('src', '/new.jpg')
        expect(onConfigChange).toHaveBeenCalledTimes(1)
        expect(onConfigChange.mock.calls[0][0].image.id).toBe('new')
    })

    it('clears cached sources when removing an image', async () => {
        const onConfigChange = vi.fn()
        render(<ImageWidget mode="editor" config={{ image: { url: '/old.jpg' }, mediaItems: [{ url: '/stale.jpg' }], imageUrl: '/cached.jpg' }} onConfigChange={onConfigChange} />)
        fireEvent.click(screen.getByRole('button', { name: 'Image' }))
        fireEvent.click(screen.getByText('Remove image'))
        expect(await screen.findByRole('img', { name: 'No image selected' })).toBeInTheDocument()
        expect(onConfigChange).toHaveBeenCalledWith({ image: null })
    })

    it('does not publish the editor placeholder or controls', () => {
        render(<ImageWidget mode="preview" config={{}} />)
        expect(screen.queryByRole('toolbar')).not.toBeInTheDocument()
        expect(screen.queryByRole('img', { name: 'No image selected' })).not.toBeInTheDocument()
    })
})
