import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Backpack, Dumbbell, NotebookPen, RotateCcw, Save, Sparkles, Star, Swords, TrendingUp, UserRound, type LucideIcon } from 'lucide-react'
import PortraitControl from '../PortraitControl'
import type { Portrait } from '../Portrait'
import {
  ATTRIBUTE_GROUPS,
  ESSENCE_ATTRIBUTES,
  ESSENCE_RULES,
  ESSENCE_SKILLS,
  computeEssenceStats,
  currentEssenceResources,
  isGymCharacter,
  skillCap,
  spiritWeaponLabel,
  spiritWeaponTitle,
  toParagraphs,
  damageLabel,
  type EssenceDerived,
  type ReseroStage,
  type AttributeGroupId,
} from './EssenceSystem'
import type { EssenceCharacterData, EssenceTechnique } from './EssenceTypes'
import { collateTempering, isTempering, temperingSource } from './EssenceTempering'
import { bucketFor, isUsesKind, validateDevelopmentRequest, validateSheetChange, type DevelopmentRequest, type EssenceChange, type SheetChange, type SheetRole, type StepKind } from './EssenceChanges'
import { addDevelopmentType, getDevelopmentTypes } from '../CharacterSheetDatabase'
import { getScreen, rememberScreen } from '../ScreenState'
import { SheetArt, SheetEmblem, type ArtKind } from './SheetArt'
import GymDevelopmentRolls from './GymDevelopmentRolls'
import type { GymDevelopmentTarget } from './GymDevelopment'
import { ArmourPanel, InjuriesPanel, InventoryPanel } from './EssenceInventory'
import EssenceTree from './EssenceTree'
import { rollModifiersFor, sheetRuleModifiers, type RollTarget } from './SheetMechanics'
import { EssenceCombatModule, clampCurrent, type CombatState, type CurrentValues, type ResourceKey } from './EssenceCombat'
import AbilityTrackers from './AbilityTrackers'
import RollButton from './RollButton'
import { d20Roll, toRoll } from './Roll20'
import D20Button from '../dice/D20Button'
import DiceRollerModal from '../dice/DiceRollerModal'

const fmt = (value: number): string => Number.isInteger(value) ? String(value) : value.toFixed(2).replace(/0$/, '')
const signed = (value: number): string => (value > 0 ? `+${fmt(value)}` : fmt(value))

export const METAPHYSICAL_LABELS: Record<string, string> = {
  reiatsuManipulation: 'Reiatsu Manipulation',
  spiritWeapon: 'Spirit Weapon',
  reishiManipulation: 'Reishi Manipulation',
  kido: 'Kido',
  hado: 'Hado',
  essenceHarvesting: 'Essence Harvesting',
  essenceCasting: 'Essence Casting',
  essenceCultivation: 'Essence Cultivation',
}

export const STAT_LABELS: Record<string, string> = {
  reducedToZeroHP: 'Reduced to 0 HP',
  tookOverTenPercent: 'Took over 10% HP in damage',
  tookNoDamage: 'Took no damage',
  dodged: 'Successfully dodged',
  defended: 'Successfully defended',
}

const developmentTargetKey = (kind: StepKind, id: string) => `${kind}:${id}`

function storedDevelopmentFavorites(key: string): string[] {
  return (getScreen<string>(key) ?? '').split(',').filter(Boolean)
}

const tagName = (tag: string) => ESSENCE_ATTRIBUTES.find((attribute) => attribute.Tag === tag)?.Name ?? tag

// Bars read-only unless onChange is supplied; an unset current value means full.
function Bars({
  stats,
  current = {},
  onChange,
}: {
  stats: EssenceDerived
  current?: CurrentValues
  onChange?: (key: ResourceKey, value: number) => void
}) {
  const [adjustBy, setAdjustBy] = useState<Partial<Record<ResourceKey, number>>>({ hp: 10, reiryoku: 25, willpower: 10 })
  const bars: { key: ResourceKey; name: string; max: number; color: string }[] = [
    { key: 'hp', name: 'HP', max: stats.maxHP, color: 'health' },
    { key: 'reiryoku', name: 'Reiryoku', max: stats.maxReiryoku, color: 'mana' },
    { key: 'willpower', name: 'Willpower', max: stats.maxWillpower, color: 'stamina' },
  ]
  return (
    <div className="mini-sheet-resources">
      {bars.map((bar) => {
        const value = clampCurrent(current[bar.key], bar.max)
        const adjustAmount = adjustBy[bar.key] ?? 10
        return (
          <div className={`resource-row ${bar.color}`} key={bar.name}>
            <div className="resource-label">
              <span>{bar.name}</span>
              {onChange ? (
                <span className="resource-edit">
                  <input
                    type="number"
                    min={0}
                    max={bar.max}
                    step={1}
                    value={value}
                    aria-label={`Current ${bar.name}`}
                    onChange={(event) => {
                      const next = event.currentTarget.valueAsNumber
                      if (!Number.isNaN(next)) {
                        onChange(bar.key, clampCurrent(next, bar.max))
                      }
                    }}
                  />
                  <strong>/ {bar.max}</strong>
                  <span className="resource-adjust" aria-label={`${bar.name} quick adjust`}>
                    <button
                      type="button"
                      className="resource-adjust-button"
                      aria-label={`Subtract ${adjustAmount} from ${bar.name}`}
                      onClick={() => onChange(bar.key, clampCurrent(value - adjustAmount, bar.max))}
                    >
                      −
                    </button>
                    <input
                      type="number"
                      min={0}
                      step={1}
                      value={adjustAmount}
                      aria-label={`Adjust amount for ${bar.name}`}
                      onChange={(event) => {
                        const next = event.currentTarget.valueAsNumber
                        if (!Number.isNaN(next)) {
                          setAdjustBy((values) => ({ ...values, [bar.key]: next }))
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="resource-adjust-button"
                      aria-label={`Add ${adjustAmount} to ${bar.name}`}
                      onClick={() => onChange(bar.key, clampCurrent(value + adjustAmount, bar.max))}
                    >
                      +
                    </button>
                  </span>
                </span>
              ) : (
                <strong>{value === bar.max ? fmt(bar.max) : `${fmt(value)} / ${fmt(bar.max)}`}</strong>
              )}
            </div>
            <div className="resource-track" role="progressbar" aria-label={bar.name} aria-valuemin={0} aria-valuemax={bar.max} aria-valuenow={value}>
              <span className="resource-fill" style={{ width: `${bar.max > 0 ? (value / bar.max) * 100 : 0}%` }} />
            </div>
          </div>
        )
      })}
    </div>
  )
}

function GroupDistribution({ label, kind, values }: {
  label: string
  kind: 'attributes' | 'skills'
  values: Record<string, number>
}) {
  const definitions = kind === 'attributes' ? ESSENCE_ATTRIBUTES : ESSENCE_SKILLS
  const [openGroup, setOpenGroup] = useState<AttributeGroupId | null>(null)
  const groups = ATTRIBUTE_GROUPS.map((group) => ({
    ...group,
    total: definitions.filter((definition) => definition.Group === group.Id)
      .reduce((sum, definition) => sum + Math.max(0, values[definition.Id] ?? 0), 0),
  }))
  const total = groups.reduce((sum, group) => sum + group.total, 0)
  const open = groups.find((group) => group.Id === openGroup) ?? null
  return (
    <section className="essence-distribution" aria-label={`${label} distribution`}>
      <div className="essence-distribution-heading"><h3>{label}</h3><span>{fmt(total)}</span></div>
      {/* Each segment opens the list of that group's entries; the whole bar still reads as one figure to screen readers. */}
      <div className="essence-distribution-track" role="group" aria-label={`${label}: ${groups.map((group) => `${group.Label} ${fmt(group.total)}`).join(', ')}`}>
        {groups.map((group) => (
          <button type="button" key={group.Id} className={`essence-group-${group.Id}`} style={{ width: `${total ? group.total / total * 100 : 0}%` }}
            title={`${group.Label}: ${fmt(group.total)} (${total ? (group.total / total * 100).toFixed(1) : 0}%) · click to list`}
            aria-label={`${group.Label} ${label.toLowerCase()}: ${fmt(group.total)}. Open list.`}
            onClick={() => setOpenGroup(group.Id)} />
        ))}
      </div>
      <div className="essence-distribution-legend">
        {groups.map((group) => (
          <button type="button" key={group.Id} className="essence-distribution-legend-item" onClick={() => setOpenGroup(group.Id)}>
            <span className={`essence-group-swatch essence-group-${group.Id}`} aria-hidden="true" /><span>{group.Label}</span><strong>{fmt(group.total)}</strong>
          </button>
        ))}
      </div>
      {open && (
        <div className="dm-modal-backdrop dm-modal-backdrop-secondary" onClick={() => setOpenGroup(null)}>
          <section className="dm-character-modal" role="dialog" aria-modal="true" aria-labelledby="group-list-title" onClick={(event) => event.stopPropagation()}>
            <header className="dm-modal-header">
              <div>
                <p className="eyebrow">{label} · {fmt(open.total)} of {fmt(total)}</p>
                <h2 id="group-list-title">{open.Label} {label.toLowerCase()}</h2>
              </div>
              <button type="button" className="modal-toggle" onClick={() => setOpenGroup(null)}>Close</button>
            </header>
            <div className="essence-skill-list">
              {kind === 'attributes'
                ? ESSENCE_ATTRIBUTES.filter((attribute) => attribute.Group === open.Id).map((attribute) => (
                  <div className="essence-skill-row essence-group-list-row" key={attribute.Id}>
                    <strong>{attribute.Name}</strong>
                    <small>{attribute.Tag.toUpperCase()}</small>
                    <span>{fmt(values[attribute.Id] ?? 0)}</span>
                    <small>{attribute.Description}</small>
                  </div>
                ))
                : ESSENCE_SKILLS.filter((skill) => skill.Group === open.Id).map((skill) => (
                  <div className="essence-skill-row essence-group-list-row" key={skill.Id}>
                    <strong>{skill.Name}</strong>
                    <small>{skill.Governors.map(tagName).join(' / ')}</small>
                    <span>{fmt(values[skill.Id] ?? 0)}</span>
                    <small>Governed by {skill.Governors.map(tagName).join(' and ')}</small>
                  </div>
                ))}
            </div>
          </section>
        </div>
      )}
    </section>
  )
}

function TemporaryResourceRow({ label, color, current, maximum, disabled, onSave }: {
  label: string
  color: string
  current: number
  maximum: number
  disabled: boolean
  onSave: (current: number, maximum: number) => Promise<void>
}) {
  const [currentText, setCurrentText] = useState(String(current))
  const [maxText, setMaxText] = useState(String(maximum))
  const [error, setError] = useState('')
  useEffect(() => { setCurrentText(String(current)); setMaxText(String(maximum)) }, [current, maximum])
  const dirty = currentText !== String(current) || maxText !== String(maximum)
  return (
    <form className={`resource-row ${color} temporary-resource-row`} onSubmit={(event) => {
      event.preventDefault()
      const nextMax = Number(maxText)
      const nextCurrent = Number(currentText)
      if (!currentText.trim() || !maxText.trim() || !Number.isFinite(nextMax) || !Number.isFinite(nextCurrent) || nextMax < 0 || nextCurrent < 0) { setError('Enter non-negative values.'); return }
      setError('')
      void onSave(Math.min(nextCurrent, nextMax), nextMax).catch((failure) => setError(failure instanceof Error ? failure.message : 'Unable to save temporary values.'))
    }}>
      <div className="resource-label"><span>{label}</span></div>
      <div className="temporary-resource-inputs">
        <input type="number" required min={0} step={1} aria-label={`Current ${label}`} value={currentText} disabled={disabled} onChange={(event) => setCurrentText(event.currentTarget.value)} />
        <span aria-hidden="true">/</span>
        <input type="number" required min={0} step={1} aria-label={`Max ${label}`} value={maxText} disabled={disabled} onChange={(event) => setMaxText(event.currentTarget.value)} />
        <button type="submit" disabled={disabled || !dirty} title={`Apply temporary ${label} values`} aria-label={`Apply temporary ${label} values`}><Save size={15} /></button>
      </div>
      <div className="resource-track" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={maximum} aria-valuenow={current}>
        <span className="resource-fill" style={{ width: `${maximum > 0 ? current / maximum * 100 : 0}%` }} />
      </div>
      {error && <small role="alert">{error}</small>}
    </form>
  )
}

export function EssenceMiniSheet({ data, name, onEdit }: { data: EssenceCharacterData; name: string; onEdit?: (mutate: (draft: EssenceCharacterData) => void) => Promise<void> }) {
  const stats = computeEssenceStats(data)
  const current = currentEssenceResources(data, stats)
  const [resourceBusy, setResourceBusy] = useState(false)
  const [resourceError, setResourceError] = useState('')
  const editResources = async (mutate: (draft: EssenceCharacterData) => void) => {
    setResourceBusy(true)
    try { await onEdit?.(mutate) } finally { setResourceBusy(false) }
  }
  const derived = [
    ['Defense', stats.defense],
    ['Dodge', stats.dodge],
    ['Armour', stats.armour],
    ['Ranged', stats.ranged],
    ['Weaponry', stats.weaponry],
    ['Brawl', stats.brawl],
    ['Initiative', stats.initiative],
    ['Reiatsu-Mod', stats.reiatsuModifier],
    ['Reishi-Mod', stats.reishiModifier],
  ] as const

  return (
    <section className="mini-sheet essence-mini-sheet" aria-label={`${name} summary`}>
      {onEdit ? <div className="mini-sheet-resources">
        {([
          { key: 'hp', label: 'HP', maximum: stats.maxHP, color: 'health' },
          { key: 'reiryoku', label: 'Reiryoku', maximum: stats.maxReiryoku, color: 'mana' },
          { key: 'willpower', label: 'Willpower', maximum: stats.maxWillpower, color: 'stamina' },
        ] as const).map((pool) => <TemporaryResourceRow key={pool.key} label={pool.label} color={pool.color} current={current[pool.key]} maximum={pool.maximum} disabled={resourceBusy} onSave={(value, maximum) => editResources((draft) => {
          draft.TemporaryResources = { ...draft.TemporaryResources, [pool.key]: { Current: value, Max: maximum } }
        })} />)}
        {data.TemporaryResources && <button type="button" className="temporary-resource-reset" disabled={resourceBusy} onClick={() => {
          setResourceError('')
          void editResources((draft) => { delete draft.TemporaryResources }).catch((failure) => setResourceError(failure instanceof Error ? failure.message : 'Reset failed.'))
        }}><RotateCcw size={14} />Reset temporary values</button>}
        {resourceError && <small role="alert">{resourceError}</small>}
      </div> : <Bars stats={stats} current={current} />}
      <div className="essence-distributions">
        <GroupDistribution label="Attributes" kind="attributes" values={stats.attributes} />
        <GroupDistribution label="Skills" kind="skills" values={stats.skills} />
      </div>
      <section className="essence-mini-combat" aria-label="Combat statistics">
        <h3>Combat</h3>
        <div className="mini-sheet-attributes">
          {derived.map(([label, value]) => label === 'Initiative'
            ? <div key={label}><span>{label}</span><strong>{fmt(value)}</strong></div>
            : <RollButton key={label} roll={d20Roll(name, label, value)} className="essence-combat-roll" attemptRoll>
                <span>{label}</span><strong>{fmt(value)}</strong>
              </RollButton>)}
        </div>
      </section>
    </section>
  )
}

type PendingChange = { kind: StepKind; id: string; name: string; direction: 1 | -1 }

// A section title that opens and closes its panel.
function PanelTitle({ expanded, onToggle, children }: { expanded: boolean; onToggle: () => void; children: ReactNode; 'data-collapsed'?: true }) {
  return (
    <button type="button" className="panel-title-toggle" aria-expanded={expanded} onClick={onToggle}>
      {children}
      <span className="panel-title-chevron" aria-hidden="true">{expanded ? '▾' : '▸'}</span>
    </button>
  )
}

// Players only ever see the plus; the DM also gets a minus to correct values.
function Stepper({
  value,
  label,
  onOpen,
  showDecrease = false,
  canIncrease = true,
  increaseHint,
}: {
  value: number
  label: string
  onOpen?: (direction: 1 | -1) => void
  showDecrease?: boolean
  canIncrease?: boolean
  increaseHint?: string
}) {
  if (!onOpen) {
    return <span>{value}</span>
  }
  return (
    <span className="stepper">
      {showDecrease && <button type="button" aria-label={`Decrease ${label}`} disabled={value <= 0} onClick={() => onOpen(-1)}>−</button>}
      <span className="stepper-value">{value}</span>
      <button type="button" aria-label={`Increase ${label}`} disabled={!canIncrease} title={canIncrease ? undefined : increaseHint} onClick={() => onOpen(1)}>+</button>
    </span>
  )
}

function ChangeDialog({
  data,
  role,
  pending,
  onCancel,
  onConfirm,
}: {
  data: EssenceCharacterData
  role: SheetRole
  pending: PendingChange
  onCancel: () => void
  onConfirm: (change: SheetChange) => void
}) {
  const [amount, setAmount] = useState<number>(pending.direction)
  const [purpose, setPurpose] = useState('')
  const [error, setError] = useState('')
  const uses = isUsesKind(pending.kind)
  const before = bucketFor(data, pending.kind)[pending.id] ?? 0
  const available = computeEssenceStats(data).points.available
  const isPlayer = role === 'player'
  const change: SheetChange = { kind: pending.kind, id: pending.id, name: pending.name, amount, purpose }

  const title = !isPlayer
    ? `Adjust ${pending.name}${uses ? ' uses' : ''}`
    : uses ? `Log development: ${pending.name}` : `Spend Universal Skill Points: ${pending.name}`

  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const problem = validateSheetChange(data, change, role)
    if (problem) {
      setError(problem)
      return
    }
    onConfirm(change)
  }

  return (
    <div className="dm-modal-backdrop dm-modal-backdrop-secondary" onClick={onCancel}>
      <form className="dm-character-modal change-dialog" role="dialog" aria-modal="true" aria-labelledby="change-dialog-title" onClick={(event) => event.stopPropagation()} onSubmit={submit}>
        <h2 id="change-dialog-title">{title}</h2>
        <p className="essence-note">Currently {before}{isPlayer && !uses ? ` · ${available} Universal Skill Points available` : ''}</p>
        <label className="dm-field-label">{uses ? 'Development gained' : isPlayer ? 'Points to spend' : 'Change by'}
          <input
            type="number"
            step={1}
            min={isPlayer ? 1 : undefined}
            max={isPlayer && !uses ? available : undefined}
            value={amount}
            autoFocus
            onChange={(event) => {
              const value = event.currentTarget.valueAsNumber
              setAmount(Number.isNaN(value) ? 0 : value)
              setError('')
            }}
          />
        </label>
        {isPlayer && uses && (
          <label className="dm-field-label">What was this development for?
            <textarea
              rows={3}
              value={purpose}
              required
              onChange={(event) => {
                const value = event.currentTarget.value
                setPurpose(value)
                setError('')
              }}
            />
          </label>
        )}
        {isPlayer && !uses && (
          <p>Spend {amount || 0} of {available} Universal Skill Points to raise {pending.name} from {before} to {before + (amount || 0)}? This cannot be undone.</p>
        )}
        {error && <p className="schedule-error" role="alert">{error}</p>}
        <div className="change-dialog-actions">
          <button type="button" onClick={onCancel}>Cancel</button>
          <button type="submit" className="dm-primary-action">{isPlayer ? (uses ? 'Log development' : 'Confirm and spend') : 'Apply'}</button>
        </div>
      </form>
    </div>
  )
}

const NEW_TYPE = '__new__'

function DevelopmentDialog({
  campaignName,
  onCancel,
  onSubmit,
}: {
  campaignName: string
  onCancel: () => void
  onSubmit: (request: DevelopmentRequest) => void
}) {
  const types = getDevelopmentTypes(campaignName)
  const [amountText, setAmountText] = useState('1')
  const [typeChoice, setTypeChoice] = useState(types[0] ?? NEW_TYPE)
  const [newType, setNewType] = useState('')
  const [description, setDescription] = useState('')
  const [error, setError] = useState('')

  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const type = typeChoice === NEW_TYPE ? newType.trim() : typeChoice
    const request: DevelopmentRequest = { type, amountText, description }
    const problem = validateDevelopmentRequest(request)
    if (problem) {
      setError(problem)
      return
    }
    // A new type joins the campaign's list so everyone can pick it afterwards.
    onSubmit({ ...request, type: typeChoice === NEW_TYPE ? addDevelopmentType(campaignName, type) : type })
  }

  return (
    <div className="dm-modal-backdrop dm-modal-backdrop-secondary" onClick={onCancel}>
      <form className="dm-character-modal change-dialog" role="dialog" aria-modal="true" aria-labelledby="development-dialog-title" onClick={(event) => event.stopPropagation()} onSubmit={submit}>
        <h2 id="development-dialog-title">Development</h2>
        <label className="dm-field-label">Amount to spend (X for as much as needed)
          <input
            type="text"
            inputMode="numeric"
            value={amountText}
            autoFocus
            onChange={(event) => {
              const value = event.currentTarget.value
              setAmountText(value)
              setError('')
            }}
          />
        </label>
        <label className="dm-field-label">Type
          <select
            value={typeChoice}
            onChange={(event) => {
              const value = event.currentTarget.value
              setTypeChoice(value)
              setError('')
            }}
          >
            {types.map((type) => <option key={type} value={type}>{type}</option>)}
            <option value={NEW_TYPE}>New…</option>
          </select>
        </label>
        {typeChoice === NEW_TYPE && (
          <label className="dm-field-label">New type name
            <input
              value={newType}
              maxLength={40}
              onChange={(event) => {
                const value = event.currentTarget.value
                setNewType(value)
                setError('')
              }}
            />
          </label>
        )}
        <label className="dm-field-label">Description (optional)
          <textarea
            rows={3}
            value={description}
            onChange={(event) => {
              const value = event.currentTarget.value
              setDescription(value)
            }}
          />
        </label>
        {error && <p className="schedule-error" role="alert">{error}</p>}
        <div className="change-dialog-actions">
          <button type="button" onClick={onCancel}>Cancel</button>
          <button type="submit" className="dm-primary-action">Spend development</button>
        </div>
      </form>
    </div>
  )
}

export type TabId = Exclude<ArtKind, 'combat'>

// Tabs render as icons so every section fits on one row; the name stays as the tooltip and accessible label.
const TABS: { id: TabId; label: string; Icon: LucideIcon }[] = [
  { id: 'basic', label: 'Basic Info and Injuries', Icon: UserRound },
  { id: 'equipment', label: 'Equipment and Inventory', Icon: Backpack },
  { id: 'attributes', label: 'Attributes and Skills', Icon: Dumbbell },
  { id: 'development', label: 'Development', Icon: TrendingUp },
  { id: 'techniques', label: 'Techniques', Icon: Swords },
  { id: 'essence', label: 'Essence', Icon: Sparkles },
  { id: 'notes', label: 'Other Notes', Icon: NotebookPen },
]

// Always visible above the tabs; opens the combat modal with the action buttons. The derived combat numbers live
// in the modal's Combat stats list rather than cluttering the bar.
function CombatBar({
  stats,
  current,
  onCurrentChange,
  onOpen,
}: {
  stats: EssenceDerived
  current: CurrentValues
  onCurrentChange: (patch: CurrentValues) => void
  onOpen: () => void
}) {
  return (
    <section className="combat-bar" aria-label="Combat summary">
      <button type="button" className="combat-bar-open" onClick={onOpen} aria-label="Open combat actions">
        <SheetEmblem kind="combat" />
        <span><strong>Combat</strong><small>Actions and Resero</small></span>
      </button>
      <Bars stats={stats} current={current} onChange={(key, value) => onCurrentChange({ [key]: value })} />
    </section>
  )
}

export function EssenceSheetBody({
  data,
  role = 'player',
  onChange,
  onBatchChange,
  development,
  favoriteScope,
  onEditData,
  onEssenceChange,
  portrait,
  onPortraitChange,
  initialTab,
  onTabChange,
  roller,
  onReset,
}: {
  data: EssenceCharacterData
  role?: SheetRole
  onChange?: (change: SheetChange) => void
  onBatchChange?: (changes: SheetChange[]) => Promise<boolean>
  favoriteScope?: string
  // Add or remove essence from the essence window.
  onEssenceChange?: (change: EssenceChange) => void
  // Present only for players, who spend development by sending a request to the DM's log.
  development?: { campaignName: string; onRequest: (request: DevelopmentRequest) => void }
  // Lets the DM edit lists such as injuries and inventory directly.
  onEditData?: (mutate: (draft: EssenceCharacterData) => void) => void
  // Portrait lives on the character record rather than the Essence block; the sheet shows and (optionally) edits it.
  portrait?: Portrait | null
  onPortraitChange?: (portrait: Portrait | null) => void
  // The open tab can be restored from the remembered screen and reported back when it changes.
  initialTab?: TabId
  onTabChange?: (tab: TabId) => void
  // Present when the sheet should offer the big d20 dice roller; rolls land in the campaign's shared roll log.
  roller?: { campaignName: string; characterId: string; characterName: string }
  // Re-read the linked sheet; callers fall back to their cached character when refresh is unavailable.
  onReset?: () => Promise<{ data: EssenceCharacterData; message: string }>
}) {
  const [tab, setTabState] = useState<TabId>(initialTab && TABS.some((item) => item.id === initialTab) ? initialTab : 'basic')
  const setTab = (next: TabId) => { setTabState(next); onTabChange?.(next) }
  const [combatOpen, setCombatOpen] = useState(false)
  const [rollerOpen, setRollerOpen] = useState(false)
  const [developmentOpen, setDevelopmentOpen] = useState(false)
  const [sheetUpdating, setSheetUpdating] = useState(false)
  const [sheetUpdateMessage, setSheetUpdateMessage] = useState('')
  const [pending, setPending] = useState<PendingChange | null>(null)
  const open = onChange
    ? (kind: StepKind, id: string, name: string) => (direction: 1 | -1) => setPending({ kind, id, name, direction })
    : undefined
  // Attribute and skill steppers change the score by one straight away; the dialog only appears to explain a
  // change that is not allowed (for example a player with no points left).
  // One-click "+1" for development tallies; players' quick logs carry a standard note so the DM's log stays complete.
  const quickPlus = onChange
    ? (kind: StepKind, id: string, name: string) => (
      <button type="button" className="essence-inline-button quick-plus" aria-label={`Log one ${name} use`} title="Log one use"
        onClick={() => onChange({ kind, id, name, amount: 1, purpose: role === 'dm' ? undefined : 'Quick +1 from the Development tab' })}>+1</button>
    )
    : undefined
  const [localCurrent, setCurrent] = useState<CurrentValues>({})
  const [reseroStage, setReseroStage] = useState<ReseroStage | null>(null)
  // Spirit weapons currently summoned; forms such as Stick add armour and bar maxima while wielded.
  const [activeWeapons, setActiveWeapons] = useState<string[]>([])
  const [combatState, setCombatState] = useState<CombatState>({ snowballCharges: 0, storedPotential: data.PotentialStored, mastery: data.Mastery, trueHits: 0, nearbyZodiac: 0 })
  const stats = computeEssenceStats(data, reseroStage, activeWeapons, combatState.storedPotential, combatState.mastery)
  const sheetRollRules = useMemo(() => sheetRuleModifiers(data, reseroStage), [data, reseroStage])
  const rollBonusesFor = (target: RollTarget) => {
    const parts = rollModifiersFor(sheetRollRules, target)
    if (reseroStage === 'First' && stats.resero.rollBonus) {
      parts.push({
        id: 'active-resero-first',
        kind: 'Resero',
        source: 'First Resero',
        target: 'toHit',
        value: stats.resero.rollBonus,
        label: `+${stats.resero.rollBonus} from stored Potential`,
        text: 'First Resero stored Potential bonus',
      })
    }
    return parts
  }
  // Techniques tab sections collapse by clicking their titles; the choice is remembered with the rest of the screen.
  const [collapsedPanels, setCollapsedPanels] = useState<string[]>(() => (getScreen<string>('collapsedPanels') ?? '').split(',').filter(Boolean))
  const panelProps = (id: string) => ({
    'data-collapsed': collapsedPanels.includes(id) || undefined,
    onToggle: () => setCollapsedPanels((ids) => {
      const next = ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id]
      rememberScreen({ collapsedPanels: next.join(',') })
      return next
    }),
    expanded: !collapsedPanels.includes(id),
  })
  const current = { ...currentEssenceResources(data, stats), ...localCurrent }
  const { points } = stats
  const isDm = role === 'dm'
  // Players raise attributes and skills only by spending points the DM has issued.
  const derived: [string, number, boolean][] = [
    ['Armour', stats.armour, false], ['Dodge', stats.dodge, true], ['Defense', stats.defense, true], ['Initiative', stats.initiative, false],
    ['Ranged mod', stats.ranged, true], ['Weaponry mod', stats.weaponry, true], ['Brawl mod', stats.brawl, true],
    ['Reiatsu modifier', stats.reiatsuModifier, true], ['Reishi modifier', stats.reishiModifier, true], ['Burden remaining', stats.burdenRemaining, false],
  ]
  const spiritWeaponUses = data.Development.Metaphysical.spiritWeapon ?? 0
  const gymDevelopmentAvailable = isGymCharacter(data)
  const developmentFavoriteStorageKey = `developmentFavorites:${role}:${favoriteScope ?? data.PlayerName}`
  const developmentTargets = useMemo<GymDevelopmentTarget[]>(() => [
    ...Object.entries(data.Development.Metaphysical).map(([id]) => ({
      Key: developmentTargetKey('MetaphysicalUses', id),
      Id: id,
      Kind: 'MetaphysicalUses' as const,
      Name: METAPHYSICAL_LABELS[id] ?? id,
    })),
    ...Object.entries(data.Development.Stats).map(([id]) => ({
      Key: developmentTargetKey('Stats', id),
      Id: id,
      Kind: 'Stats' as const,
      Name: STAT_LABELS[id] ?? id,
    })),
    ...ESSENCE_ATTRIBUTES.map((attribute) => ({
      Key: developmentTargetKey('AttributeUses', attribute.Id),
      Id: attribute.Id,
      Kind: 'AttributeUses' as const,
      Name: attribute.Name,
    })),
    ...ESSENCE_SKILLS.map((skill) => ({
      Key: developmentTargetKey('SkillUses', skill.Id),
      Id: skill.Id,
      Kind: 'SkillUses' as const,
      Name: skill.Name,
    })),
  ], [data.Development.Metaphysical, data.Development.Stats])
  const [favoriteState, setFavoriteState] = useState(() => ({
    storageKey: developmentFavoriteStorageKey,
    keys: storedDevelopmentFavorites(developmentFavoriteStorageKey),
  }))
  const developmentFavoriteKeys = favoriteState.storageKey === developmentFavoriteStorageKey
    ? favoriteState.keys
    : storedDevelopmentFavorites(developmentFavoriteStorageKey)
  const developmentTargetByKey = new Map(developmentTargets.map((target) => [target.Key, target]))
  const validDevelopmentFavoriteKeys = developmentFavoriteKeys.filter((key) => developmentTargetByKey.has(key))
  const developmentFavorites = validDevelopmentFavoriteKeys.flatMap((key) => {
    const target = developmentTargetByKey.get(key)
    return target ? [target] : []
  })
  const saveDevelopmentFavorites = (next: string[]) => {
    setFavoriteState({ storageKey: developmentFavoriteStorageKey, keys: next })
    rememberScreen({ [developmentFavoriteStorageKey]: next.join(',') })
  }
  const toggleDevelopmentFavorite = (key: string) => {
    const index = validDevelopmentFavoriteKeys.indexOf(key)
    saveDevelopmentFavorites(index >= 0
      ? validDevelopmentFavoriteKeys.filter((favorite) => favorite !== key)
      : [...validDevelopmentFavoriteKeys, key])
  }
  const moveDevelopmentFavorite = (key: string, direction: -1 | 1) => {
    const index = validDevelopmentFavoriteKeys.indexOf(key)
    const nextIndex = index + direction
    if (index < 0 || nextIndex < 0 || nextIndex >= validDevelopmentFavoriteKeys.length) return
    const next = [...validDevelopmentFavoriteKeys]
    ;[next[index], next[nextIndex]] = [next[nextIndex], next[index]]
    saveDevelopmentFavorites(next)
  }
  const favoriteButton = (kind: StepKind, id: string, name: string) => {
    if (!gymDevelopmentAvailable) return null
    const key = developmentTargetKey(kind, id)
    const index = validDevelopmentFavoriteKeys.indexOf(key)
    const active = index >= 0
    return <button
      type="button"
      className={`essence-inline-button development-favorite ${active ? 'active' : ''}`}
      aria-label={`${active ? 'Remove' : 'Add'} ${name} ${active ? 'from' : 'to'} auto-assign favourites`}
      aria-pressed={active}
      title={active ? `${name} is auto-assign priority ${index + 1}` : `Add ${name} to auto-assign favourites`}
      onClick={() => toggleDevelopmentFavorite(key)}
    ><Star size={14} fill={active ? 'currentColor' : 'none'} />{active && <span>{index + 1}</span>}</button>
  }
  const kido = data.Spells.filter((spell) => spell.Path === 'Kido')
  const hado = data.Spells.filter((spell) => spell.Path === 'Hado')
  // Temperings get their own collated panel on the Techniques tab.
  const temperings = data.Techniques.filter(isTempering)
  const otherTechniques = data.Techniques.filter((technique) => !isTempering(technique))
  const renderTechnique = (technique: EssenceTechnique) => (
    <details className="essence-detail" key={technique.Name}>
      <summary><strong>{technique.Name}</strong> <small>{damageLabel(technique.Damage)}</small></summary>
      <div className="essence-facts">
        <span>Reiryoku <strong>{technique.MinReiryoku}–{technique.MaxReiryoku}</strong></span>
        <span>Min skill <strong>{technique.MinSkill}</strong></span>
        <span>DC <strong>{technique.DC}</strong></span>
        <span>Action <strong>{technique.Action}</strong></span>
        <span>Range <strong>{technique.Range}</strong></span>
        {toRoll(technique.Name, 'Damage', technique.Damage) && <span>Damage <strong>{technique.Damage}</strong> <RollButton roll={toRoll(technique.Name, 'Damage', technique.Damage)!} /></span>}
      </div>
      <p>{technique.Details}</p>
      <AbilityTrackers abilityKey={`technique:${technique.Name}`} sourceText={technique.Details} trackers={data.AbilityTrackers?.[`technique:${technique.Name}`]} onEdit={isDm ? onEditData : undefined} />
    </details>
  )

  return (
    <div className="essence-sheet" data-development-tab={tab === 'development' || undefined}>
      {developmentOpen && development && (
        <DevelopmentDialog
          campaignName={development.campaignName}
          onCancel={() => setDevelopmentOpen(false)}
          onSubmit={(request) => {
            setDevelopmentOpen(false)
            development.onRequest(request)
          }}
        />
      )}
      {pending && onChange && (
        <ChangeDialog
          data={data}
          role={role}
          pending={pending}
          onCancel={() => setPending(null)}
          onConfirm={(change) => {
            setPending(null)
            onChange(change)
          }}
        />
      )}
      <CombatBar
        stats={stats}
        current={current}
        onCurrentChange={(patch) => setCurrent((values) => ({ ...values, ...patch }))}
        onOpen={() => setCombatOpen(true)}
      />
      <EssenceCombatModule
        data={data}
        stats={stats}
        current={current}
        onCurrentChange={(patch) => setCurrent((values) => ({ ...values, ...patch }))}
        reseroStage={reseroStage}
        onReseroChange={setReseroStage}
        activeWeapons={activeWeapons}
        onWeaponsChange={setActiveWeapons}
        combatState={combatState}
        onCombatStateChange={(patch) => setCombatState((state) => ({ ...state, ...patch }))}
        derived={derived}
        open={combatOpen}
        onClose={() => setCombatOpen(false)}
        onReset={onReset}
      />

      {roller && (
        <div className="dice-roller-launch">
          <D20Button onClick={() => setRollerOpen(true)} />
        </div>
      )}
      {roller && rollerOpen && (
        <DiceRollerModal
          campaignName={roller.campaignName}
          characters={[{ id: roller.characterId, name: roller.characterName, essence: data }]}
          initialCharacterId={roller.characterId}
          initialReseroStage={reseroStage}
          onClose={() => setRollerOpen(false)}
        />
      )}

      <nav className="sheet-tabs sheet-tabs-icons" role="tablist" aria-label="Character sheet sections">
        {TABS.map((item) => (
          <button type="button" role="tab" key={item.id} aria-selected={tab === item.id} aria-label={item.label} title={item.label} className={tab === item.id ? 'active' : ''} onClick={() => setTab(item.id)}>
            <item.Icon size={20} aria-hidden="true" />
            <span className="visually-hidden">{item.label}</span>
          </button>
        ))}
      </nav>
      <SheetArt kind={tab} />
      <GymDevelopmentRolls
        key={`${role}:${favoriteScope ?? data.PlayerName}`}
        visible={tab === 'development' && gymDevelopmentAvailable}
        targets={developmentTargets}
        favorites={developmentFavorites}
        onMoveFavorite={moveDevelopmentFavorite}
        onRemoveFavorite={toggleDevelopmentFavorite}
        onApplyChanges={onBatchChange}
      />

      {tab === 'basic' && (
        <>
          <section className="essence-panel">
            <h2>Basic Info</h2>
            <PortraitControl portrait={portrait} name={data.Alias ?? data.PlayerName} onChange={onPortraitChange} />
            <div className="essence-facts">
              <span>Player <strong>{data.PlayerName}</strong></span>
              <span>Concept <strong>{data.Concept}</strong></span>
              <span>Age <strong>{data.Age}</strong></span>
              <span>Race <strong>{data.Race}</strong></span>
              <span>Spirit weapons <strong>{spiritWeaponLabel(data)}</strong></span>
              <span>Zodiac <strong>{data.Zodiac.Name} · {data.Zodiac.Essence}</strong></span>
            </div>
          </section>
          <InjuriesPanel data={data} onEdit={isDm ? onEditData : undefined} />
        </>
      )}

      {tab === 'equipment' && (
        <>
          <ArmourPanel data={data} onEdit={isDm ? onEditData : undefined} />
          <section className="essence-panel">
            <h2>Special wearables</h2>
            <div className="essence-skill-list">
              {(['mask', 'badge', 'talisman', 'pouch', 'charm'] as const).map((slot) => (
                <div className="essence-skill-row" key={slot}>
                  <strong>{slot[0].toUpperCase() + slot.slice(1)}</strong>
                  <small>{data.Wearables[slot] === 0 ? 'Nothing' : 'Equipped'}</small>
                  <span>{signed(data.Wearables[slot])}</span>
                  <small />
                </div>
              ))}
            </div>
          </section>
          <InventoryPanel data={data} maxBurden={stats.maxBurden} onEdit={isDm ? onEditData : undefined} />
        </>
      )}

      {tab === 'attributes' && (
        <>
      <section className="essence-panel">
        <h2>Points</h2>
        <p className="essence-note">
          {points.attributesInvested} attribute + {points.skillsInvested} skill = {points.totalInvested} of {points.issued} issued · {points.available} Universal Skill Points available
        </p>
      </section>

      {ATTRIBUTE_GROUPS.map((group) => (
        <section className="essence-panel" key={group.Id}>
          <h2>{group.Label}</h2>
          <div className="essence-attribute-list">
            {ESSENCE_ATTRIBUTES.filter((attribute) => attribute.Group === group.Id).map((attribute) => {
              const bonuses = rollBonusesFor({
                name: attribute.Name,
                group: attribute.Group,
                aliases: [attribute.Id, attribute.Tag, 'attribute'],
                kind: 'general',
              })
              const woundValue = stats.attributes[attribute.Id]
              const effective = woundValue + bonuses.reduce((total, bonus) => total + bonus.value, 0)
              const bonusText = bonuses.map((bonus) => `${bonus.source}: ${bonus.label}`).join('\n')
              return (
                <article className="essence-attribute" key={attribute.Id} title={[attribute.Description, bonusText].filter(Boolean).join('\n\n')}>
                  <div><strong>{attribute.Name}</strong><small>{attribute.Tag.toUpperCase()}</small></div>
                  <span className="score-value"><Stepper value={data.Attributes[attribute.Id]} label={attribute.Name} /></span>
                  {(woundValue !== data.Attributes[attribute.Id] || bonuses.length > 0) && <small className="wound-effective-value" title={bonusText || undefined}>Effective {fmt(effective)}</small>}
                </article>
              )
            })}
          </div>
          <div className="essence-skill-list">
            {ESSENCE_SKILLS.filter((skill) => skill.Group === group.Id).map((skill) => {
              const cap = skillCap(data, skill)
              const bonuses = rollBonusesFor({
                name: skill.Name,
                group: skill.Group,
                aliases: [skill.Id, 'skill', ...skill.Governors],
                kind: ['brawl', 'ranged', 'weaponry'].includes(skill.Id) ? 'attack' : 'general',
              })
              const woundValue = stats.skills[skill.Id]
              const effective = woundValue + bonuses.reduce((total, bonus) => total + bonus.value, 0)
              const bonusText = bonuses.map((bonus) => `${bonus.source}: ${bonus.label}`).join('\n')
              return (
                <div className="essence-skill-row" key={skill.Id} title={bonusText || undefined}>
                  <strong>{skill.Name}</strong>
                  <small>{skill.Governors.map(tagName).join(' / ')}</small>
                  <span><Stepper value={data.Skills[skill.Id]} label={skill.Name} /> / {cap}</span>
                  <small>{woundValue !== data.Skills[skill.Id] || bonuses.length > 0 ? `Effective ${fmt(effective)}` : ''}</small>
                </div>
              )
            })}
          </div>
        </section>
      ))}
        </>
      )}

      {tab === 'techniques' && (
        <>
      <section className="essence-panel" data-collapsed={panelProps('weapons')['data-collapsed']}>
        <h2><PanelTitle {...panelProps('weapons')}>Spirit weapons</PanelTitle></h2>
        {data.SpiritWeapons.map((weapon, index) => {
          // Pact- or curse-only blocks have no weapon name yet; they are titled by the pact or curse and keep a
          // tracker key of their own so same-named or unnamed entries never collide.
          const title = spiritWeaponTitle(weapon)
          const trackerKey = weapon.Name ? `weapon:${weapon.Name}` : `weapon:${title}#${index}`
          return (
          <details className="essence-detail" key={`${index}:${title}`} open>
            <summary><strong>{title}</strong>{weapon.Category && <> · {weapon.Category}</>}{weapon.Damage && <> · {weapon.Damage}</>}</summary>
            {weapon.Name && (
              <div className="essence-facts">
                <span>Summon <strong>{weapon.CostToSummon}</strong></span>
                <span>Maintain <strong>{weapon.CostToMaintain}</strong></span>
                <span>To hit <strong>{weapon.ToHit}</strong></span>
                <span>Action <strong>{weapon.ActionType}</strong></span>
                <span>Range <strong>{weapon.Range}</strong></span>
                {toRoll(weapon.Name, 'Damage', weapon.Damage) && <span>Damage <strong>{weapon.Damage}</strong> <RollButton roll={toRoll(weapon.Name, 'Damage', weapon.Damage)!} /></span>}
              </div>
            )}
            {weapon.Details && <p>{weapon.Details}</p>}
            {weapon.Pact.Name && <p><strong>Pact: {weapon.Pact.Name}.</strong> {weapon.Pact.Description} {weapon.Pact.Effect}</p>}
            {weapon.Curse.Name && <p><strong>Curse: {weapon.Curse.Name}.</strong> {weapon.Curse.Description} {weapon.Curse.Effect}</p>}
            <AbilityTrackers abilityKey={trackerKey} sourceText={`${weapon.Details} ${weapon.Pact.Effect} ${weapon.Curse.Effect}`} trackers={data.AbilityTrackers?.[trackerKey]} onEdit={isDm ? onEditData : undefined} />
          </details>
          )
        })}
      </section>

      <section className="essence-panel" data-collapsed={panelProps('resero')['data-collapsed']}>
        <h2><PanelTitle {...panelProps('resero')}>Resero</PanelTitle> <span className="essence-sub">Mastery {data.Mastery} · Potential {data.PotentialStored} / {stats.resero.maxPotential}</span></h2>
        <p className="essence-note">
          Damage bonus {stats.resero.damageBonus} · armour bonus {stats.resero.armourBonus} · roll bonus +{stats.resero.rollBonus} · {spiritWeaponUses} spirit weapon uses
        </p>
        {data.Resero.map((stage) => {
          const unlocked = spiritWeaponUses >= stage.RequiredSpiritWeaponUses && points.allocated >= stage.RequiredSkillPoints
          return (
            <details className="essence-detail" key={stage.Stage}>
              <summary>
                <strong>{stage.Stage}: {stage.Name}</strong>
                <span className={unlocked ? 'event-complete' : 'event-pending'}>{unlocked ? 'Unlocked' : 'Locked'}</span>
              </summary>
              <div className="essence-facts">
                <span>Needs <strong>{stage.RequiredSpiritWeaponUses} uses · {stage.RequiredSkillPoints} points</strong></span>
                <span>Action <strong>{stage.Action}</strong></span>
                <span>DC <strong>{stage.DC}</strong></span>
                <span>Trigger <strong>{stage.CostToTrigger}</strong></span>
                <span>Maintain <strong>{stage.CostToMaintain}</strong></span>
                <span>Bonus <strong>HP {stage.BonusHP} · Rei {stage.BonusReiryoku} · Armour {stage.BonusArmour}</strong></span>
                <span>Aligned <strong>{stage.AlignedEssence} ({stage.EssenceInvested})</strong></span>
              </div>
              <p>{stage.Details}</p>
              <AbilityTrackers abilityKey={`resero:${stage.Stage}`} sourceText={stage.Details} trackers={data.AbilityTrackers?.[`resero:${stage.Stage}`]} onEdit={isDm ? onEditData : undefined} />
            </details>
          )
        })}
      </section>

      <section className="essence-panel" data-collapsed={panelProps('spells')['data-collapsed']}>
        <h2><PanelTitle {...panelProps('spells')}>Kido and Hado</PanelTitle></h2>
        {[['Kido', kido], ['Hado', hado]].map(([label, spells]) => (
          <div key={label as string}>
            <h3>{label as string}</h3>
            {data.DisabledSpellPaths?.includes(label as 'Kido' | 'Hado') && (
              <p className="essence-note">{label as string} is disabled for this character.</p>
            )}
            {(spells as typeof kido).map((spell) => (
              <details className={`essence-detail${data.DisabledSpellPaths?.includes(spell.Path) ? ' essence-disabled' : ''}`} key={spell.Name}>
                <summary>
                  <strong>{spell.Name}</strong> <small>{spell.Pronunciation}</small>
                  <span>{spell.Uses} / {spell.RequiredUses} uses</span>
                </summary>
                <div className="essence-facts">
                  <span>Reiryoku <strong>{spell.MinReiryoku}–{spell.MaxReiryoku}</strong></span>
                  <span>Reiatsu required <strong>{spell.ReiatsuRequired}</strong></span>
                  <span>DC <strong>{spell.ReiatsuDC}</strong></span>
                  <span>Range <strong>{spell.Range}</strong></span>
                  <span>Essence <strong>{spell.Essence}</strong></span>
                </div>
                <p>{spell.Effect}</p>
                <AbilityTrackers abilityKey={`spell:${spell.Path}:${spell.Name}`} sourceText={spell.Effect} trackers={data.AbilityTrackers?.[`spell:${spell.Path}:${spell.Name}`]} onEdit={isDm ? onEditData : undefined} />
              </details>
            ))}
          </div>
        ))}
      </section>

      {temperings.length > 0 && (
        <section className="essence-panel tempering-panel" data-collapsed={panelProps('tempering')['data-collapsed']}>
          <h2><PanelTitle {...panelProps('tempering')}>Tempering</PanelTitle> <span className="essence-sub">{temperings.length}</span></h2>
          <p className="essence-note">Every effect from this character's temperings, grouped by how it is used. Open a tempering below for its full text.</p>
          {collateTempering(data.Techniques).map(({ group, effects }) => (
            <div key={group}>
              <h3>{group}</h3>
              <ul className="tempering-effects">
                {effects.map((effect, index) => (
                  <li key={`${effect.source}-${index}`}>
                    <span className="tempering-source" title={effect.source}>{temperingSource(effect.source)}</span>
                    <span>{effect.text}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <h3>Temperings</h3>
          {temperings.map(renderTechnique)}
        </section>
      )}

      <section className="essence-panel" data-collapsed={panelProps('techniques')['data-collapsed']}>
        <h2><PanelTitle {...panelProps('techniques')}>Known techniques</PanelTitle> <span className="essence-sub">{otherTechniques.length}</span></h2>
        {otherTechniques.map(renderTechnique)}
      </section>
        </>
      )}

      {tab === 'essence' && (
        <>
      <section className="essence-panel essence-zodiac-panel">
        {(() => {
          const alias = data.Alias?.trim().toLowerCase()
          const zodiacName = data.Zodiac.Name?.trim().toLowerCase()
          if (alias === 'gym' || zodiacName === 'racoon') {
            return <h2>Zodiac: Racoon of Entropy</h2>
          }
          if (alias === 'glitz' || zodiacName === 'white widow' || zodiacName === 'widow') {
            return <h2>Zodiac: White Widow of Harmony</h2>
          }
          if (alias === 'sylas' || alias === 'sylas enders' || zodiacName === 'lindwurm' || zodiacName === 'goat') {
            return <h2>Zodiac Mark of the First <span className="essence-sub">Lindwurm</span></h2>
          }
          return <h2>Zodiac Mark of the First <span className="essence-sub">{data.Zodiac.Name}</span></h2>
        })()}
        <div className="essence-zodiac-columns">
          <div>
            <h3>Passive</h3>
            {toParagraphs(data.Zodiac.Passive).map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
          </div>
          <div>
            <h3>Active</h3>
            {toParagraphs(data.Zodiac.Active).map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
          </div>
        </div>
      </section>

      <EssenceTree data={data} role={role} onChange={onEssenceChange} />
        </>
      )}

      {tab === 'development' && (
        <>
          <section className="essence-panel">
            <h2>{development ? <button type="button" className="heading-button" onClick={() => setDevelopmentOpen(true)}>Development</button> : 'Development'}</h2>
            {onReset && <div className="essence-update-sheet">
              <button
                type="button"
                className="essence-inline-button"
                disabled={sheetUpdating}
                onClick={async () => {
                  setSheetUpdating(true)
                  setSheetUpdateMessage('')
                  try {
                    const result = await onReset()
                    setSheetUpdateMessage(result.message)
                  } catch {
                    setSheetUpdateMessage('Sheet update failed.')
                  } finally {
                    setSheetUpdating(false)
                  }
                }}
              >{sheetUpdating ? 'Updating...' : 'Update Sheet'}</button>
              {sheetUpdateMessage && <small role="status">{sheetUpdateMessage}</small>}
            </div>}
            {development && <p className="essence-note">Click Development to spend development on something new.</p>}
            <h3>Metaphysical uses</h3>
            <div className="essence-skill-list">
              {Object.entries(data.Development.Metaphysical).map(([key, value]) => (
                <div className="essence-skill-row" key={key}>
                  <strong>{METAPHYSICAL_LABELS[key] ?? key}</strong>
                  <small>metaphysical</small>
                  <span><Stepper value={value} label={`${METAPHYSICAL_LABELS[key] ?? key} uses`} onOpen={open?.('MetaphysicalUses', key, METAPHYSICAL_LABELS[key] ?? key)} showDecrease={isDm} /></span>
                  <small className="development-row-actions">{favoriteButton('MetaphysicalUses', key, METAPHYSICAL_LABELS[key] ?? key)}{quickPlus?.('MetaphysicalUses', key, METAPHYSICAL_LABELS[key] ?? key)}</small>
                </div>
              ))}
            </div>
            <h3>Other statistics</h3>
            <div className="essence-skill-list">
              {Object.entries(data.Development.Stats).map(([key, value]) => (
                <div className="essence-skill-row" key={key}>
                  <strong>{STAT_LABELS[key] ?? key}</strong>
                  <small>statistic</small>
                  <span><Stepper value={value} label={STAT_LABELS[key] ?? key} onOpen={open?.('Stats', key, STAT_LABELS[key] ?? key)} showDecrease={isDm} /></span>
                  <small className="development-row-actions">{favoriteButton('Stats', key, STAT_LABELS[key] ?? key)}{quickPlus?.('Stats', key, STAT_LABELS[key] ?? key)}</small>
                </div>
              ))}
            </div>
          </section>
          {ATTRIBUTE_GROUPS.map((group) => (
            <section className="essence-panel" key={`uses-${group.Id}`}>
              <h2>{group.Label} uses</h2>
              <div className="essence-skill-list">
                {ESSENCE_ATTRIBUTES.filter((attribute) => attribute.Group === group.Id).map((attribute) => (
                  <div className="essence-skill-row" key={attribute.Id}>
                    <strong>{attribute.Name}</strong>
                    <small>attribute</small>
                    <span><Stepper value={data.Development.AttributeUses[attribute.Id] ?? 0} label={`${attribute.Name} uses`} onOpen={open?.('AttributeUses', attribute.Id, attribute.Name)} showDecrease={isDm} /></span>
                    <small className="development-row-actions">{favoriteButton('AttributeUses', attribute.Id, attribute.Name)}{quickPlus?.('AttributeUses', attribute.Id, attribute.Name)}</small>
                  </div>
                ))}
                {ESSENCE_SKILLS.filter((skill) => skill.Group === group.Id).map((skill) => (
                  <div className="essence-skill-row" key={skill.Id}>
                    <strong>{skill.Name}</strong>
                    <small>skill</small>
                    <span><Stepper value={data.Development.SkillUses[skill.Id] ?? 0} label={`${skill.Name} uses`} onOpen={open?.('SkillUses', skill.Id, skill.Name)} showDecrease={isDm} /></span>
                    <small className="development-row-actions">{favoriteButton('SkillUses', skill.Id, skill.Name)}{quickPlus?.('SkillUses', skill.Id, skill.Name)}</small>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </>
      )}

      {tab === 'notes' && (
        <>
      <section className="essence-panel">
        <h2>Notes</h2>
        {data.Notes.map((note, index) => (
          <details className="essence-detail" key={`${index}:${note.Title}`}>
            <summary><strong>{note.Title}</strong></summary>
            <p>{note.Body}</p>
            <AbilityTrackers abilityKey={`note:${note.Title}#${index}`} sourceText={note.Body} trackers={data.AbilityTrackers?.[`note:${note.Title}#${index}`]} onEdit={isDm ? onEditData : undefined} />
          </details>
        ))}
      </section>

      <section className="essence-panel">
        <h2>Rules reference</h2>
        {ESSENCE_RULES.map((rule) => (
          <details className="essence-detail" key={rule.Title}>
            <summary><strong>{rule.Title}</strong></summary>
            <p>{rule.Body}</p>
          </details>
        ))}
      </section>
        </>
      )}
    </div>
  )
}

type UseKind = 'attribute' | 'skill' | 'metaphysical'

export function EssenceActions({
  data,
  onChange,
}: {
  data: EssenceCharacterData
  onChange: (mutate: (draft: EssenceCharacterData) => void) => Promise<void>
}) {
  const [kind, setKind] = useState<UseKind>('skill')
  const [attributeId, setAttributeId] = useState(ESSENCE_ATTRIBUTES[0].Id)
  const [skillId, setSkillId] = useState(ESSENCE_SKILLS[0].Id)
  const [metaId, setMetaId] = useState(Object.keys(data.Development.Metaphysical)[0] ?? '')
  const [amount, setAmount] = useState(1)
  const [points, setPoints] = useState(10)
  const stats = computeEssenceStats(data)

  const logUse = () => onChange((draft) => {
    const bucket = kind === 'attribute' ? draft.Development.AttributeUses
      : kind === 'skill' ? draft.Development.SkillUses
        : draft.Development.Metaphysical
    const key = kind === 'attribute' ? attributeId : kind === 'skill' ? skillId : metaId
    bucket[key] = Math.max(0, (bucket[key] ?? 0) + amount)
  })

  return (
    <section className="dm-action-block" aria-label="Essence actions">
      <label className="dm-field-label">Log development uses
        <span className="dm-inline-control">
          <select value={kind} onChange={(event) => setKind(event.currentTarget.value as UseKind)}>
            <option value="skill">Skill</option>
            <option value="attribute">Attribute</option>
            <option value="metaphysical">Metaphysical</option>
          </select>
          {kind === 'skill' && (
            <select value={skillId} onChange={(event) => setSkillId(event.currentTarget.value)}>
              {ESSENCE_SKILLS.map((skill) => {
                const group = ATTRIBUTE_GROUPS.find((item) => item.Id === skill.Group)?.Label
                return <option key={skill.Id} value={skill.Id}>{skill.Name} ({group})</option>
              })}
            </select>
          )}
          {kind === 'attribute' && (
            <select value={attributeId} onChange={(event) => setAttributeId(event.currentTarget.value)}>
              {ESSENCE_ATTRIBUTES.map((attribute) => <option key={attribute.Id} value={attribute.Id}>{attribute.Name}</option>)}
            </select>
          )}
          {kind === 'metaphysical' && (
            <select value={metaId} onChange={(event) => setMetaId(event.currentTarget.value)}>
              {Object.keys(data.Development.Metaphysical).map((id) => <option key={id} value={id}>{METAPHYSICAL_LABELS[id] ?? id}</option>)}
            </select>
          )}
          <input type="number" step={1} value={amount} onChange={(event) => setAmount(Number(event.currentTarget.value))} aria-label="Uses to log" />
          <button type="button" onClick={() => void logUse()}>Log uses</button>
        </span>
      </label>
      <label className="dm-field-label">Issue universal points ({stats.points.available} available now)
        <span className="dm-inline-control">
          <input type="number" min={1} step={1} value={points} onChange={(event) => setPoints(Number(event.currentTarget.value))} />
          <button type="button" onClick={() => void onChange((draft) => { draft.DMIssuedPoints += points })}>Issue points</button>
        </span>
      </label>
    </section>
  )
}
