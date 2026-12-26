import { lazy } from 'react'
import type { ModuleDef } from '../../app/moduleTypes'

const KnowMeQuizTab = lazy(() => import('./KnowMeQuizTab').then((m) => ({ default: m.KnowMeQuizTab })))
const CoopPuzzlesTab = lazy(() => import('./CoopPuzzlesTab').then((m) => ({ default: m.CoopPuzzlesTab })))
const ThisOrThatTab = lazy(() => import('./ThisOrThatTab').then((m) => ({ default: m.ThisOrThatTab })))
const UsTriviaTab = lazy(() => import('./UsTriviaTab').then((m) => ({ default: m.UsTriviaTab })))

export const moduleDef: ModuleDef = {
  id: 'play-together',
  path: '/play-together',
  name: 'Play Together',
  emoji: '🎮',
  blurb: 'Quizzes, puzzles and tiny games.',
  tabs: [
    { id: 'know-me-quiz', label: 'Know-Me Quiz', component: KnowMeQuizTab },
    { id: 'co-op-puzzles', label: 'Co-op Puzzles', component: CoopPuzzlesTab },
    { id: 'this-or-that', label: 'This or That', component: ThisOrThatTab },
    { id: 'us-trivia', label: 'Us Trivia', component: UsTriviaTab },
  ],
}
