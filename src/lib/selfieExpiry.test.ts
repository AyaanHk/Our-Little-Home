import { expiryInfo } from './selfieExpiry'

const now = new Date('2026-12-10T12:00:00Z')
const inMs = (ms: number) => new Date(now.getTime() + ms)
const H = 3_600_000
const M = 60_000

describe('expiryInfo', () => {
  it('shows whole hours when plenty of time is left', () => {
    expect(expiryInfo(inMs(13 * H + 20 * M), now)).toEqual({ label: 'disappears in 13h', expired: false, urgent: false })
  })
  it('shows hours and minutes in the last few hours', () => {
    expect(expiryInfo(inMs(2 * H + 15 * M), now)).toMatchObject({ label: 'disappears in 2h 15m', urgent: false })
    expect(expiryInfo(inMs(90 * M), now)).toMatchObject({ label: 'disappears in 1h 30m', urgent: true })
  })
  it('shows minutes in the last hour', () => {
    expect(expiryInfo(inMs(45 * M), now)).toMatchObject({ label: 'disappears in 45m', urgent: true })
  })
  it('reports expired photos gently', () => {
    expect(expiryInfo(inMs(-1), now)).toMatchObject({ expired: true, label: 'This photo has floated away' })
  })
})
