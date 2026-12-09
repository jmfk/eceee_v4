import React, { useState } from 'react'
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi, describe, it, expect, beforeEach } from 'vitest'
import MediaSearchWidget from '../media/MediaSearchWidget'
import { taxonomyApi } from '../../api/taxonomy'

vi.mock('../../api/taxonomy', () => ({ taxonomyApi: { terms: vi.fn() } }))
vi.mock('../../utils/tenant', () => ({ getCurrentTenantId: () => 'test-tenant' }))

describe('MediaSearchWidget', () => {
    const mockOnChange = vi.fn()
    const defaultProps = {
        searchTerms: [],
        onChange: mockOnChange,
        namespace: 'test-namespace',
        placeholder: 'Search media files...',
        autoSearch: false,
    }

    beforeEach(() => {
        vi.clearAllMocks()
        taxonomyApi.terms.mockImplementation(async ({ search = '' }) => ({
            results: [
                { id: 'nature-id', name: 'nature', path: 'General / nature' },
                { id: 'landscape-id', name: 'landscape', path: 'General / landscape' },
            ].filter(tag => tag.name.includes(search.toLowerCase())),
        }))
    })

    it('renders with empty search terms', async () => {
        render(<MediaSearchWidget {...defaultProps} />)

        expect(await screen.findByPlaceholderText('Search media files...')).toBeInTheDocument()
        expect(screen.getByText(/Type to search files by text.*Multiple tags work as AND filters/)).toBeInTheDocument()
    })

    it('loads initial tag suggestions for the namespace', async () => {
        render(<MediaSearchWidget {...defaultProps} />)

        await waitFor(() => {
            expect(taxonomyApi.terms).toHaveBeenCalledWith({
                namespace: 'test-namespace',
                use: 'media_files', status: 'approved', search: '', page_size: 20, ordering: 'name',
            })
        })
    })

    it('displays existing tag terms as pills and existing text terms in the input', async () => {
        render(
            <MediaSearchWidget
                {...defaultProps}
                searchTerms={[
                    { id: 'nature-id', value: 'General / nature', type: 'tag' },
                    { value: 'vacation photos', type: 'text' },
                ]}
            />
        )

        expect(await screen.findByPlaceholderText('Search media files...')).toHaveValue('vacation photos')
        expect(screen.getByText('General / nature')).toBeInTheDocument()
        expect(screen.queryByText('vacation photos')).not.toBeInTheDocument()
    })

    it('uses the tag pill styling for selected tags', async () => {
        render(
            <MediaSearchWidget
                {...defaultProps}
                searchTerms={[{ id: 'nature-id', value: 'General / nature', type: 'tag' }]}
            />
        )

        await screen.findByPlaceholderText('Search media files...')
        expect(screen.getByText('General / nature').closest('span')).toHaveClass('bg-blue-100', 'text-blue-800')
    })

    it('adds a text search when Enter is pressed with free text', async () => {
        render(<MediaSearchWidget {...defaultProps} />)

        const input = await screen.findByPlaceholderText('Search media files...')
        fireEvent.change(input, { target: { value: 'new search term' } })
        fireEvent.keyDown(input, { key: 'Enter' })

        expect(mockOnChange).toHaveBeenCalledWith([
            { value: 'new search term', type: 'text' },
        ])
    })

    it('replaces the existing text term while preserving tags', async () => {
        render(
            <MediaSearchWidget
                {...defaultProps}
                searchTerms={[
                    { value: 'old search', type: 'text' },
                    { id: 'nature-id', value: 'General / nature', type: 'tag' },
                ]}
            />
        )

        const input = await screen.findByPlaceholderText('Search media files...')
        fireEvent.change(input, { target: { value: 'new search' } })
        fireEvent.keyDown(input, { key: 'Enter' })

        expect(mockOnChange).toHaveBeenCalledWith([
            { id: 'nature-id', value: 'General / nature', type: 'tag' },
            { value: 'new search', type: 'text' },
        ])
    })

    it('removes tag pills', async () => {
        render(
            <MediaSearchWidget
                {...defaultProps}
                searchTerms={[{ id: 'nature-id', value: 'General / nature', type: 'tag' }]}
            />
        )

        await userEvent.click(screen.getByRole('button', { name: /remove General \/ nature/i }))

        expect(mockOnChange).toHaveBeenCalledWith([])
    })

    it('shows matching tag suggestions while typing', async () => {
        render(<MediaSearchWidget {...defaultProps} />)

        const input = await screen.findByPlaceholderText('Search media files...')
        fireEvent.change(input, { target: { value: 'nat' } })

        await waitFor(() => {
            expect(screen.getByText('General / nature')).toBeInTheDocument()
        })
    })

    it('replaces the text used to find a clicked tag with a tag filter', async () => {
        render(
            <MediaSearchWidget
                {...defaultProps}
                searchTerms={[{ value: 'beach', type: 'text' }]}
            />
        )

        const input = await screen.findByPlaceholderText('Search media files...')
        fireEvent.change(input, { target: { value: 'nat' } })

        await userEvent.click(await screen.findByRole('option', { name: /nature/i }))

        expect(mockOnChange).toHaveBeenCalledWith([
            { id: 'nature-id', value: 'General / nature', type: 'tag' },
        ])
        expect(screen.getByRole('combobox')).toHaveValue('')
    })

    it('prevents duplicate tag suggestions from being added', async () => {
        render(
            <MediaSearchWidget
                {...defaultProps}
                searchTerms={[{ id: 'nature-id', value: 'General / nature', type: 'tag' }]}
            />
        )

        const input = await screen.findByPlaceholderText('Search media files...')
        fireEvent.change(input, { target: { value: 'nat' } })

        await waitFor(() => {
            expect(screen.queryByRole('option', { name: /nature/i })).not.toBeInTheDocument()
        })
    })

    it('allows multiple tag terms', async () => {
        const handleChange = vi.fn()
        const { rerender } = render(
            <MediaSearchWidget
                {...defaultProps}
                searchTerms={[{ id: 'nature-id', value: 'General / nature', type: 'tag' }]}
                onChange={handleChange}
            />
        )

        const input = await screen.findByPlaceholderText('Search media files...')
        fireEvent.change(input, { target: { value: 'land' } })
        await userEvent.click(await screen.findByRole('option', { name: /landscape/i }))

        expect(handleChange).toHaveBeenCalledWith([
            { id: 'nature-id', value: 'General / nature', type: 'tag' },
            { id: 'landscape-id', value: 'General / landscape', type: 'tag' },
        ])

        rerender(
            <MediaSearchWidget
                {...defaultProps}
                searchTerms={[
                    { id: 'nature-id', value: 'General / nature', type: 'tag' },
                    { id: 'landscape-id', value: 'General / landscape', type: 'tag' },
                ]}
                onChange={handleChange}
            />
        )

        expect(screen.getByText('General / nature')).toBeInTheDocument()
        expect(screen.getByText('General / landscape')).toBeInTheDocument()
    })

    it('handles disabled state', () => {
        render(<MediaSearchWidget {...defaultProps} disabled />)

        expect(screen.queryByPlaceholderText('Search media files...')).not.toBeInTheDocument()
        expect(screen.getByText('Search terms help filter your media files')).toBeInTheDocument()
    })

    it('shows a no-results message for unmatched tag searches', async () => {
        taxonomyApi.terms.mockResolvedValue({ results: [] })

        render(<MediaSearchWidget {...defaultProps} />)

        const input = await screen.findByPlaceholderText('Search media files...')
        fireEvent.change(input, { target: { value: 'missing' } })

        expect(await screen.findByText('No matching tags found. Press Enter to search text.')).toBeInTheDocument()
    })

    it('keeps an exact tag suggestion visible after auto-search and clears the text on selection', async () => {
        function ControlledSearch() {
            const [terms, setTerms] = useState([])
            return <MediaSearchWidget {...defaultProps} autoSearch searchTerms={terms} onChange={next => {
                setTerms(next); mockOnChange(next)
            }} />
        }
        render(<ControlledSearch />)
        const input = screen.getByRole('combobox')
        fireEvent.change(input, { target: { value: 'nature' } })
        await waitFor(() => expect(mockOnChange).toHaveBeenCalledWith([{ value: 'nature', type: 'text' }]))
        await userEvent.click(screen.getByRole('option', { name: 'General / nature' }))
        expect(mockOnChange).toHaveBeenLastCalledWith([{ id: 'nature-id', value: 'General / nature', type: 'tag' }])
        expect(input).toHaveValue('')
        expect(input).toHaveFocus()
    })

    it('cancels the pending text search when choosing a tag', async () => {
        vi.useFakeTimers()
        try {
            render(<MediaSearchWidget {...defaultProps} autoSearch />)
            fireEvent.change(screen.getByRole('combobox'), { target: { value: 'nat' } })
            await act(async () => { await vi.advanceTimersByTimeAsync(300) })
            fireEvent.click(screen.getByRole('option', { name: 'General / nature' }))
            await act(async () => { await vi.advanceTimersByTimeAsync(600) })
            expect(mockOnChange).toHaveBeenCalledTimes(1)
            expect(mockOnChange).toHaveBeenCalledWith([{ id: 'nature-id', value: 'General / nature', type: 'tag' }])
        } finally { vi.useRealTimers() }
    })

    it('selects canonical tag suggestions with the keyboard', async () => {
        render(<MediaSearchWidget {...defaultProps} />)
        const input = screen.getByRole('combobox')
        fireEvent.change(input, { target: { value: 'nat' } })
        await screen.findByRole('option', { name: 'General / nature' })
        fireEvent.keyDown(input, { key: 'ArrowDown' })
        expect(screen.getByRole('option')).toHaveAttribute('aria-selected', 'true')
        fireEvent.keyDown(input, { key: 'Enter' })
        expect(mockOnChange).toHaveBeenCalledWith([{ id: 'nature-id', value: 'General / nature', type: 'tag' }])
    })

    it('distinguishes same-named tags by their canonical IDs and paths', async () => {
        taxonomyApi.terms.mockResolvedValue({ results: [
            { id: 'nature-id', name: 'nature', path: 'General / nature' },
            { id: 'topic-id', name: 'nature', path: 'Topics / nature' },
        ] })
        render(<MediaSearchWidget {...defaultProps} searchTerms={[{ id: 'nature-id', value: 'General / nature', type: 'tag' }]} />)
        fireEvent.change(screen.getByRole('combobox'), { target: { value: 'nature' } })
        await userEvent.click(await screen.findByRole('option', { name: 'Topics / nature' }))
        expect(mockOnChange).toHaveBeenCalledWith([
            { id: 'nature-id', value: 'General / nature', type: 'tag' },
            { id: 'topic-id', value: 'Topics / nature', type: 'tag' },
        ])
    })

    it('ignores a late response from an earlier query', async () => {
        let resolveOld
        taxonomyApi.terms.mockImplementation(({ search }) => search === 'nat'
            ? new Promise(resolve => { resolveOld = resolve })
            : Promise.resolve({ results: [{ id: 'landscape-id', name: 'landscape' }] }))
        render(<MediaSearchWidget {...defaultProps} />)
        fireEvent.change(screen.getByRole('combobox'), { target: { value: 'nat' } })
        await waitFor(() => expect(resolveOld).toBeTypeOf('function'))
        fireEvent.change(screen.getByRole('combobox'), { target: { value: 'land' } })
        await screen.findByRole('option', { name: 'landscape' })
        await act(async () => { resolveOld({ results: [{ id: 'nature-id', name: 'nature' }] }) })
        expect(screen.queryByRole('option', { name: 'nature' })).not.toBeInTheDocument()
        expect(screen.getByRole('option', { name: 'landscape' })).toBeInTheDocument()
    })

    it('shows lookup errors separately from empty results', async () => {
        taxonomyApi.terms.mockRejectedValue(new Error('Unavailable'))
        render(<MediaSearchWidget {...defaultProps} />)
        fireEvent.change(screen.getByRole('combobox'), { target: { value: 'hero' } })
        expect(await screen.findByRole('alert')).toHaveTextContent('Could not load tags')
        expect(screen.queryByText(/No matching tags found/)).not.toBeInTheDocument()
    })

    it('dismisses suggestions with Escape even during lookup', () => {
        render(<MediaSearchWidget {...defaultProps} />)
        fireEvent.change(screen.getByRole('combobox'), { target: { value: 'nature' } })
        fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Escape' })
        expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    })
})
