import type { ModuleDef } from '../../app/moduleTypes'

export const moduleDef: ModuleDef = {
  id: 'reach-out', path: '/reach-out', name: "Reach Out", emoji: '💌', blurb: "Hugs, promises, letters and voices.",
  tabs: [
    { id: 'send-a-feeling', label: "Send a Feeling" },
    { id: 'little-promises', label: "Little Promises" },
    { id: 'mailbox', label: "Mailbox" },
    { id: 'voice-note-drawer', label: "Voice Note Drawer" },
  ],
}
