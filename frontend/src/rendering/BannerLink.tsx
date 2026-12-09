import React from 'react'
import { linkHref } from './primitives'

export const bannerLinkAttributes = (config: Record<string, any>) => {
    const link = config.link
    if (!link || typeof link !== 'object' || link.isActive === false || link.is_active === false
        || link.isPublished === false || link.is_published === false) return null
    const href = String(linkHref(link)).trim()
    // Keep the existing link contract, but never turn an unsafe scheme into a clickable banner.
    const scheme = href.replace(/[\u0000-\u0020\u007f]/g, '').match(/^([a-z][a-z0-9+.-]*):/i)?.[1]
    if (!href || href === '#' || (scheme && !['http', 'https', 'mailto', 'tel'].includes(scheme.toLowerCase()))) return null
    const content = (config.bannerMode ?? config.banner_mode) === 'header'
        ? config.headerContent ?? config.header_content : config.textContent ?? config.text_content
    return {
        href,
        'aria-label': link.label || String(content || '').replace(/<[^>]*>/g, '').trim() || 'Banner link',
        target: (link.targetBlank ?? link.target_blank) ? '_blank' : undefined,
        rel: (link.targetBlank ?? link.target_blank) ? 'noopener noreferrer' : undefined,
    }
}

export const BannerLink = ({ config }: { config: Record<string, any> }) => {
    const attributes = bannerLinkAttributes(config)
    return attributes ? <a {...attributes} className="banner-link" style={{ position: 'absolute', inset: 0, zIndex: 2 }} /> : null
}

export const LinkedBanner = ({ config, children }: React.PropsWithChildren<{ config: Record<string, any> }>) => (
    bannerLinkAttributes(config)
        ? <div className="banner-link-container" style={{ position: 'relative' }}>{children}<BannerLink config={config} /></div>
        : <>{children}</>
)
