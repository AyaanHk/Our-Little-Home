import { lazy } from 'react'
import type { ModuleDef } from '../../app/moduleTypes'

const PetCornerTab = lazy(() => import('./PetCornerTab').then((m) => ({ default: m.PetCornerTab })))
const TheRoomTab = lazy(() => import('./TheRoomTab').then((m) => ({ default: m.TheRoomTab })))
const SeasonWeatherTab = lazy(() => import('./SeasonWeatherTab').then((m) => ({ default: m.SeasonWeatherTab })))
const OurPlaylistTab = lazy(() => import('./OurPlaylistTab').then((m) => ({ default: m.OurPlaylistTab })))

export const moduleDef: ModuleDef = {
  id: 'our-little-world',
  path: '/our-little-world',
  name: 'Our Little World',
  shortName: 'Our World',
  emoji: '🏡',
  blurb: 'Our puppy, and a cozy room that grows.',
  tabs: [
    { id: 'pet-corner', label: 'Pet Corner', component: PetCornerTab },
    { id: 'the-room', label: 'The Room', component: TheRoomTab },
    { id: 'season-weather', label: 'Season & Weather', component: SeasonWeatherTab },
    { id: 'our-playlist', label: 'Our Playlist', component: OurPlaylistTab },
  ],
}
