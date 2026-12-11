import type { ModuleDef } from '../../app/moduleTypes'

export const moduleDef: ModuleDef = {
  id: 'show-up', path: '/show-up', name: "Show Up", emoji: '📸', blurb: "Today's little selfie hello.",
  tabs: [
    { id: 'todays-booth', label: "Today's Booth" },
    { id: 'faces-over-time', label: "Faces Over Time" },
    { id: 'streaks-grace', label: "Streaks & Grace" },
  ],
}
