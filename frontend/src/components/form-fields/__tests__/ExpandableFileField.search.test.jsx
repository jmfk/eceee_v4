import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import ExpandableFileField from '../ExpandableFileField'

const mocks = vi.hoisted(() => ({
    list: vi.fn(() => async () => ({ results: [] })),
    search: vi.fn(async () => ({ results: [] })),
    notify: vi.fn(),
}))
const tag = { id: 'a7307ab6-9375-4855-a29f-6d51b9ae1c2a', name: 'hero', path: 'Topics / hero' }
vi.mock('../../../api', () => ({ mediaApi: { files: { list: mocks.list }, search: { search: mocks.search } } }))
vi.mock('../../../api/taxonomy', () => ({
    taxonomyApi: { terms: vi.fn(async ({ search }) => ({ results: search === 'hero' ? [tag] : [] })) },
}))
vi.mock('../../../contexts/GlobalNotificationContext', () => ({
    useGlobalNotifications: () => ({ addNotification: mocks.notify }),
}))
vi.mock('../FileUploadSection', () => ({ default: () => null }))

describe('ExpandableFileField tag search', () => {
    it('sends canonical identities instead of display paths when selecting a tag', async () => {
        const user = userEvent.setup()
        render(<ExpandableFileField value={null} onChange={vi.fn()} namespace="main"
            allowedFileTypes={['image']} allowedMimeTypes={['image/jpeg']} />)
        await user.click(screen.getByRole('button', { name: 'Select File from Media Library' }))
        await waitFor(() => expect(mocks.list).toHaveBeenCalled())
        await user.type(screen.getByRole('combobox'), 'hero')
        await user.click(await screen.findByRole('option', { name: tag.path }))
        await waitFor(() => expect(mocks.search).toHaveBeenLastCalledWith(expect.objectContaining({
            namespace: 'main', classification_ids: [tag.id], classification_match: 'all', include_descendants: false,
        })))
        const params = mocks.search.mock.lastCall[0]
        expect(params).not.toHaveProperty('tag_names')
        expect(params).not.toHaveProperty('text_search')
        expect(screen.getByRole('combobox')).toHaveValue('')
    })
})
