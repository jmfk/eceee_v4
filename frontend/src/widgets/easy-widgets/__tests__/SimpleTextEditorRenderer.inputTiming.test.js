import { expect, it, vi } from 'vitest'
import { SimpleTextEditorRenderer } from '../SimpleTextEditorRenderer'

it('reports real input immediately after synchronizing external content', () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const onChange = vi.fn()
    const renderer = new SimpleTextEditorRenderer(container, { content: 'abcd', onChange })
    try {
        renderer.render()
        expect(onChange).not.toHaveBeenCalled()
        renderer.updateConfig({ content: 'abXcd' })
        expect(onChange).not.toHaveBeenCalled()
        const editor = renderer.editorElement
        editor.setAttribute('contenteditable', 'true')
        editor.focus()
        editor.firstChild.insertData(2, 'Y')
        window.getSelection().setPosition(editor.firstChild, 3)
        editor.dispatchEvent(new Event('input'))
        expect(onChange).toHaveBeenCalledExactlyOnceWith('abYXcd')
        expect(window.getSelection().anchorOffset).toBe(3)
    } finally {
        renderer.destroy()
        container.remove()
    }
})
