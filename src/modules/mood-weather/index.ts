import type { ModuleDef } from '../../app/moduleTypes'

export const moduleDef: ModuleDef = {
  id: 'mood-weather', path: '/mood-weather', name: "Mood & Weather", emoji: '🌤️', blurb: "How are you, really?",
  tabs: [
    { id: 'check-in-orb', label: "Check-in Orb" },
    { id: 'our-weather', label: "Our Weather" },
    { id: 'battery-meter', label: "Battery Meter" },
    { id: 'comfort-menu', label: "Comfort Menu" },
  ],
}
