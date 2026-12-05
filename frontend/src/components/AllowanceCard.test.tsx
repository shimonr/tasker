import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { addCoinChange, deleteCoinChange, setAllowanceTarget } from '../api'
import AllowanceCard from './AllowanceCard'
import type { Allowance } from '../types'
import { allowance, coinChange, leo, mia } from '../test/fixtures'

vi.mock('../api', () => ({ setAllowanceTarget: vi.fn(), addCoinChange: vi.fn(), deleteCoinChange: vi.fn() }))

/** Runs the action like the page's refreshAfter(): true on success, false on failure. */
const run = vi.fn(async (action: () => Promise<unknown>) => {
  try {
    await action()
    return true
  } catch {
    return false
  }
})

const zoe = { ...leo, id: 4, username: 'zoe', full_name: 'Zoe', avatar: '🦖', color: '#00ff00' }
const kids = [mia, zoe]
const allowances: Record<number, Allowance> = {
  [mia.id]: allowance({ coins: 12, changes: [coinChange({ id: 5, reason: 'Helped with dinner' })] }),
  [zoe.id]: allowance({ target: null, coins: 0, changes: [] }),
}

const kidBlock = (name: string) => within(screen.getByRole('list', { name: "Kids' allowances" })).getByRole('heading', { name }).closest('li')!

describe('AllowanceCard', () => {
  beforeEach(() => {
    vi.mocked(setAllowanceTarget).mockResolvedValue(allowance())
    vi.mocked(addCoinChange).mockResolvedValue(coinChange())
    vi.mocked(deleteCoinChange).mockResolvedValue({ message: 'gone' })
  })

  it('invites a parent to add a kid when there are none yet', () => {
    render(<AllowanceCard kids={[]} allowances={{}} run={run} />)
    expect(screen.getByRole('button', { name: /🪙 Allowance/ })).toBeInTheDocument()
    expect(screen.getByText(/Add a kid and their gold coin allowance/)).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: "Kids' allowances" })).not.toBeInTheDocument()
  })

  it('shows every kid with their avatar, progress, coin changes and both buttons', () => {
    render(<AllowanceCard kids={kids} allowances={allowances} run={run} />)
    const miaBlock = kidBlock('Mia')
    expect(within(miaBlock).getByText('🪙 12')).toBeInTheDocument()
    expect(within(miaBlock).getByText('of 20')).toBeInTheDocument()
    expect(within(miaBlock).getByText('Helped with dinner')).toBeInTheDocument()
    expect(within(miaBlock).getByRole('button', { name: '🎯 Set target' })).toBeInTheDocument()
    expect(within(miaBlock).getByRole('button', { name: '➕ Coin change' })).toBeInTheDocument()

    const zoeBlock = kidBlock('Zoe')
    expect(zoeBlock.querySelector('span[aria-hidden]')).toHaveTextContent('🦖')
    expect(zoeBlock.querySelector('span[aria-hidden]')).toHaveStyle({ backgroundColor: 'rgb(0, 255, 0)' })
    expect(within(zoeBlock).getByText('No allowance target yet')).toBeInTheDocument()
    expect(within(zoeBlock).getByText('No coin changes yet')).toBeInTheDocument()
  })

  it('sets a target and period, then closes the form', async () => {
    render(<AllowanceCard kids={kids} allowances={allowances} run={run} />)
    await userEvent.click(within(kidBlock('Mia')).getByRole('button', { name: '🎯 Set target' }))
    const dialog = screen.getByRole('dialog', { name: 'Allowance for Mia' })
    const form = within(dialog).getByRole('form', { name: 'Allowance target' })
    await userEvent.clear(within(form).getByLabelText('Gold coins to reach'))
    await userEvent.type(within(form).getByLabelText('Gold coins to reach'), '15')
    await userEvent.click(within(form).getByLabelText('🗓️ Month'))
    await userEvent.click(within(form).getByRole('button', { name: '💾 Save target' }))
    expect(setAllowanceTarget).toHaveBeenCalledWith(mia.id, { target: 15, period: 'month', amount: null, currency: 'HUF' })
    expect(run).toHaveBeenCalledWith(expect.any(Function), 'Allowance saved! 🎯')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('shows each kid’s money and sends a new amount and currency with the target', async () => {
    const paid = { ...allowances, [mia.id]: allowance({ coins: 12, target: 20, amount: 5000, currency: 'HUF' }) }
    render(<AllowanceCard kids={kids} allowances={paid} run={run} />)
    expect(within(kidBlock('Mia')).getByText(/Earn .*Ft when you reach 20 coins/)).toBeInTheDocument()
    await userEvent.click(within(kidBlock('Mia')).getByRole('button', { name: '🎯 Set target' }))
    const form = within(screen.getByRole('dialog', { name: 'Allowance for Mia' })).getByRole('form', { name: 'Allowance target' })
    expect(within(form).getByLabelText('💵 Allowance amount')).toHaveValue(5000)
    await userEvent.selectOptions(within(form).getByLabelText('Currency'), 'ILS')
    await userEvent.click(within(form).getByRole('button', { name: '💾 Save target' }))
    expect(setAllowanceTarget).toHaveBeenCalledWith(mia.id, { target: 20, period: 'week', amount: 5000, currency: 'ILS' })
  })

  it('clears a kid’s target when the target is left blank', async () => {
    render(<AllowanceCard kids={kids} allowances={allowances} run={run} />)
    await userEvent.click(within(kidBlock('Mia')).getByRole('button', { name: '🎯 Set target' }))
    await userEvent.clear(screen.getByLabelText('Gold coins to reach'))
    await userEvent.click(screen.getByRole('button', { name: '💾 Save target' }))
    expect(setAllowanceTarget).toHaveBeenCalledWith(mia.id, { target: null, period: 'week', amount: null, currency: 'HUF' })
  })

  it('keeps the target form open when saving fails, and can be closed', async () => {
    vi.mocked(setAllowanceTarget).mockRejectedValueOnce(new Error('Target must be 1000 or less'))
    render(<AllowanceCard kids={kids} allowances={allowances} run={run} />)
    await userEvent.click(within(kidBlock('Mia')).getByRole('button', { name: '🎯 Set target' }))
    await userEvent.click(screen.getByRole('button', { name: '💾 Save target' }))
    expect(run).toHaveBeenCalledWith(expect.any(Function), 'Allowance saved! 🎯')
    expect(screen.getByRole('dialog', { name: 'Allowance for Mia' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('adds a good or bad coin change for a kid with a reason, then closes the form', async () => {
    render(<AllowanceCard kids={kids} allowances={allowances} run={run} />)
    await userEvent.click(within(kidBlock('Zoe')).getByRole('button', { name: '➕ Coin change' }))
    const dialog = screen.getByRole('dialog', { name: 'Coin change for Zoe' })
    await userEvent.click(within(dialog).getByLabelText('⚠️ Bad'))
    await userEvent.clear(within(dialog).getByLabelText('Coins'))
    await userEvent.type(within(dialog).getByLabelText('Coins'), '4')
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'Left toys on the stairs')
    await userEvent.click(within(dialog).getByRole('button', { name: '🪙 Save coins' }))
    expect(addCoinChange).toHaveBeenCalledWith(zoe.id, { kind: 'bad', amount: 4, reason: 'Left toys on the stairs' })
    expect(run).toHaveBeenCalledWith(expect.any(Function), 'Coins updated 🪙')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('keeps the coin change form open when it cannot be saved, and can be closed', async () => {
    vi.mocked(addCoinChange).mockRejectedValueOnce(new Error('Reason is required'))
    render(<AllowanceCard kids={kids} allowances={allowances} run={run} />)
    await userEvent.click(within(kidBlock('Mia')).getByRole('button', { name: '➕ Coin change' }))
    await userEvent.type(screen.getByLabelText('Reason'), 'Tidied the garage')
    await userEvent.click(screen.getByRole('button', { name: '🪙 Save coins' }))
    expect(run).toHaveBeenCalledWith(expect.any(Function), 'Coins updated 🪙')
    expect(screen.getByRole('dialog', { name: 'Coin change for Mia' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('closes either form with its close button and saves nothing', async () => {
    render(<AllowanceCard kids={kids} allowances={allowances} run={run} />)
    await userEvent.click(within(kidBlock('Mia')).getByRole('button', { name: '🎯 Set target' }))
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Allowance for Mia' })).getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await userEvent.click(within(kidBlock('Zoe')).getByRole('button', { name: '➕ Coin change' }))
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Coin change for Zoe' })).getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(setAllowanceTarget).not.toHaveBeenCalled()
    expect(addCoinChange).not.toHaveBeenCalled()
  })

  it('undoes a coin change after a second tap', async () => {
    render(<AllowanceCard kids={kids} allowances={allowances} run={run} />)
    const undo = within(kidBlock('Mia')).getByRole('button', { name: 'Undo Helped with dinner' })
    await userEvent.click(undo)
    expect(deleteCoinChange).not.toHaveBeenCalled()
    await userEvent.click(undo)
    expect(deleteCoinChange).toHaveBeenCalledWith(5)
    expect(run).toHaveBeenCalledWith(expect.any(Function), 'Coin change removed')
  })
})
