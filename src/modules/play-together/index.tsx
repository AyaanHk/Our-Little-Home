import { lazy } from 'react'
import type { ModuleDef } from '../../app/moduleTypes'

const KnowMeQuizTab = lazy(() => import('./KnowMeQuizTab').then((m) => ({ default: m.KnowMeQuizTab })))
const ThisOrThatTab = lazy(() => import('./ThisOrThatTab').then((m) => ({ default: m.ThisOrThatTab })))
const UsTriviaTab = lazy(() => import('./UsTriviaTab').then((m) => ({ default: m.UsTriviaTab })))
const DoodleTab = lazy(() => import('./DoodleTab').then((m) => ({ default: m.DoodleTab })))

export const moduleDef: ModuleDef = {
  id: 'play-together',
  path: '/play-together',
  name: 'Play Together',
  shortName: 'Play',
  emoji: '🎮',
  blurb: 'Quizzes and tiny games for two.',
  tabs: [
    { id: 'know-me-quiz', label: 'Know-Me Quiz', component: KnowMeQuizTab },
    { id: 'this-or-that', label: 'This or That', component: ThisOrThatTab },
    { id: 'us-trivia', label: 'Us Trivia', component: UsTriviaTab },
    { id: 'draw-together', label: 'Draw Together', component: DoodleTab },
  ],
}
