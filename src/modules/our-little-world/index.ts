import type { ModuleDef } from '../../app/moduleTypes'

export const moduleDef: ModuleDef = {
  id: 'our-little-world', path: '/our-little-world', name: "Our Little World", emoji: '🏡', blurb: "Our puppy, and a cozy room that grows.",
  tabs: [
    { id: 'pet-corner', label: "Pet Corner" },
    { id: 'the-room', label: "The Room" },
    { id: 'season-weather', label: "Season & Weather" },
  ],
}
