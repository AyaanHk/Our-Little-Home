import { RightNow } from '../components/RightNow'
import { SundayRecap } from '../components/SundayRecap'
import { TodayRibbon } from '../components/TodayRibbon'

export function TodayPage() {
  return (
    <div className="flex flex-col gap-5">
      <h1 className="text-2xl font-semibold">Today</h1>
      <p className="-mt-3 text-ink-soft">Tiny things for today. Tap one to do it. A little tick shows when each of you has.</p>
      <TodayRibbon layout="cards" />
      <SundayRecap />
      <RightNow />
    </div>
  )
}
