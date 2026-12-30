import { lazy } from 'react'
import type { ModuleDef } from '../../app/moduleTypes'

const CapsuleVaultTab = lazy(() => import('./CapsuleVaultTab').then((m) => ({ default: m.CapsuleVaultTab })))
const TimelinePathTab = lazy(() => import('./TimelinePathTab').then((m) => ({ default: m.TimelinePathTab })))
const CorkboardTab = lazy(() => import('./CorkboardTab').then((m) => ({ default: m.CorkboardTab })))
const OnThisDayTab = lazy(() => import('./OnThisDayTab').then((m) => ({ default: m.OnThisDayTab })))
const YearInReviewTab = lazy(() => import('./YearInReviewTab').then((m) => ({ default: m.YearInReviewTab })))
const OurDatesTab = lazy(() => import('./OurDatesTab').then((m) => ({ default: m.OurDatesTab })))
const FavoritesTab = lazy(() => import('./FavoritesTab').then((m) => ({ default: m.FavoritesTab })))

export const moduleDef: ModuleDef = {
  id: 'memories',
  path: '/memories',
  name: 'Time Capsule & Memories',
  shortName: 'Memories',
  emoji: '🔮',
  blurb: 'Lock things away and find them later.',
  tabs: [
    { id: 'capsule-vault', label: 'Capsule Vault', component: CapsuleVaultTab },
    { id: 'timeline-path', label: 'Timeline Path', component: TimelinePathTab },
    { id: 'photo-corkboard', label: 'Photo Corkboard', component: CorkboardTab },
    { id: 'on-this-day', label: 'On This Day', component: OnThisDayTab },
    { id: 'year-in-review', label: 'Year in Review', component: YearInReviewTab },
    { id: 'favorites', label: 'Favorites Shelf', component: FavoritesTab },
    { id: 'our-dates', label: 'Our Dates', component: OurDatesTab },
  ],
}
