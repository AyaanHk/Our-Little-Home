import { lazy } from 'react'
import type { ModuleDef } from '../../app/moduleTypes'

const OrbTab = lazy(() => import('./OrbTab').then((m) => ({ default: m.OrbTab })))
const WeatherTab = lazy(() => import('./WeatherTab').then((m) => ({ default: m.WeatherTab })))
const BatteryTab = lazy(() => import('./BatteryTab').then((m) => ({ default: m.BatteryTab })))
const ComfortTab = lazy(() => import('./ComfortTab').then((m) => ({ default: m.ComfortTab })))

export const moduleDef: ModuleDef = {
  id: 'mood-weather',
  path: '/mood-weather',
  name: 'Mood & Weather',
  shortName: 'Mood',
  emoji: '🌤️',
  blurb: 'How are you, really?',
  tabs: [
    { id: 'check-in-orb', label: 'Check-in Orb', component: OrbTab },
    { id: 'our-weather', label: 'Our Weather', component: WeatherTab },
    { id: 'battery-meter', label: 'Battery Meter', component: BatteryTab },
    { id: 'comfort-menu', label: 'Comfort Menu', component: ComfortTab },
  ],
}
