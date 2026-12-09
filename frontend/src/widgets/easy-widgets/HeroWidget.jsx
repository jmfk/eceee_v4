import { themeColorValue } from '../../rendering/themeColorValue'
import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react'
import { Sparkles, Layers } from 'lucide-react'
import { getImgproxyUrlFromImage } from '../../utils/imgproxySecure'
import { SimpleTextEditorRenderer } from './SimpleTextEditorRenderer'
import { useUnifiedData } from '../../contexts/unified-data/context/UnifiedDataContext'
import { useEditorContext } from '../../contexts/unified-data/hooks'
import { lookupWidget, hasWidgetContentChanged } from '../../utils/widgetUtils'
import MediaSelectModal from '../../components/media/MediaSelectModal'
import { WidgetEditorButton } from './WidgetEditorControls'

/**
 * EASY Hero Widget Component
 * Hero section with header text, optional before/after text, background image, and customizable colors
 */
const HeroWidget = ({
    config = {},
    mode = 'preview',
    widgetId = null,
    slotName = null,
    onConfigChange = null,
    widgetPath = [],
    context = {},
    namespace = null,
    pageId = null
}) => {
    // Use configRef for stable reference (prevents callback recreation issues)
    const configRef = useRef(config)
    const [, forceRerender] = useState({})
    const setConfig = (newConfig) => {
        configRef.current = newConfig
    }

    // State for optimized image URL (1x and 2x for retina)
    const [backgroundUrl, setBackgroundUrl] = useState('')
    const [backgroundUrl2x, setBackgroundUrl2x] = useState('')
    const [imageLoading, setImageLoading] = useState(false)

    // State for image edit modal
    const [showImageModal, setShowImageModal] = useState(false)
    const [editingField, setEditingField] = useState(null)

    // UDC Integration
    const { getState, useExternalChanges } = useUnifiedData()
    const contextType = useEditorContext()
    const componentId = useMemo(() => `herowidget-${widgetId || 'preview'}`, [widgetId])

    // Extract configuration with defaults from configRef
    const {
        header = '',
        beforeText = '',
        afterText = '',
        image = null,
        backgroundColor = '#000000',
        textColor = '#ffffff',
        decorColor = '#cccccc',
        componentStyle = 'default'
    } = configRef.current

    // Refs for editor renderers
    const headerEditorRef = useRef(null)
    const beforeTextEditorRef = useRef(null)
    const afterTextEditorRef = useRef(null)
    const headerContainerRef = useRef(null)
    const beforeTextContainerRef = useRef(null)
    const afterTextContainerRef = useRef(null)

    // Initialize from UDC state on mount
    useEffect(() => {
        if (!widgetId || !slotName) {
            return
        }
        const currentState = getState()
        const widget = lookupWidget(currentState, widgetId, slotName, contextType, widgetPath)
        const udcConfig = widget?.config
        if (udcConfig && hasWidgetContentChanged(configRef.current, udcConfig)) {
            setConfig(udcConfig)
            forceRerender({})
        }
    }, [])

    // Subscribe to external changes via UDC
    useExternalChanges(componentId, () => {
        if (!widgetId || !slotName) return
        // Notifications are queued: use current state so an older snapshot cannot undo typing.
        const widget = lookupWidget(getState(), widgetId, slotName, contextType, widgetPath)
        const newConfig = widget?.config
        if (newConfig && hasWidgetContentChanged(configRef.current, newConfig)) {
            setConfig(newConfig)
            forceRerender({})
        }
    })

    // Load optimized background image URL from backend API
    useEffect(() => {
        const loadImage = async () => {
            if (!image) {
                setBackgroundUrl('')
                setBackgroundUrl2x('')
                return
            }

            setImageLoading(true)

            try {
                // Large hero size (1920x1080 @ 1x, 3840x2160 @ 2x)
                const url1x = await getImgproxyUrlFromImage(image, {
                    width: 1920,
                    height: 1080,
                    resizeType: 'fill'
                })
                const url2x = await getImgproxyUrlFromImage(image, {
                    width: 3840,
                    height: 2160,
                    resizeType: 'fill'
                })
                setBackgroundUrl(url1x)
                setBackgroundUrl2x(url2x)
            } catch (error) {
                console.error('Failed to load optimized hero image:', error)
            } finally {
                setImageLoading(false)
            }
        }

        loadImage()
    }, [image])

    // Build inline styles with CSS variables
    const heroStyle = {
        '--hero-text-color': themeColorValue(textColor),
        '--hero-decor-color': themeColorValue(decorColor),
        '--hero-bg-color': themeColorValue(backgroundColor),
        minHeight: '310px',
        maxHeight: '310px',
        flexShrink: 0,
        ...(image && backgroundUrl && backgroundUrl2x ? {
            backgroundImage: `image-set(url('${backgroundUrl}') 1x, url('${backgroundUrl2x}') 2x)`
        } : image && backgroundUrl ? {
            backgroundImage: `url('${backgroundUrl}')`
        } : {})
    }

    // Content change handlers - use configRef for stable references
    const handleHeaderChange = useCallback((newContent) => {
        if (widgetId && slotName) {
            const updatedConfig = { ...configRef.current, header: newContent }
            setConfig(updatedConfig)
            if (onConfigChange) {
                onConfigChange(updatedConfig)
            }
        }
    }, [widgetId, slotName, onConfigChange])

    const handleBeforeTextChange = useCallback((newContent) => {
        if (widgetId && slotName) {
            const updatedConfig = { ...configRef.current, beforeText: newContent }
            setConfig(updatedConfig)
            if (onConfigChange) {
                onConfigChange(updatedConfig)
            }
        }
    }, [widgetId, slotName, onConfigChange])

    const handleAfterTextChange = useCallback((newContent) => {
        if (widgetId && slotName) {
            const updatedConfig = { ...configRef.current, afterText: newContent }
            setConfig(updatedConfig)
            if (onConfigChange) {
                onConfigChange(updatedConfig)
            }
        }
    }, [widgetId, slotName, onConfigChange])

    // Image change handler for quick edit
    const handleImageChange = useCallback((fieldName, newImage) => {
        const updatedConfig = { ...configRef.current, [fieldName]: newImage }
        setConfig(updatedConfig)
        forceRerender({})
        if (onConfigChange) {
            onConfigChange(updatedConfig)
        }
    }, [onConfigChange])

    // Initialize editors in editor mode (only once)
    useEffect(() => {
        if (mode === 'editor') {
            // Initialize header editor
            if (headerContainerRef.current && !headerEditorRef.current) {
                headerEditorRef.current = new SimpleTextEditorRenderer(headerContainerRef.current, {
                    content: configRef.current.header,
                    mode: 'text-only',
                    onChange: handleHeaderChange,
                    placeholder: 'Enter hero header...',
                    element: 'h1',
                    className: 'hero-header',
                    pageId: context?.pageId,
                    siteRootId: context?.siteRootId,
                    namespace: context?.namespace
                })
                headerEditorRef.current.render()
            }

            // Initialize beforeText editor if needed
            if (beforeTextContainerRef.current && !beforeTextEditorRef.current) {
                beforeTextEditorRef.current = new SimpleTextEditorRenderer(beforeTextContainerRef.current, {
                    content: configRef.current.beforeText,
                    mode: 'text-only',
                    onChange: handleBeforeTextChange,
                    placeholder: 'Enter text before header...',
                    element: 'p',
                    className: 'hero-before-text before-text',
                    pageId: context?.pageId,
                    siteRootId: context?.siteRootId,
                    namespace: context?.namespace
                })
                beforeTextEditorRef.current.render()
            }

            // Initialize afterText editor if needed
            if (afterTextContainerRef.current && !afterTextEditorRef.current) {
                afterTextEditorRef.current = new SimpleTextEditorRenderer(afterTextContainerRef.current, {
                    content: configRef.current.afterText,
                    mode: 'text-only',
                    onChange: handleAfterTextChange,
                    placeholder: 'Enter text after header...',
                    element: 'p',
                    className: 'hero-after-text after-text',
                    pageId: context?.pageId,
                    siteRootId: context?.siteRootId,
                    namespace: context?.namespace
                })
                afterTextEditorRef.current.render()
            }
        }

        return () => {
            if (headerEditorRef.current) {
                headerEditorRef.current.destroy()
                headerEditorRef.current = null
            }
            if (beforeTextEditorRef.current) {
                beforeTextEditorRef.current.destroy()
                beforeTextEditorRef.current = null
            }
            if (afterTextEditorRef.current) {
                afterTextEditorRef.current.destroy()
                afterTextEditorRef.current = null
            }
        }
    }, [mode])

    // Update onChange callbacks and context when handlers change
    useEffect(() => {
        if (mode === 'editor') {
            if (headerEditorRef.current) {
                headerEditorRef.current.updateConfig({
                    onChange: handleHeaderChange,
                    pageId: context?.pageId,
                    siteRootId: context?.siteRootId,
                    namespace: context?.namespace
                })
            }
            if (beforeTextEditorRef.current) {
                beforeTextEditorRef.current.updateConfig({
                    onChange: handleBeforeTextChange,
                    pageId: context?.pageId,
                    siteRootId: context?.siteRootId,
                    namespace: context?.namespace
                })
            }
            if (afterTextEditorRef.current) {
                afterTextEditorRef.current.updateConfig({
                    onChange: handleAfterTextChange,
                    pageId: context?.pageId,
                    siteRootId: context?.siteRootId,
                    namespace: context?.namespace
                })
            }
        }
    }, [handleHeaderChange, handleBeforeTextChange, handleAfterTextChange, context?.pageId, context?.siteRootId, mode])

    // Update editor content when config changes externally (from UDC/widget form)
    useEffect(() => {
        if (mode === 'editor') {
            // Input may have advanced since this render, before its passive effect runs.
            const latestConfig = configRef.current
            if (headerEditorRef.current) {
                headerEditorRef.current.updateConfig({ content: latestConfig.header ?? '', onChange: handleHeaderChange })
            }
            if (beforeTextEditorRef.current) {
                beforeTextEditorRef.current.updateConfig({ content: latestConfig.beforeText ?? '', onChange: handleBeforeTextChange })
            }
            if (afterTextEditorRef.current) {
                afterTextEditorRef.current.updateConfig({ content: latestConfig.afterText ?? '', onChange: handleAfterTextChange })
            }
        }
    }, [header, beforeText, afterText, mode, handleHeaderChange, handleBeforeTextChange, handleAfterTextChange])

    // Editor mode: show content
    if (mode === 'editor') {
        return (
            <div className={`hero-widget relative group${(config.plainHeader ?? config.plain_header) ? ' hero-plain-header' : ''}`} style={heroStyle}>
                {imageLoading && (
                    <div className="absolute top-2 right-2 bg-blue-500 text-white text-xs px-2 py-1 rounded shadow-lg z-10">
                        Optimizing image...
                    </div>
                )}
                {/* Background image edit icon */}
                <div className="eceee-editor-ui absolute top-2 right-2 opacity-0 group-hover:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100 z-10">
                <WidgetEditorButton
                    onClick={() => {
                        setEditingField('image')
                        setShowImageModal(true)
                    }}
                    title="Edit background image"
                >
                    <Layers className="w-4 h-4" />
                </WidgetEditorButton>
                </div>
                <div className="hero-content">
                    <div ref={beforeTextContainerRef} style={{ display: 'contents' }} />
                    <div ref={headerContainerRef} style={{ display: 'contents' }} />
                    <div ref={afterTextContainerRef} style={{ display: 'contents' }} />
                </div>
                {/* Media Insert Modal */}
                {showImageModal && (
                    <MediaSelectModal
                        isOpen={showImageModal}
                        onClose={() => {
                            setShowImageModal(false)
                            setEditingField(null)
                        }}
                        onSelect={(selectedItems) => {
                            if (selectedItems === null) {
                                // Handle remove - set to null
                                handleImageChange(editingField, null)
                            } else if (selectedItems && selectedItems.length > 0) {
                                handleImageChange(editingField, selectedItems[0])
                            }
                            setShowImageModal(false)
                            setEditingField(null)
                        }}
                        mediaTypes={['image']}
                        allowCollections={false}
                        currentSelection={image}
                        namespace={namespace || context?.namespace}
                        pageId={pageId || context?.pageId}
                        customTitle="Edit Hero Background Image"
                    />
                )}
            </div>
        )
    }

    // Preview mode
    return (
        <div className={`hero-widget${(config.plainHeader ?? config.plain_header) ? ' hero-plain-header' : ''}`} style={heroStyle}>
            <div className="hero-content">
                {beforeText && (
                    <p className="hero-before-text before-text">
                        {beforeText}
                    </p>
                )}
                {header && <h1 className="hero-header">{header}</h1>}
                {afterText && (
                    <p className="hero-after-text after-text">
                        {afterText}
                    </p>
                )}
            </div>
        </div>
    )
}

// === COLOCATED METADATA ===
HeroWidget.displayName = 'HeroWidget'
HeroWidget.widgetType = 'easy_widgets.HeroWidget'

// Default configuration
HeroWidget.defaultConfig = {
    header: '',
    beforeText: '',
    afterText: '',
    image: null,
    backgroundColor: '#000000',
    textColor: '#ffffff',
    decorColor: '#cccccc',
    componentStyle: 'default'
}

// Display metadata
HeroWidget.metadata = {
    name: 'Hero',
    description: 'Hero section with header text, optional before/after text, image, and customizable colors',
    category: 'content',
    icon: Sparkles,
    tags: ['eceee', 'hero', 'header', 'banner', 'layout']
}

export default HeroWidget
