import { lazy } from 'react'
import type { ModuleDef } from '../../app/moduleTypes'

const BucketListMapTab = lazy(() => import('./BucketListMapTab').then((m) => ({ default: m.BucketListMapTab })))
const AdventureWheelTab = lazy(() => import('./AdventureWheelTab').then((m) => ({ default: m.AdventureWheelTab })))
const GoalsGardenTab = lazy(() => import('./GoalsGardenTab').then((m) => ({ default: m.GoalsGardenTab })))
const SecretWishlistTab = lazy(() => import('./SecretWishlistTab').then((m) => ({ default: m.SecretWishlistTab })))
const DatePlannerTab = lazy(() => import('./DatePlannerTab').then((m) => ({ default: m.DatePlannerTab })))

export const moduleDef: ModuleDef = {
  id: 'adventures',
  path: '/adventures',
  name: 'Adventures & Dreams',
  shortName: 'Adventures',
  emoji: '🗺️',
  blurb: 'Places to go and things to grow.',
  tabs: [
    { id: 'bucket-list-map', label: 'Bucket List Map', component: BucketListMapTab },
    { id: 'adventure-wheel', label: 'Adventure Wheel', component: AdventureWheelTab },
    { id: 'date-planner', label: 'Date Planner', component: DatePlannerTab },
    { id: 'goals-garden', label: 'Goals Garden', component: GoalsGardenTab },
    { id: 'secret-wishlist', label: 'Secret Wishlist', component: SecretWishlistTab },
  ],
}
