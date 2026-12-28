import { lazy } from 'react'
import type { ModuleDef } from '../../app/moduleTypes'

const ProfileTab = lazy(() => import('./SettingsTabs').then((m) => ({ default: m.ProfileTab })))
const ThemeTab = lazy(() => import('./SettingsTabs').then((m) => ({ default: m.ThemeTab })))
const AboutTab = lazy(() => import('./SettingsTabs').then((m) => ({ default: m.AboutTab })))
const SecurityTab = lazy(() => import('./SecurityTab').then((m) => ({ default: m.SecurityTab })))
const NotificationsTab = lazy(() => import('./NotificationsTab').then((m) => ({ default: m.NotificationsTab })))
const BackupExportTab = lazy(() => import('./BackupExportTab').then((m) => ({ default: m.BackupExportTab })))

export const moduleDef: ModuleDef = {
  id: 'settings',
  path: '/settings',
  name: 'Settings',
  emoji: '⚙️',
  blurb: 'Names, looks and little preferences.',
  tabs: [
    { id: 'profile', label: 'Profile', component: ProfileTab },
    { id: 'notifications', label: 'Notifications', component: NotificationsTab },
    { id: 'theme', label: 'Theme', component: ThemeTab },
    { id: 'security', label: 'Security', component: SecurityTab },
    { id: 'backup', label: 'Backup & Export', component: BackupExportTab },
    { id: 'about', label: 'About', component: AboutTab },
  ],
}
