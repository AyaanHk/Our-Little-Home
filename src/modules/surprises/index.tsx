import { lazy } from 'react'
import type { ModuleDef } from '../../app/moduleTypes'

const StarsTab = lazy(() => import('./StarsTab').then((m) => ({ default: m.StarsTab })))
const UnlockablesTab = lazy(() => import('./UnlockablesTab').then((m) => ({ default: m.UnlockablesTab })))
const DailySurpriseBoxTab = lazy(() => import('./DailySurpriseBoxTab').then((m) => ({ default: m.DailySurpriseBoxTab })))
const BadgesTab = lazy(() => import('./BadgesTab').then((m) => ({ default: m.BadgesTab })))
const LoveReasonsTab = lazy(() => import('./LoveReasonsTab').then((m) => ({ default: m.LoveReasonsTab })))

export const moduleDef: ModuleDef = {
  id: 'surprises',
  path: '/surprises',
  name: 'Surprises & Rewards',
  shortName: 'Surprises',
  emoji: '🎁',
  blurb: 'Stars, badges and a box of surprises.',
  tabs: [
    { id: 'stars', label: 'Stars', component: StarsTab },
    { id: 'unlockables', label: 'Unlockables', component: UnlockablesTab },
    { id: 'daily-surprise-box', label: 'Daily Surprise Box', component: DailySurpriseBoxTab },
    { id: '100-reasons', label: '100 Reasons', component: LoveReasonsTab },
    { id: 'badges', label: 'Badges', component: BadgesTab },
  ],
}
