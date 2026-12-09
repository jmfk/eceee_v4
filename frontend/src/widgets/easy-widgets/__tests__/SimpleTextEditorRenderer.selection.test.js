import { afterEach, describe, expect, it, vi } from 'vitest'
import { SimpleTextEditorRenderer } from '../SimpleTextEditorRenderer'

vi.mock('../../../utils/wysiwygToolbarManager.js', () => ({
    toolbarManager: { registerEditor: vi.fn(), unregisterEditor: vi.fn() }
}))

const renderers = []
const createEditor = (options = {}) => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const renderer = new SimpleTextEditorRenderer(container, {
        element: 'h1', content: 'Consistently high ratings', ...options,
    })
    renderer.render()
    // jsdom does not reflect the contentEditable property to its focusable attribute.
    renderer.editorElement.setAttribute('contenteditable', 'true')
    renderers.push(renderer)
    return renderer
}
const select = (element, anchor, focus = anchor) => {
    element.focus()
    window.getSelection().setBaseAndExtent(element.firstChild, anchor, element.firstChild, focus)
}
const selectionOffsets = element => {
    const selection = window.getSelection()
    const offset = (node, position) => {
        const range = document.createRange()
        range.selectNodeContents(element)
        range.setEnd(node, position)
        return range.toString().length
    }
    return [offset(selection.anchorNode, selection.anchorOffset), offset(selection.focusNode, selection.focusOffset)]
}

afterEach(() => {
    renderers.splice(0).forEach(renderer => {
        renderer.destroy()
        renderer.container.remove()
    })
    window.getSelection().removeAllRanges()
})

describe('SimpleTextEditorRenderer selection during content updates', () => {
    it('keeps the caret in the focused editor after replacing its text node', () => {
        const renderer = createEditor()
        const editor = renderer.editorElement
        select(editor, 13)

        renderer.updateConfig({ content: 'Consistently great ratings' })

        expect(editor.textContent).toBe('Consistently great ratings')
        expect(selectionOffsets(editor)).toEqual([13, 13])
        expect(document.activeElement).toBe(editor)
    })

    it.each([[3, 10], [10, 3]])('preserves selection direction (%i to %i)', (anchor, focus) => {
        const renderer = createEditor()
        select(renderer.editorElement, anchor, focus)

        renderer.setContent('Consistently great ratings')

        expect(selectionOffsets(renderer.editorElement)).toEqual([anchor, focus])
    })

    it('preserves a selection across replaced inline formatting nodes', () => {
        const renderer = createEditor({ mode: 'inline-rich', content: 'Hello <strong>world</strong>' })
        const editor = renderer.editorElement
        editor.focus()
        window.getSelection().setBaseAndExtent(editor.firstChild, 3, editor.querySelector('strong').firstChild, 4)

        renderer.updateConfig({ content: '<em>Hello</em> world!' })

        expect(selectionOffsets(editor)).toEqual([3, 10])
        expect(window.getSelection().toString()).toBe('lo worl')
    })

    it.each(['XYZ', '<strong>XYZ</strong>'])('keeps the caret after a line break when the next line becomes %s', content => {
        const renderer = createEditor({ mode: 'inline-rich', content: 'abc<br>def' })
        const editor = renderer.editorElement
        editor.focus()
        window.getSelection().setPosition(editor.lastChild, 0)

        renderer.updateConfig({ content: `abc<br>${content}` })

        expect(window.getSelection().anchorNode.textContent).toBe('XYZ')
        expect(window.getSelection().anchorOffset).toBe(0)
        expect(editor.lastChild.contains(window.getSelection().anchorNode)).toBe(true)
    })

    it('keeps a backward selection across line breaks', () => {
        const renderer = createEditor({ mode: 'inline-rich', content: 'abc<br>def' })
        const editor = renderer.editorElement
        editor.focus()
        window.getSelection().setBaseAndExtent(editor.lastChild, 2, editor.firstChild, 1)

        renderer.updateConfig({ content: 'abc<br><em>XYZ</em>' })

        expect(window.getSelection().anchorNode.textContent).toBe('XYZ')
        expect(window.getSelection().anchorOffset).toBe(2)
        expect(window.getSelection().focusNode).toBe(editor.firstChild)
        expect(window.getSelection().focusOffset).toBe(1)
    })

    it('preserves the caret after an empty paragraph', () => {
        const renderer = createEditor({
            mode: 'inline-rich', allowedFormats: ['<p>'], content: '<p>abc</p><p><br></p><p>def</p>'
        })
        const editor = renderer.editorElement
        editor.focus()
        window.getSelection().setPosition(editor.lastChild.firstChild, 0)

        renderer.updateConfig({ content: '<p>abc</p><p><br></p><p><em>XYZ</em></p>' })

        expect(window.getSelection().anchorNode.textContent).toBe('XYZ')
        expect(window.getSelection().anchorOffset).toBe(0)
        expect(editor.lastChild.contains(window.getSelection().anchorNode)).toBe(true)
    })

    it.each(['Short', ''])('clamps a selection to shorter content (%j)', content => {
        const renderer = createEditor()
        select(renderer.editorElement, 20, 10)

        renderer.updateConfig({ content })

        expect(selectionOffsets(renderer.editorElement)).toEqual([content.length, content.length])
    })

    it('leaves focus and selection in another field when an inactive editor updates', () => {
        const renderer = createEditor()
        const other = createEditor({ content: 'Other editor' }).editorElement
        select(other, 2, 7)

        renderer.updateConfig({ content: 'External update' })

        expect(document.activeElement).toBe(other)
        expect(selectionOffsets(other)).toEqual([2, 7])
    })

    it('does not replace the text node when external HTML has the same plain text', () => {
        const renderer = createEditor()
        const editor = renderer.editorElement
        const textNode = editor.firstChild
        select(editor, 13)

        renderer.updateConfig({ content: '<p>Consistently high ratings</p>' })

        expect(editor.firstChild).toBe(textNode)
        expect(selectionOffsets(editor)).toEqual([13, 13])
    })

    it('keeps local typing and its own state echo in the existing DOM', async () => {
        const onChange = vi.fn()
        const renderer = createEditor({ onChange })
        await new Promise(resolve => setTimeout(resolve, 0))
        const editor = renderer.editorElement
        editor.firstChild.insertData(13, 'very ')
        select(editor, 18)
        const textNode = editor.firstChild

        editor.dispatchEvent(new Event('input'))
        renderer.updateConfig({ content: onChange.mock.calls[0][0], onChange: vi.fn() })

        expect(editor.textContent).toBe('Consistently very high ratings')
        expect(editor.firstChild).toBe(textNode)
        expect(selectionOffsets(editor)).toEqual([18, 18])
        expect(onChange).toHaveBeenCalledOnce()
    })
})
