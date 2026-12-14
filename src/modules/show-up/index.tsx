import { lazy } from 'react'
import type { ModuleDef } from '../../app/moduleTypes'

const TodaysBoothTab = lazy(() => import('./TodaysBoothTab').then((m) => ({ default: m.TodaysBoothTab })))
const FacesOverTimeTab = lazy(() => import('./FacesOverTimeTab').then((m) => ({ default: m.FacesOverTimeTab })))
const StreaksGraceTab = lazy(() => import('./StreaksGraceTab').then((m) => ({ default: m.StreaksGraceTab })))

export const moduleDef: ModuleDef = {
  id: 'show-up',
  path: '/show-up',
  name: 'Show Up',
  emoji: '📸',
  blurb: "Today's little selfie hello.",
  tabs: [
    { id: 'todays-booth', label: "Today's Booth", component: TodaysBoothTab },
    { id: 'faces-over-time', label: 'Faces Over Time', component: FacesOverTimeTab },
    { id: 'streaks-grace', label: 'Streaks & Grace', component: StreaksGraceTab },
  ],
}
