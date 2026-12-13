import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { useAuth } from './AuthProvider'
import { Layout } from './Layout'
import { HomePage } from './HomePage'
import { TodayPage } from './TodayPage'
import { ModuleRoute, NotFound } from './ModuleRoute'
import { Login } from '../components/Login'
import { NoAccess } from '../components/NoAccess'
import { ConnectionError } from '../components/ConnectionError'
import { SetupNeeded } from '../components/SetupNeeded'
import { Pup } from '../components/Pup'

export function App() {
  const { status } = useAuth()
  if (status === 'unconfigured') return <SetupNeeded />
  if (status === 'loading') {
    return (
      <main className="flex min-h-dvh items-center justify-center" aria-busy="true" aria-label="Loading">
        <Pup size={110} />
      </main>
    )
  }
  if (status === 'signed-out') return <Login />
  if (status === 'no-access') return <NoAccess />
  if (status === 'connection-error') return <ConnectionError />

  return (
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<HomePage />} />
          <Route path="today" element={<TodayPage />} />
          <Route path=":moduleId/:tabId?" element={<ModuleRoute />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}
