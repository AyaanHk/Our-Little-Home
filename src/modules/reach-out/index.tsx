import { lazy } from 'react'
import type { ModuleDef } from '../../app/moduleTypes'

const SendFeelingTab = lazy(() => import('./SendFeelingTab').then((m) => ({ default: m.SendFeelingTab })))
const PromisesTab = lazy(() => import('./PromisesTab').then((m) => ({ default: m.PromisesTab })))
const MailboxTab = lazy(() => import('./MailboxTab').then((m) => ({ default: m.MailboxTab })))
const VoiceDrawerTab = lazy(() => import('./VoiceDrawerTab').then((m) => ({ default: m.VoiceDrawerTab })))

export const moduleDef: ModuleDef = {
  id: 'reach-out',
  path: '/reach-out',
  name: 'Reach Out',
  emoji: '💌',
  blurb: 'Hugs, promises, letters and voices.',
  tabs: [
    { id: 'send-a-feeling', label: 'Send a Feeling', component: SendFeelingTab },
    { id: 'little-promises', label: 'Little Promises', component: PromisesTab },
    { id: 'mailbox', label: 'Mailbox', component: MailboxTab },
    { id: 'voice-note-drawer', label: 'Voice Note Drawer', component: VoiceDrawerTab },
  ],
}
