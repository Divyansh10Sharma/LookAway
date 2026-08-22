import { Eye } from 'lucide-react'

export function App(): React.JSX.Element {
  return (
    <main className="flex h-full flex-col items-center justify-center gap-3">
      <Eye className="h-10 w-10 opacity-70" aria-hidden />
      <h1 className="text-2xl font-semibold tracking-tight">LookAway</h1>
      <p className="text-sm opacity-60">Scaffold running. Dashboard arrives in Phase 7.</p>
    </main>
  )
}
