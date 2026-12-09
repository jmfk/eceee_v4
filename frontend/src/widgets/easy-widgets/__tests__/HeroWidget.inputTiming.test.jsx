import React from 'react'
import { act, render } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import HeroWidget from '../HeroWidget'

const udc = vi.hoisted(() => ({ state: null, onExternalChange: null }))
vi.mock('../../../contexts/unified-data/context/UnifiedDataContext', () => ({
    useUnifiedData: () => ({
        getState: () => udc.state,
        useExternalChanges: (_id, callback) => { udc.onExternalChange = callback }
    })
}))
vi.mock('../../../contexts/unified-data/hooks', () => ({ useEditorContext: () => 'page' }))
vi.mock('../../../components/media/MediaSelectModal', () => ({ default: () => null }))

const initialConfig = { header: 'Hero heading', beforeText: 'Before heading', afterText: 'After heading' }
const stateWithConfig = config => ({
    metadata: { currentVersionId: 'v1' },
    versions: { v1: { widgets: { hero: [{ id: 'hero-1', config }] } } }
})
const select = (editor, anchor, focus = anchor) => {
    // jsdom does not implement the contentEditable property used by the real editor.
    editor.setAttribute('contenteditable', 'true')
    editor.focus()
    window.getSelection().setBaseAndExtent(editor.firstChild, anchor, editor.firstChild, focus)
}
const offsets = editor => {
    const selection = window.getSelection()
    return [
        [selection.anchorNode, selection.anchorOffset],
        [selection.focusNode, selection.focusOffset]
    ].map(([node, offset]) => {
        const range = document.createRange()
        range.selectNodeContents(editor)
        range.setEnd(node, offset)
        return range.toString().length
    })
}

beforeEach(() => { udc.state = stateWithConfig(initialConfig) })
describe('hero input between render and passive effects', () => {
    it.each([
        ['header', '.hero-header', 'Hero Xheading'],
        ['beforeText', '.hero-before-text', 'BeforXe heading'],
        ['afterText', '.hero-after-text', 'AfterX heading']
    ])('keeps the newest %s input when a pending effect runs', async (field, selector, expected) => {
        const changes = vi.fn()
        function Race({ tick }) {
            React.useLayoutEffect(() => {
                if (!tick) return
                const el = document.querySelector(selector)
                el.firstChild.insertData(5, 'X')
                select(el, 6)
                el.dispatchEvent(new Event('input', { bubbles: true }))
            }, [tick])
            return <HeroWidget mode="editor" widgetId="hero-1" slotName="hero"
                config={initialConfig} onConfigChange={next => {
                    changes(next)
                    udc.state = stateWithConfig(next)
                }} />
        }
        const { container, rerender } = render(<Race tick={0} />)
        await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
        await act(async () => { rerender(<Race tick={1} />) })
        const editor = container.querySelector(selector)
        expect(editor.textContent).toBe(expected)
        expect(udc.state.versions.v1.widgets.hero[0].config[field]).toBe(expected)
        expect(offsets(editor)).toEqual([6, 6])
        expect(changes).toHaveBeenCalledOnce()
    })
})
