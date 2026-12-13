import type { ModuleDef } from '../../app/moduleTypes'
import { OrbTab } from './OrbTab'
import { WeatherTab } from './WeatherTab'
import { BatteryTab } from './BatteryTab'
import { ComfortTab } from './ComfortTab'

export const moduleDef: ModuleDef = {
  id: 'mood-weather',
  path: '/mood-weather',
  name: 'Mood & Weather',
  emoji: '🌤️',
  blurb: 'How are you, really?',
  tabs: [
    { id: 'check-in-orb', label: 'Check-in Orb', element: <OrbTab /> },
    { id: 'our-weather', label: 'Our Weather', element: <WeatherTab /> },
    { id: 'battery-meter', label: 'Battery Meter', element: <BatteryTab /> },
    { id: 'comfort-menu', label: 'Comfort Menu', element: <ComfortTab /> },
  ],
}
