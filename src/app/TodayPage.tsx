import { EmptyState } from '../components/EmptyState'

export function TodayPage() {
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">Today</h1>
      <EmptyState title="Today's checklist is on its way">
        Soon this is where your mood, selfie, question and puppy snack live together.
      </EmptyState>
    </div>
  )
}
