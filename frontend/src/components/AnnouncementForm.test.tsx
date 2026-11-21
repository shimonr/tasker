import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AnnouncementInput, User } from '../types'
import { leo, mia } from '../test/fixtures'
import AnnouncementForm from './AnnouncementForm'

const people: User[] = [mia, leo]

const renderForm = (onSubmit = vi.fn().mockResolvedValue(true), onClose = vi.fn()) => {
  render(<AnnouncementForm people={people} onSubmit={onSubmit} onClose={onClose} />)
  return { onSubmit, onClose, form: screen.getByRole('form', { name: 'Announcement' }) }
}

const send = (form: HTMLElement) => within(form).getByRole('button', { name: /Send announcement|Sending/ })

const fill = async (form: HTMLElement, title = 'Pizza night', message = 'Friday at 6') => {
  await userEvent.type(within(form).getByLabelText('Title'), title)
  await userEvent.type(within(form).getByLabelText('Message'), message)
}

describe('AnnouncementForm', () => {
  it('opens as a dialog that starts with everyone who is a kid', () => {
    const { form } = renderForm()
    expect(screen.getByRole('dialog', { name: 'Send an announcement' })).toBeInTheDocument()
    expect(within(form).getByRole('radio', { name: '👧🧒 All kids' })).toBeChecked()
    expect(within(form).getByRole('radio', { name: '🧑 All parents' })).not.toBeChecked()
    expect(within(form).getByRole('radio', { name: '🎯 Specific people' })).not.toBeChecked()
    expect(within(form).queryByRole('checkbox')).not.toBeInTheDocument()
  })

  it('limits the title to 80 characters and the message to 1000, and counts them', async () => {
    const { form } = renderForm()
    const title = within(form).getByLabelText('Title')
    const message = within(form).getByLabelText('Message')
    expect(title).toHaveAttribute('maxLength', '80')
    expect(message).toHaveAttribute('maxLength', '1000')
    await userEvent.type(title, 'Hi')
    await userEvent.type(message, 'Yo!')
    expect(within(form).getByText('2/80')).toBeInTheDocument()
    expect(within(form).getByText('3/1000')).toBeInTheDocument()
  })

  it('keeps Send off until there is a title and a message', async () => {
    const { form } = renderForm()
    expect(send(form)).toBeDisabled()
    await userEvent.type(within(form).getByLabelText('Title'), '   ')
    await userEvent.type(within(form).getByLabelText('Message'), 'Hey')
    expect(send(form)).toBeDisabled()
    await userEvent.type(within(form).getByLabelText('Title'), 'Hello')
    expect(send(form)).toBeEnabled()
  })

  it('sends to all kids with trimmed words, then closes', async () => {
    const { form, onSubmit, onClose } = renderForm()
    await userEvent.type(within(form).getByLabelText('Title'), '  Pizza night  ')
    await userEvent.type(within(form).getByLabelText('Message'), 'Friday at 6 ')
    await userEvent.click(send(form))
    const input: AnnouncementInput = { title: 'Pizza night', message: 'Friday at 6', audience: 'all_kids', recipient_ids: [] }
    expect(onSubmit).toHaveBeenCalledWith(input)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('sends to all parents', async () => {
    const { form, onSubmit } = renderForm()
    await userEvent.click(within(form).getByRole('radio', { name: '🧑 All parents' }))
    await fill(form)
    await userEvent.click(send(form))
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ audience: 'all_parents', recipient_ids: [] }))
  })

  it('lists the people for "Specific people", and needs one of them chosen', async () => {
    const { form, onSubmit } = renderForm()
    await userEvent.click(within(form).getByRole('radio', { name: '🎯 Specific people' }))
    expect(within(form).getByRole('checkbox', { name: 'Mia' })).not.toBeChecked()
    expect(within(form).getByRole('checkbox', { name: 'leo' })).not.toBeChecked()
    expect(within(form).getByText('Pick at least one person to send it to.')).toBeInTheDocument()

    await fill(form)
    expect(send(form)).toBeDisabled()

    await userEvent.click(within(form).getByRole('checkbox', { name: 'leo' }))
    expect(within(form).getByRole('checkbox', { name: 'leo' })).toBeChecked()
    expect(within(form).queryByText('Pick at least one person to send it to.')).not.toBeInTheDocument()
    expect(send(form)).toBeEnabled()
    await userEvent.click(within(form).getByRole('checkbox', { name: 'Mia' }))
    await userEvent.click(within(form).getByRole('checkbox', { name: 'leo' }))
    expect(within(form).getByRole('checkbox', { name: 'leo' })).not.toBeChecked()
    await userEvent.click(within(form).getByRole('checkbox', { name: 'leo' }))

    await userEvent.click(send(form))
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ audience: 'specific', recipient_ids: [mia.id, leo.id] }))
  })

  it('says so when there is no one else to pick', async () => {
    render(<AnnouncementForm people={[]} onSubmit={vi.fn()} onClose={vi.fn()} />)
    await userEvent.click(screen.getByRole('radio', { name: '🎯 Specific people' }))
    expect(screen.getByText('No one else is in the family yet.')).toBeInTheDocument()
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
  })

  it('stays open and says it is sending while the announcement goes out', async () => {
    let finish!: (sent: boolean) => void
    const onSubmit = vi.fn(() => new Promise<boolean>((resolve) => (finish = resolve)))
    const { form, onClose } = renderForm(onSubmit)
    await fill(form)
    await userEvent.click(send(form))
    expect(within(form).getByRole('button', { name: '📣 Sending…' })).toBeDisabled()
    finish(false)
    expect(await within(form).findByRole('button', { name: '📣 Send announcement' })).toBeEnabled()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('closes with Cancel, without sending', async () => {
    const { form, onSubmit, onClose } = renderForm()
    await fill(form)
    await userEvent.click(within(form).getByRole('button', { name: 'Cancel' }))
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(onSubmit).not.toHaveBeenCalled()
  })
})
