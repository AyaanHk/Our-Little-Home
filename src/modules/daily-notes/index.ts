import type { ModuleDef } from '../../app/moduleTypes'

export const moduleDef: ModuleDef = {
  id: 'daily-notes', path: '/daily-notes', name: "Daily Notes", emoji: '🌸', blurb: "Sweet things, little wishes and tiny questions.",
  tabs: [
    { id: 'sweet-things-little-wishes', label: "Sweet Things & Little Wishes" },
    { id: 'gratitude-jar', label: "Gratitude Jar" },
    { id: 'question-of-the-day', label: "Question of the Day" },
    { id: 'weekly-review', label: "Weekly Review" },
  ],
}
