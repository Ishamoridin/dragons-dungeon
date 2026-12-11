import { useEffect, useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, ClipboardCheck, X } from 'lucide-react'
import type { SheetChange } from './EssenceChanges'
import {
  assignDevelopmentTargets,
  developmentSetCount,
  parseDevelopmentRollResults,
  roll20DevelopmentCommand,
  type GymDevelopmentTarget,
} from './GymDevelopment'

type DevelopmentSet = {
  Id: string
  TargetCount: number
  Gain: number
  AssignedTargets?: string[]
}

type Props = {
  visible: boolean
  targets: GymDevelopmentTarget[]
  favorites: GymDevelopmentTarget[]
  onMoveFavorite: (key: string, direction: -1 | 1) => void
  onRemoveFavorite: (key: string) => void
  onApplyChanges?: (changes: SheetChange[]) => Promise<boolean>
}

export default function GymDevelopmentRolls({
  visible,
  targets,
  favorites,
  onMoveFavorite,
  onRemoveFavorite,
  onApplyChanges,
}: Props) {
  const [damage, setDamage] = useState(0)
  const [targetResults, setTargetResults] = useState('')
  const [gainResults, setGainResults] = useState('')
  const [sets, setSets] = useState<DevelopmentSet[]>([])
  const [manualChoices, setManualChoices] = useState<Record<string, string[]>>({})
  const [favoriteOffset, setFavoriteOffset] = useState(0)
  const [copyState, setCopyState] = useState<'target' | 'gain' | ''>('')
  const [applying, setApplying] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const triggerCount = developmentSetCount(damage)
  const targetCommand = useMemo(() => roll20DevelopmentCommand('target-count', 5, triggerCount), [triggerCount])
  const gainCommand = useMemo(() => roll20DevelopmentCommand('development-gain', 30, triggerCount), [triggerCount])
  const targetsByKey = new Map(targets.map((target) => [target.Key, target]))
  const favoriteSignature = favorites.map((target) => target.Key).join('|')

  useEffect(() => {
    setFavoriteOffset(0)
  }, [favoriteSignature])

  const copyCommand = async (command: string, kind: 'target' | 'gain') => {
    try {
      await navigator.clipboard.writeText(command)
      setCopyState(kind)
      setError('')
      setStatus(`Copied the ${kind === 'target' ? '1d5 target-count' : '1d30 development-gain'} Roll20 syntax.`)
    } catch {
      setCopyState('')
      setError('Could not copy to the clipboard. Select and copy the Roll20 syntax directly.')
    }
    window.setTimeout(() => setCopyState(''), 1500)
  }

  const loadResults = () => {
    if (triggerCount < 1) {
      setError('Enter at least 100 Willpower damage to generate a development set.')
      return
    }
    try {
      const targetCounts = parseDevelopmentRollResults(targetResults, 5, triggerCount)
      const gains = parseDevelopmentRollResults(gainResults, 30, triggerCount)
      setSets(targetCounts.map((count, index) => ({
        Id: crypto.randomUUID(),
        TargetCount: count,
        Gain: gains[index],
      })))
      setManualChoices({})
      setFavoriteOffset(0)
      setError('')
      setStatus(`Loaded ${triggerCount} sets. Each set applies its 1d30 result to the number of unique developments rolled on 1d5.`)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to read the pasted Roll20 results.')
    }
  }

  const clearBatch = () => {
    const pendingCount = sets.filter((set) => !set.AssignedTargets).length
    if (pendingCount > 0 && !window.confirm(`Discard ${pendingCount} unspent development set${pendingCount === 1 ? '' : 's'}?`)) return
    setDamage(0)
    setTargetResults('')
    setGainResults('')
    setSets([])
    setManualChoices({})
    setFavoriteOffset(0)
    setError('')
    setStatus('')
  }

  const changesFor = (set: DevelopmentSet, targetKeys: string[]): SheetChange[] | null => {
    if (targetKeys.length !== set.TargetCount || new Set(targetKeys).size !== targetKeys.length) return null
    const selected = targetKeys.map((key) => targetsByKey.get(key))
    const validTargets = selected.filter((target): target is GymDevelopmentTarget => target !== undefined)
    if (validTargets.length !== selected.length) return null
    return validTargets.map((target) => ({
      kind: target.Kind,
      id: target.Id,
      name: target.Name,
      amount: set.Gain,
      purpose: 'Gym Partial Resero development gain',
    }))
  }

  const applySet = async (set: DevelopmentSet, targetKeys: string[]) => {
    const changes = changesFor(set, targetKeys)
    if (!changes || !onApplyChanges) {
      setError('Choose a different development for each target, then try again.')
      return false
    }
    setApplying(true)
    setError('')
    try {
      const saved = await onApplyChanges(changes)
      if (!saved) {
        setError('The development gains could not be saved; the set remains unspent.')
        return false
      }
      setSets((current) => current.map((item) => item.Id === set.Id ? { ...item, AssignedTargets: targetKeys } : item))
      setStatus(`Spent this set: +${set.Gain} development on ${targetKeys.map((key) => targetsByKey.get(key)?.Name ?? key).join(', ')}.`)
      return true
    } catch {
      setError('The development gains could not be saved; the set remains unspent.')
      return false
    } finally {
      setApplying(false)
    }
  }

  const autoAssignPending = async () => {
    const pending = sets.filter((set) => !set.AssignedTargets)
    if (pending.length === 0 || !onApplyChanges) return

    let nextFavoriteOffset = favoriteOffset
    const assignments: { set: DevelopmentSet; keys: string[] }[] = []
    for (const set of pending) {
      const result = assignDevelopmentTargets(
        set.TargetCount,
        favorites.map((target) => target.Key),
        targets.map((target) => target.Key),
        nextFavoriteOffset,
      )
      if (result.targets.length !== set.TargetCount) {
        setError('There are not enough distinct Development types to assign every target in this set.')
        return
      }
      assignments.push({ set, keys: result.targets })
      nextFavoriteOffset = result.nextFavoriteOffset
    }

    const changes: SheetChange[] = []
    for (const { set, keys } of assignments) {
      const batch = changesFor(set, keys)
      if (!batch) {
        setError('One or more auto-assigned targets are no longer available.')
        return
      }
      changes.push(...batch)
    }
    if (changes.length === 0) return
    setApplying(true)
    setError('')
    try {
      const saved = await onApplyChanges(changes)
      if (!saved) {
        setError('The development gains could not be saved; no sets were marked spent.')
        return
      }
      const byId = new Map(assignments.map(({ set, keys }) => [set.Id, keys]))
      setSets((current) => current.map((set) => byId.has(set.Id) ? { ...set, AssignedTargets: byId.get(set.Id) } : set))
      setFavoriteOffset(nextFavoriteOffset)
      setStatus(`Auto-assigned ${assignments.length} sets across ${changes.length} Development gains.`)
    } catch {
      setError('The development gains could not be saved; no sets were marked spent.')
    } finally {
      setApplying(false)
    }
  }

  const setManualChoice = (set: DevelopmentSet, index: number, key: string) => {
    setManualChoices((current) => {
      const choices = [...(current[set.Id] ?? Array.from({ length: set.TargetCount }, () => ''))]
      choices[index] = key
      return { ...current, [set.Id]: choices }
    })
  }

  return (
    <section className="essence-panel gym-development-tracker" hidden={!visible} aria-labelledby="gym-development-title">
      <header>
        <div>
          <p className="eyebrow">Snowball - Overrun · Partial Resero</p>
          <h2 id="gym-development-title">Gym Partial Resero Development</h2>
        </div>
      </header>
      <p className="essence-note">For every 100 Willpower damage inflicted, roll 1d5 for the number of unique developments and 1d30 for the fixed gain each receives. A development can be selected once per set, for up to {triggerCount} gains in this batch.</p>

      <label className="gym-development-damage">
        <span>Willpower damage inflicted</span>
        <input
          type="number"
          min="0"
          step="100"
          value={damage}
          disabled={sets.length > 0}
          onChange={(event) => {
            const value = event.currentTarget.valueAsNumber
            setDamage(Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0)
          }}
        />
        <small>{triggerCount} set{triggerCount === 1 ? '' : 's'} of rolls</small>
      </label>

      {favorites.length > 0
        ? <div className="gym-development-favorites">
          <strong>Auto-assign priority</strong>
          <ol>{favorites.map((favorite, index) => <li key={favorite.Key}>
            <span>{favorite.Name}</span>
            <div>
              <button type="button" className="gym-development-icon-button" disabled={index === 0} title={`Move ${favorite.Name} earlier`} aria-label={`Move ${favorite.Name} earlier`} onClick={() => onMoveFavorite(favorite.Key, -1)}><ArrowUp size={14} /></button>
              <button type="button" className="gym-development-icon-button" disabled={index === favorites.length - 1} title={`Move ${favorite.Name} later`} aria-label={`Move ${favorite.Name} later`} onClick={() => onMoveFavorite(favorite.Key, 1)}><ArrowDown size={14} /></button>
              <button type="button" className="gym-development-icon-button" title={`Remove ${favorite.Name} from favourites`} aria-label={`Remove ${favorite.Name} from favourites`} onClick={() => onRemoveFavorite(favorite.Key)}><X size={14} /></button>
            </div>
          </li>)}</ol>
          <small>Sets cycle through favourites in this order; when a set needs more targets than you favourited, the remaining unique developments are chosen at random.</small>
        </div>
        : <p className="essence-note">Star Development entries below to prioritize them; if none are selected, all targets are chosen at random.</p>}

      <div className="gym-development-rolls">
        <div className="gym-development-roll">
          <label htmlFor="gym-target-roll-command">Target-count rolls (1d5)</label>
          <small>{triggerCount} roll{triggerCount === 1 ? '' : 's'}</small>
          <textarea id="gym-target-roll-command" value={targetCommand} readOnly rows={2} aria-label="Roll20 syntax for target-count rolls" />
          <button type="button" disabled={!targetCommand} onClick={() => void copyCommand(targetCommand, 'target')}>
            {copyState === 'target' ? <><ClipboardCheck size={14} /> Copied</> : 'Copy Roll20 syntax'}
          </button>
        </div>
        <div className="gym-development-roll">
          <label htmlFor="gym-gain-roll-command">Development-gain rolls (1d30)</label>
          <small>{triggerCount} roll{triggerCount === 1 ? '' : 's'}</small>
          <textarea id="gym-gain-roll-command" value={gainCommand} readOnly rows={2} aria-label="Roll20 syntax for development-gain rolls" />
          <button type="button" disabled={!gainCommand} onClick={() => void copyCommand(gainCommand, 'gain')}>
            {copyState === 'gain' ? <><ClipboardCheck size={14} /> Copied</> : 'Copy Roll20 syntax'}
          </button>
        </div>
      </div>

      <div className="gym-development-paste">
        <label>
          Paste the 1d5 results
          <textarea value={targetResults} disabled={sets.length > 0} rows={2} placeholder="Paste the target-count results from Roll20" onChange={(event) => setTargetResults(event.currentTarget.value)} />
        </label>
        <label>
          Paste the 1d30 results
          <textarea value={gainResults} disabled={sets.length > 0} rows={2} placeholder="Paste the development-gain results from Roll20" onChange={(event) => setGainResults(event.currentTarget.value)} />
        </label>
      </div>
      <div className="gym-development-actions">
        <button type="button" disabled={triggerCount < 1 || sets.length > 0} onClick={loadResults}>Load roll results as tokens</button>
        {sets.length > 0 && <button type="button" disabled={applying} onClick={clearBatch}>Start a new damage batch</button>}
        {sets.some((set) => !set.AssignedTargets) && <button type="button" disabled={applying || !onApplyChanges} onClick={() => void autoAssignPending()}>Auto-assign pending sets</button>}
      </div>

      {sets.length > 0 && <div className="gym-development-sets">
        <h3>Development tokens</h3>
        <p className="essence-note">Each token is one set: its 1d5 is the number of distinct targets, and its 1d30 is added to each target.</p>
        {sets.map((set, setIndex) => {
          const choices = manualChoices[set.Id] ?? Array.from({ length: set.TargetCount }, () => '')
          const assignedNames = set.AssignedTargets?.map((key) => targetsByKey.get(key)?.Name ?? key) ?? []
          return <article className="gym-development-set" key={set.Id}>
            <strong>Set {setIndex + 1}: {set.TargetCount} unique target{set.TargetCount === 1 ? '' : 's'} · +{set.Gain} each</strong>
            {set.AssignedTargets
              ? <small role="status">Spent on {assignedNames.join(', ')}</small>
              : <>
                <div className="gym-development-manual-targets">
                  {choices.map((choice, choiceIndex) => {
                    const usedByOtherChoice = choices.filter((_, index) => index !== choiceIndex)
                    return <label key={choiceIndex}>
                      Target {choiceIndex + 1}
                      <select value={choice} disabled={!onApplyChanges || applying} onChange={(event) => setManualChoice(set, choiceIndex, event.currentTarget.value)}>
                        <option value="">Choose a Development</option>
                        {targets.filter((target) => !usedByOtherChoice.includes(target.Key)).map((target) => <option key={target.Key} value={target.Key}>{target.Name}</option>)}
                      </select>
                    </label>
                  })}
                </div>
                <button type="button" disabled={applying || !onApplyChanges || choices.some((choice) => !choice)} onClick={() => void applySet(set, choices)}>Spend this set</button>
              </>}
          </article>
        })}
      </div>}

      {error && <p className="gym-development-error" role="alert">{error}</p>}
      {status && !error && <p className="essence-note" role="status">{status}</p>}
    </section>
  )
}
