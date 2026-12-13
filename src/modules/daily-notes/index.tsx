import type { ModuleDef } from '../../app/moduleTypes'
import { NotesTab } from './NotesTab'
import { JarTab } from './JarTab'
import { QuestionTab } from './QuestionTab'
import { ReviewTab } from './ReviewTab'

export const moduleDef: ModuleDef = {
  id: 'daily-notes',
  path: '/daily-notes',
  name: 'Daily Notes',
  emoji: '🌸',
  blurb: 'Sweet things, little wishes and tiny questions.',
  tabs: [
    { id: 'sweet-things-little-wishes', label: 'Sweet Things & Little Wishes', element: <NotesTab /> },
    { id: 'gratitude-jar', label: 'Gratitude Jar', element: <JarTab /> },
    { id: 'question-of-the-day', label: 'Question of the Day', element: <QuestionTab /> },
    { id: 'weekly-review', label: 'Weekly Review', element: <ReviewTab /> },
  ],
}
