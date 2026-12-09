import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import PasswordRecoveryForm from '../PasswordRecoveryForm'
import { setCmsCopyLanguage } from '../../../utils/cmsCopy'

const supportMessage = 'Could not send the password reset email. Please contact support or an administrator.'

function respondWith(status, body = {}, html = false) {
    fetch.mockImplementation(async url => {
        if (url === '/csrf-token/') {
            return { ok: true, json: async () => ({ csrfToken: 'synthetic-test-csrf' }) }
        }
        return {
            status,
            json: async () => {
                if (html) throw new SyntaxError('HTML error response')
                return body
            },
        }
    })
}

function showForm(query = 'resetPassword=1') {
    render(<MemoryRouter><PasswordRecoveryForm query={new URLSearchParams(query)} /></MemoryRouter>)
}

function requestReset() {
    fireEvent.change(screen.getByLabelText('Account email'), { target: { value: 'editor@example.invalid' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send reset instructions' }))
}

beforeEach(() => {
    setCmsCopyLanguage('en-us')
    vi.spyOn(globalThis, 'fetch')
})

afterEach(() => {
    setCmsCopyLanguage('en-us')
    vi.restoreAllMocks()
})

describe('password reset email failures', () => {
    it('shows support guidance for an HTML 500 response and leaves the form available', async () => {
        respondWith(500, {}, true)
        showForm()
        requestReset()

        expect(await screen.findByRole('alert')).toHaveTextContent(supportMessage)
        expect(screen.getByLabelText('Account email')).toHaveValue('editor@example.invalid')
        await waitFor(() => expect(screen.getByRole('button', { name: 'Send reset instructions' })).toBeEnabled())
        expect(screen.queryByRole('status')).not.toBeInTheDocument()
    })

    it('replaces provider details in a server-error response with support guidance', async () => {
        respondWith(503, { errors: [{ message: 'Synthetic provider diagnostic details' }] })
        showForm()
        requestReset()

        expect(await screen.findByRole('alert')).toHaveTextContent(supportMessage)
        expect(screen.queryByText('Synthetic provider diagnostic details')).not.toBeInTheDocument()
    })

    it('shows the guidance in Swedish when Swedish is selected', async () => {
        setCmsCopyLanguage('sv-se')
        respondWith(500, {}, true)
        showForm()
        requestReset()

        expect(await screen.findByRole('alert')).toHaveTextContent('Kunde inte skicka återställningsmejlet. Kontakta support eller en administratör.')
    })

    it('retains the specific email-validation error', async () => {
        respondWith(400, { errors: [{ message: 'This email address is not valid.' }] })
        showForm()
        requestReset()

        expect(await screen.findByRole('alert')).toHaveTextContent('This email address is not valid.')
    })

    it('retains the rate-limit guidance', async () => {
        respondWith(429)
        showForm()
        requestReset()

        expect(await screen.findByRole('alert')).toHaveTextContent('Too many attempts. Wait a moment before trying again.')
    })

    it('allows a successful retry and clears the previous failure', async () => {
        respondWith(500, {}, true)
        showForm()
        requestReset()
        expect(await screen.findByRole('alert')).toHaveTextContent(supportMessage)
        await waitFor(() => expect(screen.getByRole('button', { name: 'Send reset instructions' })).toBeEnabled())

        respondWith(200)
        fireEvent.click(screen.getByRole('button', { name: 'Send reset instructions' }))

        expect(await screen.findByRole('status')).toHaveTextContent('If this account exists, password reset instructions have been sent.')
        expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })
})

it.each([
    ['resetKey=synthetic-reset-key', 'New password', 'synthetic-test-password', 'Save password'],
    ['emailKey=synthetic-email-key', null, null, 'Verify email'],
])('does not describe %s failures as an email-send failure', async (query, label, value, button) => {
    respondWith(503, { errors: [{ message: 'Could not complete this verification.' }] })
    showForm(query)
    if (label) fireEvent.change(screen.getByLabelText(label), { target: { value } })
    fireEvent.click(screen.getByRole('button', { name: button }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not complete this verification.')
    expect(screen.queryByText(supportMessage)).not.toBeInTheDocument()
})
