import { describe, expect, it } from 'vitest'
import { getCurrentWidgetEditorData } from '../pageEditorWidgetState'

describe('current widget editor data', () => {
    const selected = {
        id: 'banner', type: 'easy_widgets.BannerWidget', slotName: 'main',
        context: { pageId: 'page-1' },
        config: { link: { type: 'internal', pageId: 2 }, removedField: true },
    }

    it('replaces the opening snapshot with current content and retains editor context', () => {
        const current = { id: 'banner', type: selected.type, config: { link: { type: 'external', url: 'https://eceee.org/' } } }
        expect(getCurrentWidgetEditorData({ main: [current] }, selected))
            .toEqual({ ...selected, ...current })
    })

    it('keeps a removed link removed instead of merging stale config fields', () => {
        expect(getCurrentWidgetEditorData({ main: [{ id: 'banner', config: { link: null } }] }, selected).config)
            .toEqual({ link: null })
    })

    it('resolves nested widgets by their full path', () => {
        const current = { id: 'banner', config: { link: null } }
        const path = ['main', 7, 'content', 'banner']
        const widgets = { main: [{ id: '7', config: { slots: { content: [current] } } }] }
        const nestedSelection = { ...selected, context: { ...selected.context, widgetPath: path } }
        expect(getCurrentWidgetEditorData(widgets, nestedSelection)).toEqual({ ...nestedSelection, ...current })
    })

    it('retains the selection while its widget collection is unavailable', () => {
        expect(getCurrentWidgetEditorData({}, selected)).toBe(selected)
        expect(getCurrentWidgetEditorData({}, null)).toBeNull()
    })
})
