import React, { useState } from 'react'
import { act, fireEvent, render } from '@testing-library/react'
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
function EchoingHero() {
    const [config, setConfig] = useState(initialConfig)
    return <HeroWidget mode="editor" widgetId="hero-1" slotName="hero" config={config}
        onConfigChange={next => {
            udc.state = stateWithConfig(next)
            setConfig(next)
        }} />
}

beforeEach(() => {
    udc.state = stateWithConfig(initialConfig)
    udc.onExternalChange = null
})

describe('hero selection with real inline editors', () => {
    it.each([
        ['header', '.hero-header'],
        ['beforeText', '.hero-before-text'],
        ['afterText', '.hero-after-text']
    ])('preserves a backward selection when %s changes externally', (field, selector) => {
        const onConfigChange = vi.fn()
        const { container } = render(<HeroWidget mode="editor" widgetId="hero-1" slotName="hero"
            config={initialConfig} onConfigChange={onConfigChange} />)
        const editor = container.querySelector(selector)
        select(editor, 8, 3)

        act(() => {
            udc.state = stateWithConfig({ ...initialConfig, [field]: 'Updated heading' })
            udc.onExternalChange(udc.state)
        })

        expect(container.querySelector(selector)).toBe(editor)
        expect(editor.textContent).toBe('Updated heading')
        expect(offsets(editor)).toEqual([8, 3])
        expect(document.activeElement).toBe(editor)
        expect(onConfigChange).not.toHaveBeenCalled()
    })

    it('does not roll back typing when an older queued state snapshot arrives after a rerender', async () => {
        const { container } = render(<EchoingHero />)
        await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
        const editor = container.querySelector('.hero-header')
        const staleState = udc.state
        editor.firstChild.insertData(5, 'new ')
        select(editor, 9)
        const textNode = editor.firstChild

        fireEvent.input(editor)
        act(() => udc.onExternalChange(staleState))

        expect(editor.textContent).toBe('Hero new heading')
        expect(editor.firstChild).toBe(textNode)
        expect(offsets(editor)).toEqual([9, 9])
        expect(udc.state.versions.v1.widgets.hero[0].config.header).toBe('Hero new heading')
    })
})
