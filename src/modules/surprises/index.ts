import type { ModuleDef } from '../../app/moduleTypes'

export const moduleDef: ModuleDef = {
  id: 'surprises', path: '/surprises', name: "Surprises & Rewards", emoji: '🎁', blurb: "Stars, badges and a box of surprises.",
  tabs: [
    { id: 'stars', label: "Stars" },
    { id: 'unlockables', label: "Unlockables" },
    { id: 'daily-surprise-box', label: "Daily Surprise Box" },
    { id: 'badges', label: "Badges" },
  ],
}
