import { lazy } from 'react'
import type { ModuleDef } from '../../app/moduleTypes'

const NotesTab = lazy(() => import('./NotesTab').then((m) => ({ default: m.NotesTab })))
const JarTab = lazy(() => import('./JarTab').then((m) => ({ default: m.JarTab })))
const QuestionTab = lazy(() => import('./QuestionTab').then((m) => ({ default: m.QuestionTab })))
const ReviewTab = lazy(() => import('./ReviewTab').then((m) => ({ default: m.ReviewTab })))

export const moduleDef: ModuleDef = {
  id: 'daily-notes',
  path: '/daily-notes',
  name: 'Daily Notes',
  emoji: '🌸',
  blurb: 'Sweet things, little wishes and tiny questions.',
  tabs: [
    { id: 'sweet-things-little-wishes', label: 'Sweet Things & Little Wishes', component: NotesTab },
    { id: 'gratitude-jar', label: 'Gratitude Jar', component: JarTab },
    { id: 'question-of-the-day', label: 'Question of the Day', component: QuestionTab },
    { id: 'weekly-review', label: 'Weekly Review', component: ReviewTab },
  ],
}
