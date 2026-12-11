import type { ModuleDef } from '../../app/moduleTypes'

export const moduleDef: ModuleDef = {
  id: 'memories', path: '/memories', name: "Time Capsule & Memories", emoji: '🔮', blurb: "Lock things away and find them later.",
  tabs: [
    { id: 'capsule-vault', label: "Capsule Vault" },
    { id: 'timeline-path', label: "Timeline Path" },
    { id: 'photo-corkboard', label: "Photo Corkboard" },
    { id: 'on-this-day', label: "On This Day" },
  ],
}
