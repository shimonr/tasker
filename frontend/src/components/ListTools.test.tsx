import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { FilterSelect, Pager, PAGE_SIZE, SortSelect, useFocusFlash, pageItems, type Focus } from './ListTools'

describe('pageItems', () => {
  const items = ['a', 'b', 'c', 'd', 'e', 'f']

  it('gives five rows per page by default, and the last page what is left', () => {
    expect(PAGE_SIZE).toBe(5)
    expect(pageItems(items, 1)).toEqual({ items: ['a', 'b', 'c', 'd', 'e'], page: 1, pageCount: 2 })
    expect(pageItems(items, 2)).toEqual({ items: ['f'], page: 2, pageCount: 2 })
  })

  it('clamps a page that is past the end or before the start, so a shorter list never shows an empty page', () => {
    expect(pageItems(items, 9).page).toBe(2)
    expect(pageItems(items, 0).page).toBe(1)
    expect(pageItems(items.slice(0, 2), 3)).toEqual({ items: ['a', 'b'], page: 1, pageCount: 1 })
  })

  it('has one empty page for an empty list, and takes another page size when asked', () => {
    expect(pageItems([], 1)).toEqual({ items: [], page: 1, pageCount: 1 })
    expect(pageItems(items, 2, 4)).toEqual({ items: ['e', 'f'], page: 2, pageCount: 2 })
  })
})

describe('Pager', () => {
  it('renders nothing when everything fits on one page', () => {
    const { container } = render(<Pager page={1} pageCount={1} onPageChange={vi.fn()} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('shows the page count and moves between pages, and stops at the ends', async () => {
    const onPageChange = vi.fn()
    const { rerender } = render(<Pager page={1} pageCount={3} onPageChange={onPageChange} />)
    expect(screen.getByRole('navigation', { name: 'Pages' })).toHaveTextContent('Page 1 of 3')
    expect(screen.getByRole('button', { name: /Previous/ })).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: /Next/ }))
    expect(onPageChange).toHaveBeenCalledWith(2)

    rerender(<Pager page={3} pageCount={3} onPageChange={onPageChange} />)
    expect(screen.getByRole('button', { name: /Next/ })).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: /Previous/ }))
    expect(onPageChange).toHaveBeenLastCalledWith(2)
  })
})

describe('SortSelect and FilterSelect', () => {
  const options = [
    { value: 'name', label: 'Name' },
    { value: 'cost', label: 'Cost' },
  ] as const

  it('sorts with a labelled drop-down, "Sort by" unless another label is given', async () => {
    const onChange = vi.fn()
    const { unmount } = render(<SortSelect value="name" options={[...options]} onChange={onChange} />)
    const select = screen.getByLabelText('Sort by')
    expect(select).toHaveValue('name')
    await userEvent.selectOptions(select, 'cost')
    expect(onChange).toHaveBeenCalledWith('cost')
    unmount()

    render(<SortSelect label="Order" value="cost" options={[...options]} onChange={onChange} />)
    expect(screen.getByLabelText('Order')).toHaveValue('cost')
  })

  it('filters with a labelled drop-down and reports the pick', async () => {
    const onChange = vi.fn()
    render(<FilterSelect label="Status" value="all" options={[{ value: 'all', label: 'All' }, ...options]} onChange={onChange} />)
    await userEvent.selectOptions(screen.getByLabelText('Status'), 'name')
    expect(onChange).toHaveBeenCalledWith('name')
  })
})

describe('useFocusFlash', () => {
  /** Shows which element is flashing, or "none". */
  function Probe({ focus }: { focus: Focus | null }) {
    const flashing = useFocusFlash(focus)
    return (
      <div>
        <p id="target">target</p>
        <span data-testid="flashing">{flashing ?? 'none'}</span>
      </div>
    )
  }

  afterEach(() => {
    vi.useRealTimers()
  })

  it('scrolls to the focused element and flashes it for two seconds', () => {
    vi.useFakeTimers()
    const { rerender } = render(<Probe focus={null} />)
    expect(screen.getByTestId('flashing')).toHaveTextContent('none')

    rerender(<Probe focus={{ anchor: 'target', n: 1 }} />)
    act(() => {
      vi.advanceTimersByTime(0)
    })
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'center' })
    expect(screen.getByTestId('flashing')).toHaveTextContent('target')

    act(() => {
      vi.advanceTimersByTime(1999)
    })
    expect(screen.getByTestId('flashing')).toHaveTextContent('target')
    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(screen.getByTestId('flashing')).toHaveTextContent('none')
  })

  it('flashes nothing and scrolls nowhere when the element is not on the page', () => {
    vi.useFakeTimers()
    vi.mocked(Element.prototype.scrollIntoView).mockClear()
    render(<Probe focus={{ anchor: 'missing', n: 1 }} />)
    act(() => {
      vi.advanceTimersByTime(0)
    })
    expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled()
    expect(screen.getByTestId('flashing')).toHaveTextContent('missing')
  })

  it('cancels a pending scroll when the focus is cleared before it runs', () => {
    vi.useFakeTimers()
    vi.mocked(Element.prototype.scrollIntoView).mockClear()
    const { rerender } = render(<Probe focus={{ anchor: 'target', n: 1 }} />)
    rerender(<Probe focus={null} />)
    act(() => {
      vi.advanceTimersByTime(0)
    })
    expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled()
  })
})
