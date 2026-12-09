import { describe, expect, it } from 'vitest'
import { prepareCarouselContext, prepareGalleryContext, renderMustache } from '../mustacheRenderer'

describe.each([prepareGalleryContext, prepareCarouselContext])('image style title (%s)', prepareContext => {
    it.each([
        [{}, 'Style heading'],
        [{ title: null }, 'Style heading'],
        [{ title: 'Our 2027 Partners' }, 'Our 2027 Partners'],
        [{ title: '' }, ''],
    ])('resolves a widget title from %j', (config, expected) => {
        const context = prepareContext([{ title: 'Image title' }], config, { title: 'Style heading' })
        expect(context.title).toBe(expected)
        expect(context.images[0].title).toBe('Image title')
    })

    it('escapes the heading and preserves each image title inside the loop', () => {
        const context = prepareContext([{ title: 'Image title' }], { title: '<script>unsafe</script> & Partners' })
        const html = renderMustache('{{#title}}<h4>{{title}}</h4>{{/title}}{{#images}}<span>{{title}}</span>{{/images}}', context)
        expect(html).toContain('&lt;script&gt;unsafe&lt;&#x2F;script&gt; &amp; Partners')
        expect(html).toContain('<span>Image title</span>')
        expect(html).not.toContain('<script>')
    })

    it('omits a conditional heading when the title is absent', () => {
        expect(renderMustache('{{#title}}<h4>{{title}}</h4>{{/title}}', prepareContext([], {}))).toBe('')
    })

    it('does not use the widget heading as an untitled image title', () => {
        const context = prepareContext([{}], { title: 'Our Partners' })
        expect(renderMustache('{{#images}}<img title="{{title}}">{{/images}}', context)).toBe('<img title="">')
    })

    it('resolves style-variable definitions while retaining literal variables', () => {
        const context = prepareContext([], {}, { title: { type: 'string', default: 'Our Partners' }, columns: { type: 'number', default: 4 }, alignment: 'center' })
        expect(context).toMatchObject({ title: 'Our Partners', columns: 4, alignment: 'center' })
    })
})

it('retains a saved gallery column override over style defaults', () => {
    expect(prepareGalleryContext([], { galleryColumns: 2 }, { columns: { type: 'number', default: 4 } }).columns).toBe(2)
})
