import { useMemo, useState, type FormEvent } from 'react'
import { useAuth } from '../../app/AuthProvider'
import { useCornerData, useRealtimeTables } from '../../app/CornerData'
import { useToast } from '../../app/Toast'
import { EmptyState } from '../../components/EmptyState'
import { LinkedText } from '../../components/LinkedText'
import { LoadError } from '../../components/LoadError'
import { Sheet } from '../../components/Sheet'
import { SAVE_PROBLEM } from '../../lib/errors'
import { preferredName } from '../../lib/names'
import { sendPushNotice } from '../../lib/notifications'
import { PATHS } from '../../lib/paths'
import type { CoopPuzzleRow, PuzzleMessageRow } from '../../lib/play'
import { supabase } from '../../lib/supabase'
import { useLoad } from '../../lib/useLoad'
import { softHaptic } from '../../lib/world'

interface PuzzlesPayload {
  puzzles: CoopPuzzleRow[]
  messages: PuzzleMessageRow[]
}

const MESSAGE_COLUMNS = 'id, created_at, puzzle_id, author_id, body'

function clueTextOf(half: CoopPuzzleRow['my_half']): string {
  if (!half || typeof half !== 'object') return ''
  return typeof half.clue === 'string' ? half.clue : ''
}

function hintTextOf(data: CoopPuzzleRow['data']): string {
  if (!data || typeof data !== 'object') return ''
  return typeof data.hint === 'string' ? data.hint : ''
}

export function CoopPuzzlesTab() {
  const { profile, other } = useAuth()
  const { refresh } = useCornerData()
  const { show } = useToast()

  const meId = profile?.id ?? ''
  const myName = preferredName(profile, 'You')
  const otherName = preferredName(other, 'the other person')

  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [guess, setGuess] = useState('')
  const [guessStatus, setGuessStatus] = useState<string>('')
  const [guessing, setGuessing] = useState(false)

  const [chatBody, setChatBody] = useState('')
  const [chatError, setChatError] = useState('')
  const [sendingChat, setSendingChat] = useState(false)

  const [sheetOpen, setSheetOpen] = useState(false)
  const [newTitle, setNewTitle] = useState('')
  const [newHint, setNewHint] = useState('')
  const [newClueA, setNewClueA] = useState('')
  const [newClueB, setNewClueB] = useState('')
  const [newAnswer, setNewAnswer] = useState('')
  const [formError, setFormError] = useState('')
  const [busy, setBusy] = useState(false)

  const loaded = useLoad<PuzzlesPayload>(
    async () => {
      if (!meId) return { puzzles: [], messages: [] }
      const [pRes, mRes] = await Promise.all([
        supabase.rpc('get_coop_puzzles'),
        supabase.from('puzzle_messages').select(MESSAGE_COLUMNS).order('created_at', { ascending: true }),
      ])
      if (pRes.error) throw pRes.error
      if (mRes.error) throw mRes.error
      return {
        puzzles: (Array.isArray(pRes.data) ? pRes.data : []) as CoopPuzzleRow[],
        messages: (mRes.data ?? []) as PuzzleMessageRow[],
      }
    },
    `play-puzzles|${meId}`,
  )

  useRealtimeTables(['puzzles', 'puzzle_messages'], () => {
    void loaded.reload()
  })

  const puzzles = useMemo(() => loaded.data?.puzzles ?? [], [loaded.data?.puzzles])
  const allMessages = useMemo(() => loaded.data?.messages ?? [], [loaded.data?.messages])

  const activePuzzle = useMemo(() => {
    if (puzzles.length === 0) return null
    return puzzles.find((p) => p.id === selectedId) ?? puzzles[0]
  }, [puzzles, selectedId])

  const activeMessages = useMemo(() => {
    if (!activePuzzle) return []
    return allMessages.filter((m) => m.puzzle_id === activePuzzle.id)
  }, [allMessages, activePuzzle])

  if (!profile) return null
  if (loaded.failed && !loaded.data) return <LoadError onRetry={() => void loaded.reload()} />

  async function submitGuess(e: FormEvent) {
    e.preventDefault()
    if (!activePuzzle || guessing) return
    const trimmed = guess.trim()
    if (!trimmed) {
      setGuessStatus('Type a guess first!')
      return
    }
    setGuessing(true)
    setGuessStatus('')
    try {
      const { data, error } = await supabase.rpc('solve_coop_puzzle', {
        p_puzzle_id: activePuzzle.id,
        p_guess: trimmed,
      })
      if (error) throw error
      const res = (data ?? {}) as { solved?: boolean; alreadySolved?: boolean }
      if (res.solved) {
        setGuess('')
        softHaptic()
        show({
          message: res.alreadySolved
            ? 'This puzzle is already solved!'
            : `Solved "${activePuzzle.title}" together! 🧩✨`,
        })
        if (!res.alreadySolved) {
          void sendPushNotice({
            type: 'puzzles',
            title: `🧩 ${myName} solved "${activePuzzle.title}"!`,
            body: 'Both halves of the clue are unlocked now.',
            url: PATHS.puzzles,
            tag: `puzzle-${activePuzzle.id}`,
          })
        }
        await Promise.all([loaded.reload(), refresh()])
      } else {
        setGuessStatus('Not quite yet — share clues in the chat below!')
      }
    } catch {
      setGuessStatus(SAVE_PROBLEM)
    } finally {
      setGuessing(false)
    }
  }

  async function sendMessage(e: FormEvent) {
    e.preventDefault()
    if (!activePuzzle || sendingChat) return
    const trimmed = chatBody.trim()
    if (!trimmed) {
      setChatError('Write a clue message first.')
      return
    }
    if (trimmed.length > 400) {
      setChatError('Please keep messages under 400 characters.')
      return
    }
    setSendingChat(true)
    setChatError('')
    try {
      const { error } = await supabase
        .from('puzzle_messages')
        .insert({ puzzle_id: activePuzzle.id, body: trimmed })
      if (error) throw error
      setChatBody('')
      softHaptic()
      await loaded.reload()
    } catch {
      setChatError(SAVE_PROBLEM)
    } finally {
      setSendingChat(false)
    }
  }

  async function deleteMessage(id: string) {
    try {
      const { data, error } = await supabase.from('puzzle_messages').delete().eq('id', id).select('id')
      if (error) throw error
      if (data && data.length > 0) await loaded.reload()
    } catch {
      show({ message: SAVE_PROBLEM })
    }
  }

  async function deletePuzzle(p: CoopPuzzleRow) {
    if (p.created_by !== meId) return
    try {
      const { data, error } = await supabase.from('puzzles').delete().eq('id', p.id).select('id')
      if (error) throw error
      if (data && data.length > 0) {
        if (selectedId === p.id) setSelectedId(null)
        show({ message: 'Puzzle removed.' })
        await Promise.all([loaded.reload(), refresh()])
      }
    } catch {
      show({ message: SAVE_PROBLEM })
    }
  }

  async function addPuzzle(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    const title = newTitle.trim()
    const clueA = newClueA.trim()
    const clueB = newClueB.trim()
    const answer = newAnswer.trim()
    const hint = newHint.trim()

    if (!title || title.length > 80) {
      setFormError('Give your puzzle a short title (1–80 characters).')
      return
    }
    if (!clueA || !clueB) {
      setFormError('Please write both Clue A and Clue B.')
      return
    }
    if (!answer || answer.length > 120) {
      setFormError('Please include the secret answer (1–120 characters).')
      return
    }

    setBusy(true)
    setFormError('')
    try {
      // Never .select('*') because half_a, half_b, and answer are column-revoked!
      const { data, error } = await supabase
        .from('puzzles')
        .insert({
          title,
          data: hint ? { hint } : null,
          half_a: { clue: clueA },
          half_b: { clue: clueB },
          answer,
        })
        .select('id')
        .single()
      if (error) throw error
      setNewTitle('')
      setNewHint('')
      setNewClueA('')
      setNewClueB('')
      setNewAnswer('')
      setSheetOpen(false)
      if (data && typeof (data as { id?: unknown }).id === 'string') {
        setSelectedId((data as { id: string }).id)
      }
      softHaptic()
      show({ message: 'New puzzle sealed and ready 🧩' })
      await Promise.all([loaded.reload(), refresh()])
    } catch {
      setFormError(SAVE_PROBLEM)
    } finally {
      setBusy(false)
    }
  }

  const solvedCount = puzzles.filter((p) => p.solved_at !== null).length

  return (
    <div className="flex flex-col gap-5">
      <div className="card flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h2 className="text-xl font-semibold">Co-op Puzzles</h2>
          <p className="text-sm text-ink-soft">
            Each of you sees only one half of the riddle. Describe your clue to solve it together!
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="day-of-us-stamp">
            Solved: {solvedCount}/{puzzles.length}
          </span>
          <button
            type="button"
            className="btn-primary !px-4 text-sm"
            onClick={() => {
              setFormError('')
              setSheetOpen(true)
            }}
          >
            + Add puzzle
          </button>
        </div>
      </div>

      {puzzles.length === 0 ? (
        <EmptyState title="No puzzles yet">
          Create a two-half riddle so each of you gets a secret piece to share!
        </EmptyState>
      ) : (
        <>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Choose a puzzle">
            {puzzles.map((p) => {
              const active = activePuzzle?.id === p.id
              const solved = Boolean(p.solved_at)
              return (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setSelectedId(p.id)
                    setGuess('')
                    setGuessStatus('')
                  }}
                  className={active ? 'pill-tab bg-primary text-on-primary shadow-soft' : 'pill-tab bg-card2'}
                >
                  {solved ? '✓ ' : '🧩 '}
                  {p.title}
                </button>
              )
            })}
          </div>

          {activePuzzle && (
            <div className="flex flex-col gap-4">
              <article className="card flex flex-col gap-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-lg font-semibold text-ink">{activePuzzle.title}</h3>
                    {hintTextOf(activePuzzle.data) && (
                      <p className="mt-1 text-sm text-ink-soft">Hint: {hintTextOf(activePuzzle.data)}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    {activePuzzle.solved_at && (
                      <span className="quiz-badge-match">Solved together! ✨</span>
                    )}
                    {activePuzzle.created_by === meId && (
                      <button
                        type="button"
                        className="btn-soft !min-h-[44px] !px-3 text-xs"
                        onClick={() => void deletePuzzle(activePuzzle)}
                      >
                        Delete
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="rounded-2xl bg-card2 p-4">
                    <p className="text-xs font-bold uppercase tracking-wide text-ink-soft">Your clue</p>
                    <p className="mt-2 text-base font-medium text-ink">
                      {clueTextOf(activePuzzle.my_half) || 'No clue text available.'}
                    </p>
                  </div>
                  <div className="rounded-2xl bg-card2 p-4">
                    <p className="text-xs font-bold uppercase tracking-wide text-ink-soft">
                      {otherName}&apos;s clue
                    </p>
                    {activePuzzle.solved_at && activePuzzle.other_half ? (
                      <p className="mt-2 text-base font-medium text-ink">
                        {clueTextOf(activePuzzle.other_half)}
                      </p>
                    ) : (
                      <p className="mt-2 text-sm text-ink-soft">
                        🔒 Sealed until you solve this puzzle together. Ask {otherName} to describe it in chat!
                      </p>
                    )}
                  </div>
                </div>

                {!activePuzzle.solved_at ? (
                  <form data-typing-box="true" className="flex flex-col gap-2" onSubmit={(e) => void submitGuess(e)}>
                    <label htmlFor="puzzle-guess-input" className="text-sm font-semibold text-ink">
                      Ready to guess the answer?
                    </label>
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <input
                        id="puzzle-guess-input"
                        type="text"
                        maxLength={120}
                        className="field flex-1"
                        placeholder="Type your guess…"
                        value={guess}
                        onChange={(e) => {
                          setGuess(e.target.value)
                          if (guessStatus) setGuessStatus('')
                        }}
                      />
                      <button type="submit" disabled={guessing} className="btn-primary shrink-0 !px-5">
                        {guessing ? 'Checking…' : 'Solve'}
                      </button>
                    </div>
                    {guessStatus && (
                      <p role="alert" aria-live="polite" className="text-sm font-semibold text-primary">
                        {guessStatus}
                      </p>
                    )}
                  </form>
                ) : (
                  <div className="quiz-reveal-card rounded-2xl p-4 text-center" aria-live="polite">
                    <p className="font-heading text-lg font-semibold text-ink">
                      🎉 Both halves unlocked!
                    </p>
                    <p className="mt-1 text-sm text-ink-soft">
                      You put the clues together and cracked &ldquo;{activePuzzle.title}&rdquo;.
                    </p>
                  </div>
                )}
              </article>

              {/* Built-in clue chat */}
              <section className="card flex flex-col gap-3" aria-label="Puzzle clue chat">
                <h3 className="text-base font-semibold text-ink">Clue chat</h3>
                {activeMessages.length === 0 ? (
                  <p className="text-sm text-ink-soft">
                    No messages yet — describe your clue without giving the whole game away!
                  </p>
                ) : (
                  <ul className="flex flex-col gap-2">
                    {activeMessages.map((msg) => {
                      const isMine = msg.author_id === meId
                      return (
                        <li
                          key={msg.id}
                          className={`flex flex-col gap-1 rounded-2xl p-3 ${
                            isMine ? 'ml-6 bg-card2' : 'mr-6 bg-bg'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-ink-soft">
                              {isMine ? myName : otherName}
                            </span>
                            {isMine && (
                              <button
                                type="button"
                                className="btn-soft !min-h-[44px] !px-3 text-xs"
                                aria-label="Delete clue message"
                                onClick={() => void deleteMessage(msg.id)}
                              >
                                Delete
                              </button>
                            )}
                          </div>
                          <p className="text-sm text-ink">
                            <LinkedText text={msg.body} />
                          </p>
                        </li>
                      )
                    })}
                  </ul>
                )}

                <form data-typing-box="true" className="flex flex-col gap-2" onSubmit={(e) => void sendMessage(e)}>
                  <label htmlFor="puzzle-chat-input" className="sr-only">
                    Clue chat message
                  </label>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <input
                      id="puzzle-chat-input"
                      type="text"
                      maxLength={400}
                      className="field flex-1"
                      placeholder={`Share a clue with ${otherName}…`}
                      value={chatBody}
                      onChange={(e) => {
                        setChatBody(e.target.value)
                        if (chatError) setChatError('')
                      }}
                    />
                    <button type="submit" disabled={sendingChat} className="btn-soft shrink-0 !px-5">
                      {sendingChat ? 'Sending…' : 'Send'}
                    </button>
                  </div>
                  {chatError && (
                    <p role="alert" className="text-sm font-semibold text-primary">
                      {chatError}
                    </p>
                  )}
                </form>
              </section>
            </div>
          )}
        </>
      )}

      <Sheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title="Add a co-op puzzle"
        autoFocusField={false}
      >
        <form data-typing-box="true" className="flex flex-col gap-3" onSubmit={(e) => void addPuzzle(e)}>
          <div className="flex flex-col gap-1">
            <label htmlFor="puzzle-new-title" className="text-sm font-semibold text-ink">
              Title
            </label>
            <input
              id="puzzle-new-title"
              type="text"
              maxLength={80}
              className="field"
              placeholder="Morning mystery…"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="puzzle-new-clue-a" className="text-sm font-semibold text-ink">
              First half (Clue A)
            </label>
            <textarea
              id="puzzle-new-clue-a"
              rows={2}
              className="field min-h-[72px]"
              placeholder="First part of the riddle…"
              value={newClueA}
              onChange={(e) => setNewClueA(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="puzzle-new-clue-b" className="text-sm font-semibold text-ink">
              Second half (Clue B)
            </label>
            <textarea
              id="puzzle-new-clue-b"
              rows={2}
              className="field min-h-[72px]"
              placeholder="Second part of the riddle…"
              value={newClueB}
              onChange={(e) => setNewClueB(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="puzzle-new-answer" className="text-sm font-semibold text-ink">
              Secret answer
            </label>
            <input
              id="puzzle-new-answer"
              type="text"
              maxLength={120}
              className="field"
              placeholder="Single word or short phrase…"
              value={newAnswer}
              onChange={(e) => setNewAnswer(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="puzzle-new-hint" className="text-sm font-semibold text-ink">
              Optional hint
            </label>
            <input
              id="puzzle-new-hint"
              type="text"
              maxLength={120}
              className="field"
              placeholder="A gentle nudge…"
              value={newHint}
              onChange={(e) => setNewHint(e.target.value)}
            />
          </div>

          {formError && (
            <p role="alert" className="text-sm font-semibold text-primary">
              {formError}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button type="button" className="btn-soft" onClick={() => setSheetOpen(false)}>
              Cancel
            </button>
            <button type="submit" disabled={busy} className="btn-primary">
              {busy ? 'Saving…' : 'Create puzzle'}
            </button>
          </div>
        </form>
      </Sheet>
    </div>
  )
}
