import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { earliestCustomDelivery, type LocalDateTime } from '../lib/reachOut'
import { CozyDatePicker, CozyDateTimePicker } from './CozyDateTimePicker'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

describe('CozyDateTimePicker', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  it('disables past dates, past AM/PM, past hours, and past minutes, and auto-clamps when switching back to today', async () => {
    // Fixed reference time: Dec 16, 2026 at 10:00 PM UTC
    const now = new Date('2026-12-16T22:00:00Z')
    let latest: LocalDateTime = earliestCustomDelivery('UTC', now)

    function Harness() {
      const [val, setVal] = useState<LocalDateTime>(() => earliestCustomDelivery('UTC', now))
      return (
        <CozyDateTimePicker
          value={val}
          timeZone="UTC"
          now={now}
          onChange={(next) => {
            latest = next
            setVal(next)
          }}
        />
      )
    }

    await act(async () => {
      root.render(<Harness />)
    })

    // Cannot browse into previous month
    const prevMonthBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Previous month"]')!
    expect(prevMonthBtn.disabled).toBe(true)

    // Dec 15 (and earlier) are disabled; Dec 16 & Dec 17 are enabled
    const dec15 = container.querySelector<HTMLButtonElement>('button[aria-label="December 15, 2026"]')!
    const dec16 = container.querySelector<HTMLButtonElement>('button[aria-label="December 16, 2026"]')!
    const dec17 = container.querySelector<HTMLButtonElement>('button[aria-label="December 17, 2026"]')!
    expect(dec15.disabled).toBe(true)
    expect(dec16.disabled).toBe(false)
    expect(dec17.disabled).toBe(false)

    // At 10:00 PM on Dec 16: AM is disabled, 9 PM is disabled, 10 PM & 11 PM are enabled, :00 is disabled, :05 is enabled
    const amBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'AM')!
    expect(amBtn.disabled).toBe(true)

    const hourSelect = container.querySelector<HTMLSelectElement>('select[aria-label="Delivery hour"]')!
    const hour9Opt = Array.from(hourSelect.options).find((o) => o.value === '9')!
    const hour10Opt = Array.from(hourSelect.options).find((o) => o.value === '10')!
    const hour11Opt = Array.from(hourSelect.options).find((o) => o.value === '11')!
    expect(hour9Opt.disabled).toBe(true)
    expect(hour10Opt.disabled).toBe(false)
    expect(hour11Opt.disabled).toBe(false)

    const minSelect = container.querySelector<HTMLSelectElement>('select[aria-label="Delivery minute"]')!
    const min0Opt = Array.from(minSelect.options).find((o) => o.value === '0')!
    const min5Opt = Array.from(minSelect.options).find((o) => o.value === '5')!
    expect(min0Opt.disabled).toBe(true)
    expect(min5Opt.disabled).toBe(false)

    // Pick tomorrow (Dec 17) -> AM and Morning 9:00 AM become enabled
    await act(async () => {
      dec17.click()
    })
    expect(latest.date).toBe('2026-12-17')
    const amBtnTomorrow = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'AM')!
    expect(amBtnTomorrow.disabled).toBe(false)

    const morningBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Morning'),
    )!
    expect(morningBtn.disabled).toBe(false)
    await act(async () => {
      morningBtn.click()
    })
    expect(latest).toEqual({ date: '2026-12-17', hour: 9, minute: 0 })

    // Switching back to Dec 16 auto-clamps 9:00 AM -> 10:05 PM so a past time can never remain selected
    await act(async () => {
      dec16.click()
    })
    expect(latest).toEqual({ date: '2026-12-16', hour: 22, minute: 5 })
  })

  it('CozyDatePicker (date-only optional mode) disables past dates, selects a future date, and clears cleanly', async () => {
    let picked = ''
    function DateOnlyHarness() {
      const [val, setVal] = useState('')
      return (
        <CozyDatePicker
          value={val}
          minDate="2026-12-16"
          onChange={(next) => {
            picked = next
            setVal(next)
          }}
        />
      )
    }

    await act(async () => {
      root.render(<DateOnlyHarness />)
    })

    const openBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Pick an expiry date'),
    )!
    await act(async () => {
      openBtn.click()
    })

    const dec15 = container.querySelector<HTMLButtonElement>('button[aria-label="December 15, 2026"]')!
    const dec20 = container.querySelector<HTMLButtonElement>('button[aria-label="December 20, 2026"]')!
    expect(dec15.disabled).toBe(true)
    expect(dec20.disabled).toBe(false)

    await act(async () => {
      dec20.click()
    })
    expect(picked).toBe('2026-12-20')

    const clearBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'Clear')!
    await act(async () => {
      clearBtn.click()
    })
    expect(picked).toBe('')
  })

  it('CozyDatePicker supports allowPast, custom placeholder, and quick year navigation', async () => {
    let picked = ''
    function HistoricalHarness() {
      const [val, setVal] = useState('2024-06-10')
      return (
        <CozyDatePicker
          value={val}
          allowPast
          today="2026-12-20"
          placeholder="Pick milestone date"
          clearable={false}
          onChange={(next) => {
            picked = next
            setVal(next)
          }}
        />
      )
    }

    await act(async () => {
      root.render(<HistoricalHarness />)
    })

    const openBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Jun 10, 2024'),
    )!
    await act(async () => {
      openBtn.click()
    })

    const prevYearBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Previous year"]')!
    expect(prevYearBtn.disabled).toBe(false)
    await act(async () => {
      prevYearBtn.click()
    })
    expect(container.textContent).toContain('June 2023')

    const june15 = container.querySelector<HTMLButtonElement>('button[aria-label="June 15, 2023"]')!
    expect(june15.disabled).toBe(false)
    await act(async () => {
      june15.click()
    })
    expect(picked).toBe('2023-06-15')

    // Re-open and jump using year select
    await act(async () => {
      openBtn.click()
    })
    const yearSelect = container.querySelector<HTMLSelectElement>('select[aria-label="Jump to year"]')!
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!
      setter.call(yearSelect, '2021')
      yearSelect.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(container.textContent).toContain('June 2021')
  })
})
