/**
 * SimpleTextEditorRenderer.js
 * Vanilla JS text editor for Hero, Banner, and ContentCard widgets
 * 
 * Supports three modes:
 * - text-only: Plain text editing, no formatting, no toolbar
 * - inline-plain: Plain text editing with simple formatting, no toolbar
 * - inline-rich: Bold, italic, link formatting via global toolbar (no block elements)
 * 
 * Integrates with the global WYSIWYG toolbar system (wysiwygToolbarManager)
 */

import { LinkPickerModal } from '../../components/special-editors/LinkPickerModal.js'

/**
 * Clean HTML to only allow inline formatting
 */
const cleanInlineHTML = (html) => {
    const tempDiv = document.createElement('div')
    tempDiv.innerHTML = html

    // Only allow inline tags
    const allowedTags = ['strong', 'b', 'em', 'i', 'a', 'br']
    const allowedAttributes = ['href', 'target']

    // Remove all non-allowed tags
    const allElements = tempDiv.querySelectorAll('*')
    const elementsToProcess = Array.from(allElements).reverse()

    elementsToProcess.forEach(el => {
        const tagName = el.tagName.toLowerCase()

        if (!allowedTags.includes(tagName)) {
            // Unwrap disallowed tags, keep content
            while (el.firstChild) {
                el.parentNode.insertBefore(el.firstChild, el)
            }
            el.remove()
        } else {
            // Clean attributes
            const attrs = Array.from(el.attributes)
            attrs.forEach(attr => {
                if (!allowedAttributes.includes(attr.name)) {
                    el.removeAttribute(attr.name)
                }
            })
        }
    })

    return tempDiv.innerHTML
}

/**
 * Clean HTML allowing both inline and specified block-level tags
 */
const cleanRichHTML = (html, allowedFormats) => {
    const tempDiv = document.createElement('div')
    tempDiv.innerHTML = html

    // Base inline tags that are always allowed
    const allowedInlineTags = ['strong', 'b', 'em', 'i', 'a', 'br']

    // Extract block tags from allowedFormats
    const allowedBlockTags = []
    if (allowedFormats && Array.isArray(allowedFormats)) {
        allowedFormats.forEach(format => {
            // Extract tag name from format like '<p>' or '<h3>'
            const match = format.match(/^<(\w+)>$/)
            if (match) {
                allowedBlockTags.push(match[1].toLowerCase())
            }
        })
    }

    // Combine inline and block tags
    const allowedTags = [...allowedInlineTags, ...allowedBlockTags]
    const allowedAttributes = ['href', 'target']

    // Remove all non-allowed tags
    const allElements = tempDiv.querySelectorAll('*')
    const elementsToProcess = Array.from(allElements).reverse()

    elementsToProcess.forEach(el => {
        const tagName = el.tagName.toLowerCase()

        if (!allowedTags.includes(tagName)) {
            // Unwrap disallowed tags, keep content
            while (el.firstChild) {
                el.parentNode.insertBefore(el.firstChild, el)
            }
            el.remove()
        } else {
            // Clean attributes
            const attrs = Array.from(el.attributes)
            attrs.forEach(attr => {
                if (!allowedAttributes.includes(attr.name)) {
                    el.removeAttribute(attr.name)
                }
            })
        }
    })

    return tempDiv.innerHTML
}

/**
 * Strip all HTML tags, return plain text
 */
const stripHTML = (html) => {
    const tempDiv = document.createElement('div')
    tempDiv.innerHTML = html
    return tempDiv.textContent || tempDiv.innerText || ''
}

/**
 * Check if content is truly empty (handles whitespace, <br> tags, etc.)
 */
const isEmptyContent = (content) => {
    if (!content) return true

    // Strip HTML and check if only whitespace remains
    const text = stripHTML(content).trim()
    if (text.length === 0) return true

    // Check if content is just a single <br> tag
    const tempDiv = document.createElement('div')
    tempDiv.innerHTML = content.trim()
    const children = Array.from(tempDiv.childNodes)
    if (children.length === 1 && children[0].tagName === 'BR') {
        return true
    }

    return false
}

const selectionBlockTags = new Set(['P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'DIV'])
const selectionLength = (node) => {
    if (node.nodeType === Node.TEXT_NODE) return node.textContent.length
    const textLength = Array.from(node.childNodes).reduce((length, child) => length + selectionLength(child), 0)
    // Keep positions on opposite sides of line and paragraph breaks distinct.
    return textLength + (node.nodeName === 'BR' || selectionBlockTags.has(node.nodeName) ? 1 : 0)
}

// Logical text positions survive replacing DOM nodes; a saved Range does not.
const captureTextSelection = (element) => {
    const doc = element.ownerDocument
    const selection = doc.getSelection()
    if (!element.contains(doc.activeElement) || !selection?.rangeCount ||
        !element.contains(selection.anchorNode) || !element.contains(selection.focusNode)) return null

    const textOffset = (node, offset) => {
        let position = node.nodeType === Node.TEXT_NODE
            ? offset
            : Array.from(node.childNodes).slice(0, offset).reduce((length, child) => length + selectionLength(child), 0)
        for (let current = node; current !== element; current = current.parentNode) {
            for (let sibling = current.previousSibling; sibling; sibling = sibling.previousSibling) {
                position += selectionLength(sibling)
            }
        }
        return position
    }
    return {
        anchor: textOffset(selection.anchorNode, selection.anchorOffset),
        focus: textOffset(selection.focusNode, selection.focusOffset)
    }
}

const restoreTextSelection = (element, savedSelection) => {
    if (!savedSelection) return
    const doc = element.ownerDocument
    const textPosition = (node, offset) => {
        if (node.nodeType === Node.TEXT_NODE) return [node, Math.min(offset, node.textContent.length)]
        for (let index = 0; index < node.childNodes.length; index++) {
            const child = node.childNodes[index]
            const length = selectionLength(child)
            if (offset < length) {
                return child.nodeName === 'BR' ? [node, index] : textPosition(child, offset)
            }
            offset -= length
        }
        // Content may have become shorter or empty.
        return [node, node.childNodes.length]
    }
    doc.getSelection().setBaseAndExtent(
        ...textPosition(element, savedSelection.anchor),
        ...textPosition(element, savedSelection.focus)
    )
}

/**
 * SimpleTextEditorRenderer class
 */
export class SimpleTextEditorRenderer {
    constructor(container, options = {}) {
        this.container = container
        this.options = {
            content: '',
            mode: 'text-only', // 'text-only', 'inline-plain', or 'inline-rich'
            onChange: null,
            placeholder: '',
            element: 'div', // HTML element type: 'div', 'h1', 'h2', 'h5', 'h6'
            className: '', // Stable presentation/design classes for the editable element
            allowedButtons: ['bold', 'italic', 'link', 'format', 'list', 'code', 'quote', 'image'], // Which toolbar buttons to show
            allowedFormats: null, // Restrict allowed paragraph formats (e.g., ['<p>', '<h2>', '<h3>'])
            ...options
        }

        this.editorElement = null
        this.isActive = false
        this.linkPickerModal = null

        // Track last externally-provided content to prevent unnecessary updates
        this.lastExternalContent = options.content || ''
        // Track whether we're currently processing an internal change
        this.isInternalChange = false

        // Bind methods
        this.handleContentChange = this.handleContentChange.bind(this)
        this.handleKeyDown = this.handleKeyDown.bind(this)
        this.handlePaste = this.handlePaste.bind(this)
        this.handleCommand = this.handleCommand.bind(this)
        this.activate = this.activate.bind(this)
        this.deactivate = this.deactivate.bind(this)
        this.updateEmptyState = this.updateEmptyState.bind(this)
    }

    /**
     * Get current content property (for external access)
     */
    get content() {
        return this.getContent()
    }

    /**
     * Render the editor
     */
    render() {
        // Clear container
        this.container.innerHTML = ''

        // Create editor element
        this.createEditor()
        this.container.appendChild(this.editorElement)

        // Set initial content
        this.setContent(this.options.content)

        // Update empty state after initial render
        setTimeout(() => {
            this.updateEmptyState()
        }, 0)
    }

    /**
     * Create editor element
     */
    createEditor() {
        this.editorElement = document.createElement(this.options.element)
        this.editorElement.contentEditable = true
        this.editorElement.className = ['simple-text-editor', 'outline-none', this.options.className]
            .filter(Boolean)
            .join(' ')

        // Add placeholder attribute if provided
        if (this.options.placeholder) {
            this.editorElement.setAttribute('data-placeholder', this.options.placeholder)
        }

        // Add event listeners
        this.editorElement.addEventListener('input', this.handleContentChange)
        this.editorElement.addEventListener('paste', this.handlePaste)
        this.editorElement.addEventListener('keydown', this.handleKeyDown)

        // For inline-rich mode only, listen for commands from global toolbar
        // inline-plain mode doesn't use the toolbar
        if (this.options.mode === 'inline-rich') {
            this.editorElement.addEventListener('wysiwyg-command', this.handleCommand)
        }

        // Focus/blur handlers for activation/deactivation
        this.editorElement.addEventListener('focus', this.activate)
        this.editorElement.addEventListener('blur', this.deactivate)
    }

    /**
     * Set content
     */
    setContent(content) {
        if (!this.editorElement) return

        const isPlainText = this.options.mode === 'text-only' || this.options.mode === 'inline-plain'
        const nextContent = isPlainText
            ? stripHTML(content || '')
            : this.options.allowedFormats
                ? cleanRichHTML(content || '', this.options.allowedFormats)
                : cleanInlineHTML(content || '')

        // Compare normalized content so equivalent state echoes preserve DOM and undo.
        const currentContent = this.getContent()
        if (nextContent === currentContent) {
            this.lastExternalContent = nextContent
            return
        }

        const savedSelection = captureTextSelection(this.editorElement)

        // Mark as internal change to prevent onChange from triggering
        this.isInternalChange = true

        if (isPlainText) {
            // Plain text only
            this.editorElement.textContent = nextContent
        } else {
            this.editorElement.innerHTML = nextContent
        }

        restoreTextSelection(this.editorElement, savedSelection)

        // Update last external content
        this.lastExternalContent = nextContent

        // Reset internal change flag after a tick
        setTimeout(() => {
            this.isInternalChange = false
            // Update empty state after content is set
            this.updateEmptyState()
        }, 0)
    }

    /**
     * Get content
     */
    getContent() {
        if (!this.editorElement) return ''

        if (this.options.mode === 'text-only' || this.options.mode === 'inline-plain') {
            return this.editorElement.textContent || ''
        } else if (this.options.allowedFormats) {
            // When allowedFormats is set, preserve block-level tags
            return cleanRichHTML(this.editorElement.innerHTML, this.options.allowedFormats)
        } else {
            // Legacy behavior: only inline tags
            return cleanInlineHTML(this.editorElement.innerHTML)
        }
    }

    /**
     * Update empty state class on editor element
     */
    updateEmptyState() {
        if (!this.editorElement) return

        // Check both the content string and the actual DOM element
        const content = this.getContent()
        let isEmpty = isEmptyContent(content)

        // Also check if the DOM element is visually empty (only has <br> or whitespace)
        if (!isEmpty) {
            const children = Array.from(this.editorElement.childNodes)
            const hasOnlyBr = children.length === 1 &&
                children[0].nodeType === Node.ELEMENT_NODE &&
                children[0].tagName === 'BR'
            const hasOnlyText = children.length === 1 &&
                children[0].nodeType === Node.TEXT_NODE &&
                (!children[0].textContent || children[0].textContent.trim() === '')
            const hasOnlyWhitespace = children.length > 0 &&
                children.every(node => {
                    if (node.nodeType === Node.TEXT_NODE) {
                        return !node.textContent || node.textContent.trim() === ''
                    }
                    if (node.nodeType === Node.ELEMENT_NODE && node.tagName === 'BR') {
                        return true
                    }
                    return false
                })

            isEmpty = hasOnlyBr || hasOnlyText || hasOnlyWhitespace
        }

        if (isEmpty) {
            this.editorElement.classList.add('is-empty')
        } else {
            this.editorElement.classList.remove('is-empty')
        }
    }

    /**
     * Handle content change
     */
    handleContentChange() {
        // Update empty state
        this.updateEmptyState()

        // Don't trigger onChange if this is an internal change (from setContent)
        if (this.isInternalChange) {
            return
        }

        if (this.options.onChange) {
            const content = this.getContent()
            // Only call onChange if content actually changed from last external content
            if (content !== this.lastExternalContent) {
                this.lastExternalContent = content
                this.options.onChange(content)
            }
        }
    }

    /**
     * Handle paste
     */
    handlePaste(e) {
        e.preventDefault()

        // Get plain text from clipboard
        const text = e.clipboardData.getData('text/plain')

        if (this.options.mode === 'text-only' || this.options.mode === 'inline-plain') {
            // Insert as plain text
            document.execCommand('insertText', false, text)
        } else {
            // Get HTML if available
            const html = e.clipboardData.getData('text/html')

            if (html) {
                // Clean and insert HTML - use cleanRichHTML if allowedFormats is set
                const cleaned = this.options.allowedFormats
                    ? cleanRichHTML(html, this.options.allowedFormats)
                    : cleanInlineHTML(html)
                document.execCommand('insertHTML', false, cleaned)
            } else {
                // Insert plain text
                document.execCommand('insertText', false, text)
            }
        }
    }

    /**
     * Handle keydown
     */
    handleKeyDown(e) {
        // Handle Enter key
        if (e.key === 'Enter') {
            // In HTML mode (inline-rich with allowedFormats), create new paragraph
            if (this.options.mode === 'inline-rich' && this.options.allowedFormats) {
                e.preventDefault()

                // Get the current selection
                const selection = window.getSelection()
                const range = selection.getRangeAt(0)

                // Create a new paragraph element
                const newParagraph = document.createElement('p')
                newParagraph.innerHTML = '<br>' // Placeholder for cursor

                // Find the current block element
                let currentBlock = range.commonAncestorContainer
                if (currentBlock.nodeType === Node.TEXT_NODE) {
                    currentBlock = currentBlock.parentElement
                }

                // Walk up to find the block-level element
                while (currentBlock && currentBlock !== this.editorElement && !['P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'DIV'].includes(currentBlock.tagName)) {
                    currentBlock = currentBlock.parentElement
                }

                // If we're at the end of a block, insert after it
                if (currentBlock && currentBlock !== this.editorElement) {
                    currentBlock.parentNode.insertBefore(newParagraph, currentBlock.nextSibling)

                    // Move cursor to the new paragraph
                    const newRange = document.createRange()
                    newRange.setStart(newParagraph, 0)
                    newRange.collapse(true)
                    selection.removeAllRanges()
                    selection.addRange(newRange)
                } else {
                    // Fallback: insert paragraph at current position
                    document.execCommand('insertHTML', false, '<p><br></p>')
                }

                this.handleContentChange()
                return
            }

            // In inline-only modes, insert line break
            e.preventDefault()
            document.execCommand('insertHTML', false, '<br>')
        }

        // Shortcuts for inline-rich mode only (not inline-plain)
        if (this.options.mode === 'inline-rich') {
            if (e.metaKey || e.ctrlKey) {
                if (e.key === 'b') {
                    e.preventDefault()
                    document.execCommand('bold', false, null)
                    this.handleContentChange()
                } else if (e.key === 'i') {
                    e.preventDefault()
                    document.execCommand('italic', false, null)
                    this.handleContentChange()
                } else if (e.key === 'k') {
                    e.preventDefault()
                    this.insertLink()
                }
            }
        }
    }

    /**
     * Handle command from global toolbar
     */
    handleCommand(e) {
        const { command, value } = e.detail

        if (command === 'createLink') {
            this.insertLink()
        } else if (command === 'bold' || command === 'italic') {
            document.execCommand(command, false, null)
            this.editorElement.focus()
            this.handleContentChange()
        } else if (command === 'formatBlock') {
            document.execCommand('formatBlock', false, value)
            this.editorElement.focus()
            this.handleContentChange()
        }
    }

    /**
     * Insert/edit link
     */
    insertLink() {
        const selection = window.getSelection()
        if (!selection.rangeCount) return

        const range = selection.getRangeAt(0)
        let url = ''
        let linkElement = null
        let selectedText = selection.toString()

        // Check if we're inside a link
        let node = selection.anchorNode
        while (node && node !== this.editorElement) {
            if (node.tagName === 'A') {
                linkElement = node
                url = linkElement.href
                break
            }
            node = node.parentElement
        }

        // Initialize LinkPickerModal if not already done
        if (!this.linkPickerModal) {
            this.linkPickerModal = new LinkPickerModal()
        }

        // Get current page context from options
        const currentPageId = this.options?.pageId || null
        const currentSiteRootId = this.options?.siteRootId || null
        const namespace = this.options?.namespace || null

        // Show the link picker
        this.linkPickerModal.show({
            url: url,
            text: selectedText,
            openInNewTab: linkElement && linkElement.getAttribute('target') === '_blank',
            linkElement: linkElement,
            currentPageId: currentPageId,
            currentSiteRootId: currentSiteRootId,
            namespace: namespace
        }).then(result => {
            if (result.action === 'remove') {
                // Remove link
                if (linkElement) {
                    const parent = linkElement.parentNode
                    while (linkElement.firstChild) {
                        parent.insertBefore(linkElement.firstChild, linkElement)
                    }
                    parent.removeChild(linkElement)
                    this.handleContentChange()
                }
            } else if (result.action === 'insert') {
                const newUrl = result.url
                const newText = result.replaceText ? result.text : selectedText
                const openInNewTab = result.openInNewTab

                if (linkElement) {
                    // Update existing link
                    linkElement.href = newUrl
                    if (openInNewTab) {
                        linkElement.setAttribute('target', '_blank')
                    } else {
                        linkElement.removeAttribute('target')
                    }
                    if (result.replaceText && newText) {
                        linkElement.textContent = newText
                    }
                } else {
                    // Create new link
                    // Restore selection
                    selection.removeAllRanges()
                    selection.addRange(range)

                    // Create link element
                    const link = document.createElement('a')
                    link.href = newUrl
                    if (openInNewTab) {
                        link.setAttribute('target', '_blank')
                    }
                    link.textContent = newText || selectedText || newUrl

                    // Insert link at current position
                    range.deleteContents()
                    range.insertNode(link)

                    // Move cursor after link
                    range.setStartAfter(link)
                    range.collapse(true)
                    selection.removeAllRanges()
                    selection.addRange(range)
                }

                this.handleContentChange()
            }

            this.editorElement.focus()
        }).catch(() => {
            // User cancelled
            this.editorElement.focus()
        })
    }

    /**
     * Get toolbar state for global toolbar
     * Returns formatting state at current cursor position
     */
    getToolbarState() {
        if (this.options.mode !== 'inline-rich') {
            return {
                mode: this.options.mode,
                bold: false,
                italic: false,
                link: false,
                allowedButtons: this.options.allowedButtons || []
            }
        }

        const selection = window.getSelection()
        const state = {
            mode: 'inline-rich',
            bold: document.queryCommandState('bold'),
            italic: document.queryCommandState('italic'),
            link: false,
            format: 'Paragraph', // Default
            insertUnorderedList: false,
            insertOrderedList: false,
            code: false,
            quote: false,
            allowedButtons: this.options.allowedButtons || ['bold', 'italic', 'link', 'format', 'list', 'code', 'quote', 'image'],
            allowedFormats: this.options.allowedFormats
        }

        if (selection.rangeCount > 0) {
            const range = selection.getRangeAt(0)

            // Check for block format
            let currentElement = range.commonAncestorContainer
            if (currentElement.nodeType === Node.TEXT_NODE) {
                currentElement = currentElement.parentElement
            }

            // Walk up to find the formatting element
            while (currentElement && currentElement !== this.editorElement) {
                const tagName = currentElement.tagName?.toLowerCase()

                if (tagName === 'p') {
                    state.format = 'Paragraph'
                    break
                } else if (tagName && tagName.match(/^h[1-6]$/)) {
                    const level = tagName.charAt(1)
                    state.format = `Heading ${level}`
                    break
                }

                currentElement = currentElement.parentElement
            }

            // Check for links
            let node = selection.anchorNode
            while (node && node !== this.editorElement) {
                if (node.tagName === 'A') {
                    state.link = true
                    break
                }
                node = node.parentElement
            }
        }

        return state
    }

    /**
     * Activate editor (register with global toolbar for inline-rich mode)
     */
    activate() {
        clearTimeout(this.deactivationTimeout)
        this.isActive = true

        // Only register with toolbar manager for inline-rich mode
        if (this.options.mode === 'inline-rich') {
            // Dynamically import to avoid circular dependencies
            import('../../utils/wysiwygToolbarManager.js').then(({ toolbarManager }) => {
                toolbarManager.registerEditor(this)
            })
        }
    }

    /**
     * Deactivate editor (unregister from global toolbar)
     */
    deactivate() {
        // Small delay to allow button clicks to register
        clearTimeout(this.deactivationTimeout)
        this.deactivationTimeout = setTimeout(() => {
            if (this.editorElement?.contains(document.activeElement) || this.options.isToolbarActive?.()) return
            this.isActive = false

            // Unregister from toolbar manager for inline-rich mode
            if (this.options.mode === 'inline-rich') {
                import('../../utils/wysiwygToolbarManager.js').then(({ toolbarManager }) => {
                    toolbarManager.unregisterEditor(this)
                })
            }
        }, 200)
    }

    /**
     * Update configuration
     */
    updateConfig(newOptions) {
        // Update onChange callback without re-rendering
        if (newOptions.onChange !== undefined) {
            this.options.onChange = newOptions.onChange
        }

        // Update other options
        if (newOptions.mode !== undefined) {
            this.options.mode = newOptions.mode
        }
        if (newOptions.element !== undefined) {
            this.options.element = newOptions.element
        }
        if (newOptions.className !== undefined) {
            this.options.className = newOptions.className
            if (this.editorElement) {
                this.editorElement.className = ['simple-text-editor', 'outline-none', newOptions.className]
                    .filter(Boolean)
                    .join(' ')
            }
        }
        if (newOptions.placeholder !== undefined) {
            this.options.placeholder = newOptions.placeholder
            if (this.editorElement) {
                this.editorElement.setAttribute('data-placeholder', newOptions.placeholder)
            }
        }
        if (newOptions.allowedButtons !== undefined) {
            this.options.allowedButtons = newOptions.allowedButtons
        }
        if (newOptions.allowedFormats !== undefined) {
            this.options.allowedFormats = newOptions.allowedFormats
        }
        if (newOptions.siteRootId !== undefined) {
            this.options.siteRootId = newOptions.siteRootId
        }
        if (newOptions.pageId !== undefined) {
            this.options.pageId = newOptions.pageId
        }

        // Update content if it changed and is different from current editor content
        if (newOptions.content !== undefined) {
            const currentContent = this.getContent()
            // Only update if external content is different from what editor currently has
            // AND it's different from what we last set externally
            if (newOptions.content !== currentContent && newOptions.content !== this.lastExternalContent) {
                this.setContent(newOptions.content)
                // Update empty state after content is set
                setTimeout(() => {
                    this.updateEmptyState()
                }, 0)
            }
        }
    }

    /**
     * Destroy editor
     */
    destroy() {
        clearTimeout(this.deactivationTimeout)
        this.isActive = false
        if (this.options.mode === 'inline-rich') {
            import('../../utils/wysiwygToolbarManager.js').then(({ toolbarManager }) => {
                toolbarManager.unregisterEditor(this)
            })
        }

        // Remove event listeners
        if (this.editorElement) {
            this.editorElement.removeEventListener('input', this.handleContentChange)
            this.editorElement.removeEventListener('paste', this.handlePaste)
            this.editorElement.removeEventListener('keydown', this.handleKeyDown)
            this.editorElement.removeEventListener('wysiwyg-command', this.handleCommand)
            this.editorElement.removeEventListener('focus', this.activate)
            this.editorElement.removeEventListener('blur', this.deactivate)
        }

        // Clear container
        if (this.container) {
            this.container.innerHTML = ''
        }

        this.editorElement = null
    }
}

export default SimpleTextEditorRenderer
