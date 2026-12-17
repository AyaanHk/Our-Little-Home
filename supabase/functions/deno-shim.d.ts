declare const Deno: {
  serve(handler: (req: Request) => Response | Promise<Response>): void
  env: {
    get(key: string): string | undefined
  }
}

declare module 'jsr:@supabase/supabase-js@2' {
  export { createClient, type SupabaseClient } from '@supabase/supabase-js'
}
