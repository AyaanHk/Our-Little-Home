import type { ModuleDef } from './moduleTypes'
import { moduleDef as dailyNotes } from '../modules/daily-notes'
import { moduleDef as showUp } from '../modules/show-up'
import { moduleDef as world } from '../modules/our-little-world'
import { moduleDef as play } from '../modules/play-together'
import { moduleDef as adventures } from '../modules/adventures'
import { moduleDef as reachOut } from '../modules/reach-out'
import { moduleDef as memories } from '../modules/memories'
import { moduleDef as mood } from '../modules/mood-weather'
import { moduleDef as surprises } from '../modules/surprises'
import { moduleDef as settings } from '../modules/settings'

export const MODULES: ModuleDef[] = [dailyNotes, showUp, world, play, adventures, reachOut, memories, mood, surprises, settings]

export function findModule(id: string | undefined): ModuleDef | undefined {
  return MODULES.find((m) => m.id === id)
}
