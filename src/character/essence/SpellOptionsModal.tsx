import { useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { Sparkles, X } from 'lucide-react'
import type { EssenceCharacterData, EssenceTechnique, EssenceSpell } from './EssenceTypes'

type SpellOption = {
  id: string
  kind: 'Technique' | 'Kido' | 'Hado'
  name: string
  action: string
  range: string
  damage: string
  details: string
  min: number
  max: number | null
  rawMin: number | string
  rawMax: number | string
  dc?: string
  essence?: string
}

type OptionState = { spent: number; secondary: number; mode: 'minor' | 'major' }

const firstNumber = (value: number | string): number | null => {
  const match = String(value).replace(/,/g, '').match(/\d+(?:\.\d+)?/)
  return match ? Number(match[0]) : null
}

const fmt = (value: number) => Number.isInteger(value) ? String(value) : value.toFixed(2).replace(/0+$/, '').replace(/\.$/, '')

function techniqueOption(technique: EssenceTechnique, index: number): SpellOption {
  return {
    id: `technique:${index}:${technique.Name}`,
    kind: 'Technique',
    name: technique.Name,
    action: technique.Action,
    range: technique.Range,
    damage: technique.Damage,
    details: technique.Details,
    min: firstNumber(technique.MinReiryoku) ?? 0,
    max: firstNumber(technique.MaxReiryoku),
    rawMin: technique.MinReiryoku,
    rawMax: technique.MaxReiryoku,
    dc: technique.DC,
  }
}

function spellOption(spell: EssenceSpell, index: number): SpellOption {
  return {
    id: `spell:${index}:${spell.Path}:${spell.Name}`,
    kind: spell.Path,
    name: spell.Name,
    action: 'Cast',
    range: spell.Range,
    damage: '',
    details: spell.Effect,
    min: firstNumber(spell.MinReiryoku) ?? 0,
    max: firstNumber(spell.MaxReiryoku),
    rawMin: spell.MinReiryoku,
    rawMax: spell.MaxReiryoku,
    dc: spell.ReiatsuDC,
    essence: spell.Essence,
  }
}

function dicePrediction(formula: string, spent: number): string[] {
  const expanded = formula
    .replace(/\[Rei invested\]/gi, fmt(spent))
    .replace(/\b(?:Reiryoku|Rei)\s+invested\b/gi, fmt(spent))
  const dynamicDie = /^1d(\d+(?:\.\d+)?)\s*([+-]\s*\d+(?:\.\d+)?)?$/i.exec(expanded.replace(/\s+/g, ''))
  if (dynamicDie) {
    const faces = Number(dynamicDie[1])
    const offset = Number(dynamicDie[2]?.replace(/\s+/g, '') ?? 0)
    return [`Formula: 1d${fmt(faces)}${offset ? `${offset >= 0 ? '+' : ''}${fmt(offset)}` : ''}`, `Range: ${fmt(1 + offset)}–${fmt(faces + offset)} damage`]
  }
  const fixed = /^(\d*)d(\d+)\s*(?:([+-])\s*(\d+(?:\.\d+)?))?$/i.exec(expanded.trim())
  if (fixed) {
    const count = Number(fixed[1] || 1)
    const faces = Number(fixed[2])
    const offset = Number(fixed[4] ?? 0) * (fixed[3] === '-' ? -1 : 1)
    return [`Formula: ${expanded.trim()}`, `Range: ${fmt(count + offset)}–${fmt(count * faces + offset)} damage`]
  }
  if (expanded !== formula) return [`Formula: ${expanded}`]
  return []
}

function predictionsFor(option: SpellOption, state: OptionState): string[] {
  const { spent, secondary, mode } = state
  const text = `${option.damage}\n${option.details}`
  const results = dicePrediction(option.damage, spent)

  if (/Rising Fire Strike/i.test(option.name)) {
    results.push(`Damage: 1d${fmt(spent)}+100${spent > 200 ? ' → true damage, -50' : ''}`)
    if (spent > 200) results.push('Impact: reduce target armour by 50.')
  }
  if (/Shrapnel Shot/i.test(option.name)) {
    const shots = Math.max(1, secondary)
    results.push(`Incoming-hit counter: ${shots}. Expanded shot roll: 1d${shots + 2}.`)
    results.push(`Extra shots cost: ${(Math.max(0, shots - 1) * 100).toLocaleString()} Reiryoku; set the hit count to the current gauge.`)
  }
  if (/Surprising Place/i.test(option.name)) {
    results.push(`Teleport: ${secondary} tiles requires ${Math.ceil(Math.max(0, secondary) / 5) * 1000} Surprise.`)
  }
  if (/Declaration of Doom/i.test(option.name)) {
    if (secondary >= 20000) results.push('20,000 Doom: death damage; beam bounces to 1d3 targets and adds +50 to the 1d200 loss.')
    else if (secondary >= 10000) results.push('10,000 Doom: death damage; lower 1d6 target slots by 1d200 even if no damage lands.')
    else if (secondary >= 5000) results.push('5,000 Doom: death damage on contact.')
    else results.push('Below 5,000 Doom: no listed death threshold reached.')
    results.push(`Reiryoku loss: ${Math.floor(secondary / 5000) * 500 > 0 ? Math.floor(secondary / 5000) * 500 : 0}`)
  }
  if (/Night-Sight/i.test(option.name)) {
    results.push(`Duration: 1d3 + 1 guaranteed turn per 50 Reiryoku over minimum (${Math.floor(Math.max(0, spent - option.min) / 50)} bonus turns).`)
    results.push('Cost: 100 Night per active turn.')
  }
  if (/Reiryoku invested\*2/i.test(text)) {
    results.push(`Damage: ${fmt(spent * 2)}`)
    if (/Hollow/i.test(text)) results.push(`Against Hollow: ${fmt(spent * 3)}`)
  }
  if (mode === 'minor' && /4\s*\*\s*Reiryoku invested/i.test(text)) results.push(`Minor heal: ${fmt(spent * 4)}`)
  if (mode === 'major' && /6\s*\*\s*Reiryoku invested/i.test(text)) results.push(`Major heal: ${fmt(spent * 6)}`)
  if (/armour by Reiryoku invested\/2/i.test(text)) results.push(`Armour reduction: ${fmt(spent / 2)}`)
  if (/strength DC to break/i.test(text)) results.push(`Break DC: ${15 + Math.floor(Math.max(0, spent - option.min) / 10)}`)
  if (/smoke.*3-5x3-5/i.test(text)) results.push('Smoke field: 3x3 to 5x5; non-melee attacks +5 to-hit DC; moving targets -2 movement.')
  if (/bypasses physical armour/i.test(text)) results.push('Armour: bypasses physical armour.')
  if (/Lowers defense.*-5/i.test(text)) results.push('Target Defense: -5 for 1 turn after damage.')
  if (/500 Reiryoku loss per level/i.test(text)) results.push('Each selected level also inflicts 500 Reiryoku loss.')

  return [...new Set(results)]
}

export default function SpellOptionsModal({ data, onClose }: { data: EssenceCharacterData; onClose: () => void }) {
  const options = useMemo(() => [
    ...data.Techniques.map(techniqueOption),
    ...data.Spells.map(spellOption),
  ], [data.Techniques, data.Spells])
  const [selectedId, setSelectedId] = useState(options[0]?.id ?? '')
  const [values, setValues] = useState<Record<string, OptionState>>({})
  const selected = options.find((option) => option.id === selectedId) ?? options[0]
  if (!selected) return null
  const state = values[selected.id] ?? { spent: selected.min, secondary: 0, mode: 'minor' }
  const update = (patch: Partial<OptionState>) => setValues((all) => ({ ...all, [selected.id]: { ...state, ...patch } }))
  const predictions = predictionsFor(selected, state)
  const needsSecondary = /Doom|Surprise|Shrapnel|Rising Fire|Night-Sight|tiles?|instances?|hits?|essence/i.test(`${selected.damage}\n${selected.details}`)
  const needsMode = /Kaido/i.test(selected.name) || /minor action.*major action|major action.*minor action/i.test(selected.details)

  return createPortal(<div className="dm-modal-backdrop dm-modal-backdrop-secondary" onClick={onClose}>
    <section className="dm-character-modal spell-options-modal" role="dialog" aria-modal="true" aria-labelledby="spell-options-title" onClick={(event) => event.stopPropagation()}>
      <header className="dm-modal-header">
        <div><p className="eyebrow">Techniques · Spells · Kido · Hado</p><h2 id="spell-options-title">Spell options</h2></div>
        <button type="button" className="modal-toggle" onClick={onClose} title="Close" aria-label="Close spell options"><X size={18} /></button>
      </header>
      <label className="spell-options-picker">Available option
        <select value={selected.id} onChange={(event) => setSelectedId(event.currentTarget.value)}>
          {(['Technique', 'Kido', 'Hado'] as const).map((kind) => <optgroup key={kind} label={kind}>
            {options.filter((option) => option.kind === kind).map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
          </optgroup>)}
        </select>
      </label>
      <article className="spell-option-detail">
        <div className="spell-option-heading">
          <div><strong>{selected.name}</strong><small>{selected.kind} · {selected.action} · {selected.range || 'Range not listed'}</small></div>
          <div className="spell-option-cost">{state.spent} Reiryoku{selected.essence ? ` · ${selected.essence}` : ''}</div>
        </div>
        <div className="essence-facts">
          <span>Cost <strong>{selected.rawMin}–{selected.rawMax}</strong></span>
          {selected.dc && <span>DC / requirement <strong>{selected.dc}</strong></span>}
          {selected.damage && <span>Damage field <strong>{selected.damage}</strong></span>}
        </div>
        <div className="spell-option-inputs">
          <label>Reiryoku invested
            <input type="number" min={selected.min} max={selected.max ?? undefined} step="1" value={state.spent} onChange={(event) => update({ spent: Math.max(selected.min, selected.max === null ? event.currentTarget.valueAsNumber || 0 : Math.min(selected.max, event.currentTarget.valueAsNumber || 0)) })} />
          </label>
          {needsSecondary && <label>Secondary amount / distance / count
            <input type="number" min="0" step="1" value={state.secondary} onChange={(event) => update({ secondary: Math.max(0, event.currentTarget.valueAsNumber || 0) })} />
          </label>}
          {needsMode && <label>Action mode
            <select value={state.mode} onChange={(event) => update({ mode: event.currentTarget.value as OptionState['mode'] })}>
              <option value="minor">Minor action</option><option value="major">Major action</option>
            </select>
          </label>}
        </div>
        <section className="spell-option-prediction" aria-label="Predicted result">
          <h3><Sparkles size={15} aria-hidden="true" /> Predicted result</h3>
          {predictions.length > 0 ? predictions.map((prediction) => <p key={prediction}>{prediction}</p>) : <p>No fixed numeric result could be inferred; use the full rule below and the entered cost.</p>}
        </section>
        <details className="essence-detail" open>
          <summary>Full rule</summary>
          <p>{selected.details}</p>
        </details>
      </article>
    </section>
  </div>, document.body)
}
