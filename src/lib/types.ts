export interface Profile {
  id: string
  display_name: string
  nickname: string | null
  timezone: string
  avatar: string | null
  role: 'a' | 'b'
  accent_theme?: string | null
  first_login_at: string | null
  names_chosen: boolean
  skip_pose_prompt?: boolean
  weather_window?: Record<string, unknown> | null
  notification_prefs?: Record<string, unknown> | null
  push_subscriptions?: unknown[]
}

export interface AppSettings {
  id: string
  site_name: string
  start_date: string | null
  pet_species: string
  pet_name: string
  theme_defaults?: Record<string, unknown>
}
