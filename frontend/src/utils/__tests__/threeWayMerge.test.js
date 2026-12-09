import { describe, expect, it } from 'vitest'

import { mergeValue } from '../threeWayMerge'
import { applyConflictResolutions, detectPageConflicts } from '../conflictResolution'

const widget = (id, config = {}) => ({ id, type: 'Content', config })

describe('threeWayMerge', () => {
    const savedLink = {
        type: 'external', label: 'https://www.eceee.org/', isActive: true,
        targetBlank: false, url: 'https://www.eceee.org/',
    }
    const returnedLink = {
        url: 'https://www.eceee.org/', type: 'external', label: 'https://www.eceee.org/',
        isActive: true, targetBlank: false,
    }

    it.each([null, undefined])('merges link removal (%s) when the server only reorders object keys', removal => {
        const result = mergeValue(savedLink, removal, returnedLink, ['config', 'link'])

        expect(result.value).toBe(removal)
        expect(result.diffs).toEqual([
            expect.objectContaining({ localChanged: true, serverChanged: false, hasConflict: false }),
        ])
        expect(savedLink.url).toBe('https://www.eceee.org/')
    })

    it('merges server link removal when the local copy only reorders object keys', () => {
        const result = mergeValue(savedLink, returnedLink, null, ['config', 'link'])

        expect(result.value).toBeNull()
        expect(result.diffs[0]).toMatchObject({ localChanged: false, serverChanged: true, hasConflict: false })
    })

    it('preserves independent server edits while removing a published banner link', () => {
        const original = { widgets: { main: [widget('banner', { link: savedLink, color: 'red' })] } }
        const local = { widgets: { main: [widget('banner', { link: null, color: 'red' })] } }
        const server = { widgets: { main: [widget('banner', { color: 'blue', link: returnedLink })] } }
        const result = detectPageConflicts({}, {}, {}, original, local, server)

        expect(result.hasConflicts).toBe(false)
        expect(result.canAutoMerge).toBe(true)
        expect(result.mergedVersion.widgets.main[0].config).toEqual({ color: 'blue', link: null })
        expect(original.widgets.main[0].config).toEqual({ link: savedLink, color: 'red' })
        expect(server.widgets.main[0].config).toEqual({ color: 'blue', link: returnedLink })
    })

    it('allows widget deletion when the retained server widget only has reordered keys', () => {
        const result = mergeValue([widget('banner', { link: savedLink })], [], [widget('banner', { link: returnedLink })])

        expect(result.value).toEqual([])
        expect(result.diffs.some(diff => diff.hasConflict)).toBe(false)
    })

    it('still conflicts when link removal races with a different server target', () => {
        const result = mergeValue(savedLink, null, { ...returnedLink, url: 'https://www.eceee.org/about/' })

        expect(result.diffs).toEqual([expect.objectContaining({ hasConflict: true, serverChanged: true })])
    })

    it('keeps array order and missing, null, and false values significant', () => {
        for (const [original, local, server] of [
            [['a', 'b'], null, ['b', 'a']],
            [{ targetBlank: false }, null, {}],
            [{ link: null }, null, {}],
        ]) {
            expect(mergeValue(original, local, server).diffs.some(diff => diff.hasConflict)).toBe(true)
        }
    })

    it('merges independent object leaves', () => {
        const result = mergeValue(
            { title: 'Before', settings: { color: 'red', size: 'm' } },
            { title: 'Local', settings: { color: 'red', size: 'm' } },
            { title: 'Before', settings: { color: 'blue', size: 'm' } },
        )

        expect(result.value).toEqual({ title: 'Local', settings: { color: 'blue', size: 'm' } })
        expect(result.diffs.some(diff => diff.hasConflict)).toBe(false)
    })

    it('merges edits to different widgets and nested slots by identity', () => {
        const original = [
            widget('a', { text: 'A' }),
            widget('container', { slots: { body: [widget('nested', { text: 'N' })] } }),
        ]
        const local = structuredClone(original)
        local[0].config.text = 'Local A'
        const server = structuredClone(original)
        server[1].config.slots.body[0].config.text = 'Server N'

        const result = mergeValue(original, local, server, ['widgets'])

        expect(result.value[0].config.text).toBe('Local A')
        expect(result.value[1].config.slots.body[0].config.text).toBe('Server N')
        expect(result.diffs.some(diff => diff.hasConflict)).toBe(false)
    })

    it('combines simultaneous additions at the same anchor deterministically by id', () => {
        const original = [widget('anchor')]
        const local = [widget('anchor'), widget('z-local')]
        const server = [widget('anchor'), widget('a-server')]

        const result = mergeValue(original, local, server, ['widgets'])

        expect(result.value.map(item => item.id)).toEqual(['anchor', 'a-server', 'z-local'])
        expect(result.diffs.some(diff => diff.hasConflict)).toBe(false)
    })

    it('preserves each editor relative order for multiple simultaneous additions', () => {
        const original = [widget('anchor')]
        const local = [widget('anchor'), widget('z-local'), widget('a-local')]
        const server = [widget('anchor'), widget('m-server'), widget('b-server')]

        const result = mergeValue(original, local, server, ['widgets'])
        const order = result.value.map(item => item.id)

        expect(order.indexOf('z-local')).toBeLessThan(order.indexOf('a-local'))
        expect(order.indexOf('m-server')).toBeLessThan(order.indexOf('b-server'))
        expect(result.diffs.some(diff => diff.hasConflict)).toBe(false)
    })

    it('flags incompatible concurrent moves', () => {
        const original = [widget('a'), widget('b'), widget('c')]
        const local = [widget('b'), widget('a'), widget('c')]
        const server = [widget('a'), widget('c'), widget('b')]

        const result = mergeValue(original, local, server, ['widgets'])

        expect(result.diffs.some(diff => diff.hasConflict)).toBe(true)
    })

    it('combines concurrent moves that affect different widgets', () => {
        const original = [widget('a'), widget('b'), widget('c'), widget('d')]
        const local = [widget('b'), widget('a'), widget('c'), widget('d')]
        const server = [widget('a'), widget('b'), widget('d'), widget('c')]

        const result = mergeValue(original, local, server, ['widgets'])

        expect(result.value.map(item => item.id)).toEqual(['b', 'a', 'd', 'c'])
        expect(result.diffs.some(diff => diff.hasConflict)).toBe(false)
    })

    it('flags delete versus edit', () => {
        const original = [widget('a', { text: 'Before' })]
        const local = []
        const server = [widget('a', { text: 'Server edit' })]

        const result = mergeValue(original, local, server, ['widgets'])

        expect(result.diffs.some(diff => diff.hasConflict)).toBe(true)
    })

    it('treats nested object deletion versus edit as one atomic conflict', () => {
        const original = { config: { style: { color: 'red', size: 'm' } } }
        const local = { config: {} }
        const server = { config: { style: { color: 'blue', size: 'm' } } }

        const result = mergeValue(original, local, server)

        expect(result.value).toEqual(server)
        expect(result.diffs).toEqual([
            expect.objectContaining({ pathString: 'config.style', hasConflict: true }),
        ])
    })

    it('flags delete versus move', () => {
        const original = [widget('a'), widget('b'), widget('c')]
        const local = [widget('a'), widget('c')]
        const server = [widget('b'), widget('a'), widget('c')]

        const result = mergeValue(original, local, server, ['widgets'])

        expect(result.diffs.some(diff => diff.hasConflict)).toBe(true)
    })

    it('treats the same rich-text leaf and unkeyed arrays atomically', () => {
        const richText = mergeValue('<p>Before</p>', '<p>Local</p>', '<p>Server</p>', ['body'])
        const unkeyed = mergeValue(['a'], ['a', 'local'], ['a', 'server'], ['classes'])

        expect(richText.diffs[0].hasConflict).toBe(true)
        expect(unkeyed.diffs[0].hasConflict).toBe(true)
    })

    it('flags different edits to the same leaf', () => {
        const result = mergeValue(
            { config: { label: 'Before' } },
            { config: { label: 'Local' } },
            { config: { label: 'Server' } },
        )

        expect(result.diffs).toEqual(expect.arrayContaining([
            expect.objectContaining({ pathString: 'config.label', hasConflict: true }),
        ]))
    })

    it('treats incompatible value types as an atomic conflict', () => {
        const arrayResult = mergeValue({}, [], { x: 1 }, ['config'])
        const scalarResult = mergeValue({}, 'local', { x: 1 }, ['config'])

        expect(arrayResult.value).toEqual({ x: 1 })
        expect(arrayResult.diffs).toEqual([
            expect.objectContaining({ pathString: 'config', hasConflict: true }),
        ])
        expect(scalarResult.value).toEqual({ x: 1 })
        expect(scalarResult.diffs).toEqual([
            expect.objectContaining({ pathString: 'config', hasConflict: true }),
        ])
    })

    it('applies a manual resolution through an identity-keyed widget path', () => {
        const originalVersion = { widgets: { main: [widget('a', { label: 'Before' })] } }
        const localVersion = { widgets: { main: [widget('a', { label: 'Local' })] } }
        const serverVersion = { widgets: { main: [widget('a', { label: 'Server' })] } }
        const analysis = detectPageConflicts({}, {}, {}, originalVersion, localVersion, serverVersion)

        const resolved = applyConflictResolutions(analysis, [
            { field: 'version.widgets.main.a.config.label', useLocal: true },
        ])

        expect(resolved.version.widgets.main[0].config.label).toBe('Local')
    })
})
