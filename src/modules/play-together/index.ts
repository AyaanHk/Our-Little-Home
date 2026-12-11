import type { ModuleDef } from '../../app/moduleTypes'

export const moduleDef: ModuleDef = {
  id: 'play-together', path: '/play-together', name: "Play Together", emoji: '🎮', blurb: "Quizzes, puzzles and tiny games.",
  tabs: [
    { id: 'know-me-quiz', label: "Know-Me Quiz" },
    { id: 'co-op-puzzles', label: "Co-op Puzzles" },
    { id: 'this-or-that', label: "This or That" },
    { id: 'us-trivia', label: "Us Trivia" },
  ],
}
