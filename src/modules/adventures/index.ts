import type { ModuleDef } from '../../app/moduleTypes'

export const moduleDef: ModuleDef = {
  id: 'adventures', path: '/adventures', name: "Adventures & Dreams", emoji: '🗺️', blurb: "Places to go and things to grow.",
  tabs: [
    { id: 'bucket-list-map', label: "Bucket List Map" },
    { id: 'adventure-wheel', label: "Adventure Wheel" },
    { id: 'goals-garden', label: "Goals Garden" },
    { id: 'secret-wishlist', label: "Secret Wishlist" },
  ],
}
