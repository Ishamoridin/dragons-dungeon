import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import RollButton from './RollButton'
import { d20Roll, toRoll, type Roll } from './Roll20'
import { focusedTooltip, sheetRuleModifiers } from './SheetMechanics'
import type { EssenceDerived } from './EssenceSystem'
import type { EssenceCharacterData, EssenceSpiritWeapon } from './EssenceTypes'

type DamageSource = {
  id: string
  weapon: EssenceSpiritWeapon
  roll: Roll
  attackLabel: string
  attackBase: number
}

type Toggle = { enabled: boolean; value: number }

const signed = (value: number) => value >= 0 ? `+${value}` : String(value)
const has = (text: string, pattern: RegExp) => pattern.test(text)
const toggle = (value: number): Toggle => ({ enabled: false, value })

const isMelee = (weapon: EssenceSpiritWeapon) =>
  /melee/i.test(weapon.Range) || ['Spirit Blade', 'Spirit Body'].includes(weapon.Category)

export default function MeleeDamageModal({
  data,
  stats,
  combatState,
  onCombatStateChange,
  onClose,
}: {
  data: EssenceCharacterData
  stats: EssenceDerived
  combatState: { snowballCharges: number; storedPotential: number; mastery: number; trueHits: number; nearbyZodiac: number }
  onCombatStateChange: (patch: Partial<{ snowballCharges: number; storedPotential: number; mastery: number; trueHits: number; nearbyZodiac: number }>) => void
  onClose: () => void
}) {
  const sources = useMemo<DamageSource[]>(() => data.SpiritWeapons.flatMap((weapon, index) => {
    const roll = toRoll(weapon.Name, 'Damage', weapon.Damage)
    if (!isMelee(weapon) || !roll) return []
    const brawl = !/weaponry/i.test(weapon.ToHit) && /brawl/i.test(weapon.ToHit)
    return [{
      id: `${index}:${weapon.Name}`,
      weapon,
      roll,
      attackLabel: brawl ? 'Brawl' : 'Weaponry',
      attackBase: brawl ? stats.brawl : stats.weaponry,
    }]
  }), [data.SpiritWeapons, stats.brawl, stats.weaponry])
  const isGymCombat = data.SpiritWeapons.some((weapon) => weapon.Name === 'Snowball')
    && data.SpiritWeapons.some((weapon) => weapon.Name === 'Stick')
    && data.Resero.some((stage) => stage.Stage === 'First' && /Snowball:\s*Realised Potential/i.test(stage.Name))
  const inheritedReseroStages = stats.reseroActive?.stages ?? []
  const firstPotentialRollBonus = inheritedReseroStages.includes('First') ? stats.resero.rollBonus : 0
  const trueHits = combatState.trueHits
  const trueRollBonus = stats.reseroActive?.stage === 'True' ? Math.max(0, Math.min(10, trueHits)) : 0
  const reseroRollBonus = firstPotentialRollBonus + trueRollBonus
  const partialDamageBonus = inheritedReseroStages.includes('Partial') ? 25 : 0
  const firstDamageBonus = inheritedReseroStages.includes('First') ? stats.resero.damageBonus : 0
  const inheritedReseroDamage = partialDamageBonus + firstDamageBonus
  const [sourceId, setSourceId] = useState(sources[0]?.id ?? '')
  const [willpowerBoost, setWillpowerBoost] = useState(0)
  const [customFlat, setCustomFlat] = useState<Toggle>(toggle(0))
  const [customPercent, setCustomPercent] = useState<Toggle>(toggle(0))
  const [resero, setResero] = useState<Toggle>({ enabled: Boolean(stats.reseroActive), value: inheritedReseroDamage })
  useEffect(() => {
    setResero({ enabled: Boolean(stats.reseroActive), value: inheritedReseroDamage })
  }, [inheritedReseroDamage, stats.reseroActive?.stage])
  const [charges, setCharges] = useState<Toggle>(toggle(Math.min(6, combatState.snowballCharges)))
  const [tiles, setTiles] = useState<Toggle>(toggle(1))
  const [extraTargets, setExtraTargets] = useState<Toggle>(toggle(1))
  const [releasePotential, setReleasePotential] = useState(false)
  const [pounce, setPounce] = useState<Toggle>(toggle(0))
  const [stationaryTurns, setStationaryTurns] = useState(0)
  const [driveFailures, setDriveFailures] = useState(0)
  const [inevitableSpent, setInevitableSpent] = useState(0)
  const [flurryStrikes, setFlurryStrikes] = useState<Toggle>(toggle(1))
  const [standardBearer, setStandardBearer] = useState({ enabled: false, reiryoku: 0, contributors: 0 })
  const [sunderMarks, setSunderMarks] = useState<Toggle>(toggle(0))
  const [sufferingEscalation, setSufferingEscalation] = useState<Toggle>(toggle(0))
  const [concentrated, setConcentrated] = useState(false)
  const [critical, setCritical] = useState(false)
  const [suffering, setSuffering] = useState(false)
  const [fireMagma, setFireMagma] = useState(false)
  const [dragonRoll, setDragonRoll] = useState(false)
  const [ruleSettings, setRuleSettings] = useState<Record<string, Toggle>>({})
  const detectedRules = useMemo(
    () => sheetRuleModifiers(data, stats.reseroActive?.stage ?? null),
    [data, stats.reseroActive?.stage],
  )
  const isReseroRule = (rule: (typeof detectedRules)[number]) => rule.kind === 'Resero' || /\bresero\b/i.test(`${rule.source}\n${rule.text}`)
  const isPassiveRule = (rule: (typeof detectedRules)[number]) => /^Refined Handling$/i.test(rule.source)
    || /^Divine Sign - Body \(Risen\)$/i.test(rule.source)
    || /^Current Title:/i.test(rule.source)
    || (/^Tempered by Beast$/i.test(rule.source) && rule.target === 'toHit')
  const reseroRules = detectedRules.filter(isReseroRule)
  const passiveRules = detectedRules.filter(isPassiveRule)
  const toggleableReseroRules = reseroRules.filter((rule) => !isPassiveRule(rule))
  const nonReseroRules = detectedRules.filter((rule) => !isReseroRule(rule) && !isPassiveRule(rule))
  const activeRules = detectedRules.map((rule) => ({
    rule,
    setting: isPassiveRule(rule) ? { enabled: true, value: rule.value } : ruleSettings[rule.id] ?? toggle(rule.value),
  }))
  const toHitRuleBonusFor = (mode: 'brawl' | 'weaponry') => activeRules
    .filter(({ rule, setting }) => setting.enabled && rule.target === 'toHit' && (
      !rule.rollScope || rule.rollScope === 'all' || rule.rollScope === 'physical' || rule.rollScope === mode
      || (mode === 'brawl' && rule.rollTargets?.includes('strength'))
    ))
    .reduce((total, { setting }) => total + setting.value, 0)
  const brawlRuleBonus = toHitRuleBonusFor('brawl')
  const attackMode = sourceId && sources.find((item) => item.id === sourceId)?.attackLabel === 'Weaponry' ? 'weaponry' : 'brawl'
  const toHitRuleBonus = toHitRuleBonusFor(attackMode)

  const source = sources.find((item) => item.id === sourceId) ?? sources[0]
  if (!source) return null

  const isSylas = data.SpiritWeapons.some((weapon) => weapon.Name === 'Gankiba')
    && data.Notes.some((note) => /Current Title:\s*The Lindwurm/i.test(note.Title))
  const criticalStageMultiplier = stats.reseroActive?.stage === 'True' ? 10
    : stats.reseroActive?.stage === 'First' ? 5
      : stats.reseroActive?.stage === 'Partial' ? 3
        : 2
  const criticalCost = critical ? stats.reseroActive?.stage === 'True' ? 300
    : stats.reseroActive?.stage === 'First' ? 200
      : stats.reseroActive?.stage === 'Partial' ? 150
        : 100 : 0
  const sylasStationaryBonus = isSylas && /^(Brawl|Weaponry)$/.test(source.attackLabel)
    ? Math.min(3, stationaryTurns) + (stationaryTurns >= 3 ? 2 : 0)
    : 0
  const driveBonus = isSylas ? Math.min(5, driveFailures) : 0
  const inevitableBonus = isSylas ? Math.min(5, Math.floor(inevitableSpent / 1000)) : 0

  const weaponDetails = source.weapon.Details.replace(/\s+/g, ' ')
  const techniques = data.Techniques.map((technique) => `${technique.Name}\n${technique.Damage}\n${technique.Details}`).join('\n')
  const techniqueSource = (name: RegExp, patterns: RegExp[]) => {
    const technique = data.Techniques.find((entry) => name.test(`${entry.Name}\n${entry.Damage}\n${entry.Details}`))
    return technique ? focusedTooltip(technique.Name, technique.Details, patterns) : undefined
  }
  const reseroSource = (stage: string, patterns: RegExp[]) => {
    const definition = data.Resero.find((entry) => entry.Stage === stage)
    return definition ? focusedTooltip(`${definition.Stage} Resero: ${definition.Name}`, definition.Details, patterns) : undefined
  }
  const weaponSource = (patterns: RegExp[]) => focusedTooltip(`Spirit Weapon: ${source.weapon.Name}`, source.weapon.Details, patterns)
  const activeReseroDamageTooltip = stats.reseroActive
    ? stats.reseroActive.stages.map((stage) => {
        const patterns = stage === 'Partial' ? [/damage bonus increases[^.\n]*/i] : [/for every 500 potential damage stored[^.\n]*/i]
        return reseroSource(stage, patterns)
      }).filter(Boolean).join('\n\n')
    : undefined
  const chargeDamageMatch = weaponDetails.match(/additional \+(\d+) flat damage/i)
  const chargeDamage = chargeDamageMatch ? Number(chargeDamageMatch[1]) : 0
  const maxChargesMatch = weaponDetails.match(/max(?:imum)? of \+(\d+)/i)
  const maxCharges = maxChargesMatch ? Number(maxChargesMatch[1]) : 6
  const tileDamageMatch = weaponDetails.match(/\+(\d+) damage for every tile/i)
  const tileDamage = tileDamageMatch ? Number(tileDamageMatch[1]) : 0
  const targetDamageMatch = weaponDetails.match(/stacking \+(\d+) damage/i)
  const targetDamage = targetDamageMatch ? Number(targetDamageMatch[1]) : 0
  const hasPotential = inheritedReseroStages.includes('First')
    && /potential damage.*\/4|potential damage.*released/i.test(data.Resero.map((stage) => stage.Details).join('\n'))
  const hasSuffering = has(techniques, /Suffering Strike/i)
  const hasPounce = has(techniques, /Tempered by Beast/i)
  const determination = data.Techniques.find((technique) => /Tempered by Determination/i.test(technique.Name))
  const willpowerBoostCap = determination ? 3 : 1
  const willpowerBoostCost = willpowerBoost === 0 ? 0 : 10 + Math.max(0, willpowerBoost - 1) * 100
  const hasDragon = has(techniques, /Tempered By:\s*Dragon/i)
  const dragonApplies = hasDragon && source.attackLabel === 'Brawl'
  const baseDamageFormula = dragonApplies && dragonRoll
    ? '1d500+100'
    : dragonApplies
      ? `{${source.roll.formula},100}kh1`
      : source.roll.formula

  const sunderDamage = source.weapon.Name === 'Gankiba' && sunderMarks.enabled && sunderMarks.value > 0
    ? sunderMarks.value === 10 ? 250 : sunderMarks.value * 20 + Math.max(0, sunderMarks.value - 1) * 5
    : 0
  const flatModifiers = [
    ...(standardBearer.enabled ? [Math.floor(standardBearer.reiryoku / 2)] : []),
    ...(sunderDamage ? [sunderDamage] : []),
    ...(resero.enabled && resero.value ? [resero.value] : []),
    ...(charges.enabled && chargeDamage ? [chargeDamage * charges.value] : []),
    ...(tiles.enabled && tileDamage ? [tileDamage * tiles.value] : []),
    ...(extraTargets.enabled && targetDamage ? [targetDamage * extraTargets.value] : []),
    ...(releasePotential ? [Math.floor(combatState.storedPotential / stats.resero.potentialDivisor)] : []),
    ...activeRules
      .filter(({ rule, setting }) => setting.enabled && rule.target === 'damageFlat' && (!rule.attackMode || rule.attackMode === source.attackLabel.toLowerCase()))
      .map(({ setting }) => setting.value),
    ...(customFlat.enabled ? [customFlat.value] : []),
  ]
  const multipliers = [
    ...(concentrated ? [1.5] : []),
    ...(critical ? [criticalStageMultiplier] : []),
    ...(flurryStrikes.enabled ? [Math.max(1, flurryStrikes.value)] : []),
    ...(standardBearer.enabled && standardBearer.contributors > 6 ? [1.5] : []),
    ...(suffering ? [1.5 + Math.max(0, sufferingEscalation.enabled ? sufferingEscalation.value : 0) * 0.5] : []),
    ...(fireMagma ? [1.5] : []),
    ...(pounce.enabled && pounce.value > 0 ? [1 + pounce.value * 0.05] : []),
    ...activeRules.filter(({ rule, setting }) => setting.enabled && rule.target === 'damageMultiplier').map(({ setting }) => setting.value),
    ...(customPercent.enabled ? [1 + customPercent.value / 100] : []),
  ]
  const baseAndFlat = flatModifiers.reduce<number | null>((formulaTotal, value) => formulaTotal === null ? value : formulaTotal + value, null)
  const flatFormula = flatModifiers.map((value) => `${signed(value)}`).join('')
  const multiplierFormula = multipliers.length ? multipliers.map((value) => `*${value}`).join('') : ''
  const damageBaseFormula = `${baseDamageFormula}${flatFormula}`
  const damageFormula = `${multiplierFormula || flatFormula ? `(${damageBaseFormula})` : damageBaseFormula}${multiplierFormula}`
  const baseMaximum = (() => {
    const match = source.weapon.Damage.trim().match(/^(\d*)d(\d+)\s*(?:([+-])\s*(\d+))?$/i)
    if (!match) return null
    const diceMaximum = Number(match[1] || 1) * Number(match[2])
    return diceMaximum + (match[3] === '+' ? Number(match[4]) : match[3] === '-' ? -Number(match[4]) : 0)
  })()
  const adjustedBaseMaximum = dragonApplies
    ? dragonRoll ? 600 : Math.max(baseMaximum ?? 100, 100)
    : baseMaximum
  const maximum = adjustedBaseMaximum === null ? null : multipliers.reduce((value, multiplier) => value * multiplier, adjustedBaseMaximum + (baseAndFlat ?? 0))
  const costParts: { source: string; reiryoku?: number; willpower?: number; essence?: number; essenceName?: string; detail: string }[] = [
    ...(willpowerBoostCost ? [{ source: 'Increase with Willpower', willpower: willpowerBoostCost, detail: `+${willpowerBoost} to this roll` }] : []),
    ...(pounce.enabled && pounce.value > 0 ? [{ source: 'Tempered by Beast: Pounce', willpower: pounce.value * 20, detail: `${pounce.value} tiles at 20 Willpower per tile` }] : []),
    ...(concentrated ? [{ source: 'Concentrated Force', reiryoku: 100, willpower: 50, detail: 'Strike amplification' }] : []),
    ...(critical ? [{ source: 'Critical Strike', reiryoku: criticalCost, detail: stats.reseroActive?.stage ? `${stats.reseroActive.stage} Resero multiplier x${criticalStageMultiplier}` : 'Counter-attack multiplier x2' }] : []),
    ...(standardBearer.enabled ? [{ source: 'Standard Bearer', reiryoku: standardBearer.reiryoku, detail: `${standardBearer.contributors} contributors` }] : []),
    ...(driveBonus > 0 ? [{ source: 'Tempered by Drive', willpower: driveBonus * 10, detail: `${driveBonus} repeated-roll stack(s)` }] : []),
    ...(inevitableBonus > 0 ? [{ source: 'I am Inevitable', essence: inevitableSpent, essenceName: 'Inevitable', detail: `+${inevitableBonus} to hit` }] : []),
    ...(suffering ? [{ source: 'Suffering Strike', reiryoku: 150, detail: 'One use' }] : []),
    ...(fireMagma ? [{ source: 'Tempered By: Fire & Magma', willpower: 250, detail: '+50% output' }] : []),
    ...(dragonRoll ? [{ source: 'Tempered By: Dragon', willpower: 50, detail: '1d500+100 hand-to-hand roll' }] : []),
  ]
  const totalReiryokuCost = costParts.reduce((total, part) => total + (part.reiryoku ?? 0), 0)
  const totalWillpowerCost = costParts.reduce((total, part) => total + (part.willpower ?? 0), 0)
  const totalEssenceCost = costParts.reduce((total, part) => total + (part.essence ?? 0), 0)
  const costTooltip = costParts.length
    ? costParts.map((part) => `${part.source}: ${[part.reiryoku ? `${part.reiryoku} Reiryoku` : '', part.willpower ? `${part.willpower} Willpower` : '', part.essence ? `${part.essence} ${part.essenceName ?? 'Essence'}` : ''].filter(Boolean).join(' + ')} (${part.detail})`).join('\n')
    : 'No selected boost has a listed resource cost.'
  const set = (setter: (next: Toggle) => void, current: Toggle, patch: Partial<Toggle>) => setter({ ...current, ...patch })

  return createPortal(
    <div className="dm-modal-backdrop dm-modal-backdrop-secondary melee-damage-backdrop" onClick={onClose}>
      <section className="dm-character-modal melee-damage-modal" role="dialog" aria-modal="true" aria-labelledby="melee-damage-title" onClick={(event) => event.stopPropagation()}>
        <header className="dm-modal-header">
          <div>
            <p className="eyebrow">Sheet-derived combat calculation</p>
            <h2 id="melee-damage-title">Melee damage</h2>
          </div>
          <button type="button" className="modal-toggle" title="Close" aria-label="Close melee damage" onClick={onClose}><X size={18} /></button>
        </header>

        <div className="melee-damage-source">
          <label>
            Spirit weapon
            <select value={source.id} onChange={(event) => setSourceId(event.currentTarget.value)}>
              {sources.map((item) => <option key={item.id} value={item.id}>{item.weapon.Name} ({item.weapon.Damage})</option>)}
            </select>
          </label>
          <div className="melee-damage-stats">
            <span>{source.attackLabel} {signed(source.attackBase + reseroRollBonus + toHitRuleBonus + willpowerBoost + sylasStationaryBonus + driveBonus + inevitableBonus)}<small>effective to hit</small></span>
            <span>Brawl Mod {signed(stats.brawl + brawlRuleBonus + reseroRollBonus + willpowerBoost + (isSylas ? Math.min(3, stationaryTurns) + (stationaryTurns >= 3 ? 2 : 0) : 0) + driveBonus + inevitableBonus)}<small>combat stat · Brawl/Physical</small></span>
            <span>Base <strong>{source.weapon.Damage}</strong></span>
            <span>Range <strong>{source.weapon.Range || 'Personal'}</strong></span>
          </div>
          <div className="melee-to-hit-rolls" aria-label="Melee to-hit options">
            <RollButton roll={d20Roll(`${source.weapon.Name} attack`, `${source.attackLabel} to hit`, source.attackBase + reseroRollBonus + toHitRuleBonus + willpowerBoost + sylasStationaryBonus + driveBonus + inevitableBonus)} text={`Roll ${source.attackLabel}`} />
            {source.attackLabel !== 'Brawl' && <RollButton roll={d20Roll(`${source.weapon.Name} brawl`, 'Brawl to hit', stats.brawl + reseroRollBonus + brawlRuleBonus + willpowerBoost + (isSylas ? Math.min(3, stationaryTurns) + (stationaryTurns >= 3 ? 2 : 0) : 0) + driveBonus + inevitableBonus)} text="Roll Brawl" />}
            <label className="melee-willpower-boost" title={determination ? focusedTooltip(determination.Name, determination.Details, [/spend willpower to add up to[^.\n]*/i, /each \+1 after the first costs[^.\n]*/i]) : 'Standard Willpower boost: 10 Willpower adds +1 to a roll, maximum +1.'}>
              <span>Increase with Willpower</span>
              <input type="number" min="0" max={willpowerBoostCap} step="1" value={willpowerBoost} onChange={(event) => setWillpowerBoost(Math.max(0, Math.min(willpowerBoostCap, event.currentTarget.valueAsNumber || 0)))} />
              <small>{willpowerBoostCost} Willpower · max +{willpowerBoostCap}</small>
            </label>
            <small>{[
              firstPotentialRollBonus ? `First Resero: +${firstPotentialRollBonus} from ${combatState.storedPotential} stored potential` : '',
              trueRollBonus ? `True: +${trueRollBonus} from ${trueHits} successful attacks` : '',
            ].filter(Boolean).join(' · ') || 'No Resero to-hit bonus active'}</small>
          </div>
        </div>

        <div className="melee-boost-cost" aria-label="Total boost cost" title={costTooltip}>
          <span>Total boost cost</span>
          <strong>{totalReiryokuCost} Reiryoku · {totalWillpowerCost} Willpower{totalEssenceCost > 0 ? ` · ${totalEssenceCost} Essence` : ''}</strong>
          <small>{costParts.length} selected cost source{costParts.length === 1 ? '' : 's'}</small>
        </div>

        {isSylas && <section className="melee-combat-state sylas-combat-state" aria-labelledby="sylas-combat-state-title">
          <h3 id="sylas-combat-state-title">Sylas combat state</h3>
          <label>
            <span>Turns without moving</span>
            <input type="number" min="0" max="3" step="1" value={stationaryTurns} onChange={(event) => setStationaryTurns(Math.max(0, Math.min(3, event.currentTarget.valueAsNumber || 0)))} />
            <small>+{sylasStationaryBonus} to Brawl/Weaponry</small>
          </label>
          <label>
            <span>Drive failure stacks</span>
            <input type="number" min="0" max="5" step="1" value={driveFailures} onChange={(event) => setDriveFailures(Math.max(0, Math.min(5, event.currentTarget.valueAsNumber || 0)))} />
            <small>+{driveBonus} repeated roll · {driveBonus * 10} Willpower</small>
          </label>
          <label>
            <span>Inevitable spent</span>
            <input type="number" min="0" max="5000" step="1000" value={inevitableSpent} onChange={(event) => setInevitableSpent(Math.max(0, Math.min(5000, Math.floor((event.currentTarget.valueAsNumber || 0) / 1000) * 1000)))} />
            <small>+{inevitableBonus} to hit</small>
          </label>
        </section>}

        <section className="melee-resero-section" aria-labelledby="melee-resero-title">
          <header>
            <h3 id="melee-resero-title">Resero</h3>
            <small>{stats.reseroActive ? `${stats.reseroActive.stage} active · ${stats.reseroActive.stages.join(' + ')}` : 'Inactive'}</small>
          </header>
          <div className="melee-resero-summary">
            <span>Damage <strong>{signed(inheritedReseroDamage)}</strong></span>
            <span>To hit <strong>{signed(reseroRollBonus)}</strong></span>
            {inheritedReseroStages.includes('First') && <span>Potential <strong>{combatState.storedPotential} / {stats.resero.maxPotential}</strong></span>}
            {inheritedReseroStages.includes('First') && <span>Mastery <strong>{combatState.mastery}</strong></span>}
          </div>
          {isGymCombat && inheritedReseroStages.includes('First') && <div className="melee-resero-settings">
            <label>
              <span>First Resero Potential</span>
              <input
                type="number"
                min="0"
                max={stats.resero.maxPotential}
                step="1"
                value={combatState.storedPotential}
                onChange={(event) => onCombatStateChange({ storedPotential: Math.max(0, Math.min(stats.resero.maxPotential, event.currentTarget.valueAsNumber || 0)) })}
              />
              <small>{Math.floor(combatState.storedPotential / 500)} tiers</small>
            </label>
            <label>
              <span>First Resero Mastery</span>
              <input
                type="number"
                min="0"
                max="150"
                step="1"
                value={combatState.mastery}
                onChange={(event) => {
                  const mastery = Math.max(0, Math.min(150, Math.floor(event.currentTarget.valueAsNumber || 0)))
                  const maxPotential = 5000 + Math.floor(mastery / 10) * 100
                  onCombatStateChange({ mastery, storedPotential: Math.min(combatState.storedPotential, maxPotential) })
                }}
              />
              <small>release /{stats.resero.potentialDivisor}</small>
            </label>
          </div>}
          <div className="melee-modifier-list">
            {stats.reseroActive && <label className="melee-modifier-row" title={activeReseroDamageTooltip}>
              <input type="checkbox" checked={resero.enabled} title={activeReseroDamageTooltip} onChange={(event) => set(setResero, resero, { enabled: event.currentTarget.checked })} />
              <span><strong>{stats.reseroActive.stage} inherited damage</strong><small>{[
                partialDamageBonus ? `Partial ${signed(partialDamageBonus)}` : '',
                firstDamageBonus ? `First ${signed(firstDamageBonus)}` : '',
              ].filter(Boolean).join(' · ')} · Essence trait applies only to {stats.reseroActive.stage}</small></span>
              <span className="melee-value"><strong>{signed(resero.value)}</strong><small>flat</small></span>
            </label>}
            {hasPotential && <div className="melee-state-action" title={reseroSource('First', [/all potential damage can be released[^.\n]*/i])}>
              <input type="checkbox" checked={releasePotential} title={reseroSource('First', [/all potential damage can be released[^.\n]*/i])} onChange={(event) => setReleasePotential(event.currentTarget.checked)} />
              <span><strong>Release Potential</strong><small>{combatState.storedPotential} stored · {Math.floor(combatState.storedPotential / stats.resero.potentialDivisor)} flat damage at /{stats.resero.potentialDivisor}</small></span>
            </div>}
            {stats.reseroActive?.stage === 'True' && <label className="melee-modifier-row" title={reseroSource('True', [/every attack successfully landed[^.\n]*/i, /capping at \+10 to all to-hit attempts/i])}>
              <input type="checkbox" checked={trueHits > 0} title={reseroSource('True', [/every attack successfully landed[^.\n]*/i, /capping at \+10 to all to-hit attempts/i])} onChange={(event) => onCombatStateChange({ trueHits: event.currentTarget.checked ? 1 : 0 })} />
              <span><strong>True Resero attack chain</strong><small>+1 to all to-hit rolls per successful attack, up to +10</small></span>
              <span className="melee-value"><input type="number" min="0" max="10" step="1" value={trueHits} onChange={(event) => onCombatStateChange({ trueHits: Math.max(0, Math.min(10, event.currentTarget.valueAsNumber || 0)) })} /><small>hits</small></span>
            </label>}
            {stats.reseroActive && toggleableReseroRules.map((rule) => {
              const setting = ruleSettings[rule.id] ?? toggle(rule.value)
              const update = (patch: Partial<Toggle>) => setRuleSettings((current) => ({ ...current, [rule.id]: { ...setting, ...patch } }))
              return <label className="melee-modifier-row" key={rule.id} title={`${rule.kind}: ${rule.source}\n\n${rule.text}`}>
                <input type="checkbox" checked={setting.enabled} title={`${rule.kind}: ${rule.source}\n\n${rule.text}`} onChange={(event) => update({ enabled: event.currentTarget.checked })} />
                <span><strong>{rule.source}: {rule.label}</strong><small>{rule.target === 'damageMultiplier' ? 'damage multiplier' : rule.target === 'damageFlat' ? 'flat damage' : 'to hit'}</small></span>
                <span className="melee-value"><input type="number" step={rule.target === 'damageMultiplier' ? '0.05' : '1'} value={setting.value} onChange={(event) => {
                  const next = event.currentTarget.valueAsNumber
                  if (Number.isFinite(next)) update({ value: next })
                }} /><small>{rule.target === 'damageMultiplier' ? 'x' : 'value'}</small></span>
              </label>
            })}
          </div>
        </section>

        {isGymCombat && <section className="melee-combat-state" aria-labelledby="melee-combat-state-title">
          <h3 id="melee-combat-state-title">Gym combat state</h3>
          <label>
            <span>Snowball charge stock</span>
            <input type="number" min="0" step="1" value={combatState.snowballCharges} onChange={(event) => onCombatStateChange({ snowballCharges: Math.max(0, Math.floor(event.currentTarget.valueAsNumber || 0)) })} />
            <small>current charges</small>
          </label>
          {chargeDamage > 0 && <div className="melee-state-action" title={weaponSource([/charges can be used[^.\n]*additional \+\d+ flat damage/i, /for every (?:attack )?countered[^.\n]*/i])}>
            <input type="checkbox" checked={charges.enabled} title={weaponSource([/charges can be used[^.\n]*additional \+\d+ flat damage/i])} onChange={(event) => set(setCharges, charges, { enabled: event.currentTarget.checked })} />
            <span><strong>Apply charges</strong><small>{signed(chargeDamage)} damage each, max {maxCharges} per strike</small></span>
            <input type="number" min="0" max={Math.min(maxCharges, combatState.snowballCharges)} step="1" value={charges.value} aria-label="Snowball charges applied to attack" onChange={(event) => set(setCharges, charges, { value: Math.max(0, Math.min(maxCharges, combatState.snowballCharges, event.currentTarget.valueAsNumber || 0)) })} />
          </div>}
        </section>}

        <div className="melee-damage-result" aria-live="polite">
          <div>
            <small>Damage formula</small>
            <strong>{damageFormula}</strong>
            {maximum !== null && <span>Maximum {Number.isInteger(maximum) ? maximum : maximum.toFixed(1)}</span>}
          </div>
          <RollButton roll={{ ...source.roll, formula: damageFormula }} text="Roll damage" />
        </div>

        <section className="melee-modifier-section" aria-labelledby="sheet-modifiers-title">
          <h3 id="sheet-modifiers-title">Sheet modifiers</h3>
          <div className="melee-modifier-list">
            {tileDamage > 0 && <label className="melee-modifier-row" title={weaponSource([/dealing \+\d+ damage for every tile[^.\n]*/i])}>
              <input type="checkbox" checked={tiles.enabled} title={weaponSource([/dealing \+\d+ damage for every tile[^.\n]*/i])} onChange={(event) => set(setTiles, tiles, { enabled: event.currentTarget.checked })} />
              <span><strong>Extension distance</strong><small>{signed(tileDamage)} damage for every crossed tile</small></span>
              <span className="melee-value"><input type="number" min="0" max="10" step="1" value={tiles.value} onChange={(event) => set(setTiles, tiles, { value: Math.max(0, event.currentTarget.valueAsNumber || 0) })} /><small>tiles</small></span>
            </label>}
            {targetDamage > 0 && <label className="melee-modifier-row" title={weaponSource([/every additional target hit[^.\n]*stacking \+\d+ damage/i])}>
              <input type="checkbox" checked={extraTargets.enabled} title={weaponSource([/every additional target hit[^.\n]*stacking \+\d+ damage/i])} onChange={(event) => set(setExtraTargets, extraTargets, { enabled: event.currentTarget.checked })} />
              <span><strong>Additional targets</strong><small>{signed(targetDamage)} stacking damage after the first target</small></span>
              <span className="melee-value"><input type="number" min="0" step="1" value={extraTargets.value} onChange={(event) => set(setExtraTargets, extraTargets, { value: Math.max(0, event.currentTarget.valueAsNumber || 0) })} /><small>targets</small></span>
            </label>}
            {isSylas && source.weapon.Name === 'Gankiba' && <label className="melee-modifier-row" title={weaponSource([/sundered marks[^.\n]*/i, /250 bonus damage/i])}>
              <input type="checkbox" checked={sunderMarks.enabled} title={weaponSource([/sundered marks[^.\n]*/i])} onChange={(event) => set(setSunderMarks, sunderMarks, { enabled: event.currentTarget.checked })} />
              <span><strong>Trigger Sundered marks</strong><small>20 base + 5 per additional mark · 10 marks = 250</small></span>
              <span className="melee-value"><input type="number" min="0" max="10" step="1" value={sunderMarks.value} onChange={(event) => set(setSunderMarks, sunderMarks, { value: Math.max(0, Math.min(10, Math.floor(event.currentTarget.valueAsNumber || 0))) })} /><small>marks</small></span>
            </label>}
            {isSylas && has(techniques, /Flurry of Strikes/i) && <label className="melee-modifier-row" title={techniqueSource(/Flurry of Strikes/i, [/roll 1d3\+1[^.\n]*/i, /use the result to apply that many strikes/i])}>
              <input type="checkbox" checked={flurryStrikes.enabled} title={techniqueSource(/Flurry of Strikes/i, [/roll 1d3\+1/i])} onChange={(event) => set(setFlurryStrikes, flurryStrikes, { enabled: event.currentTarget.checked })} />
              <span><strong>Flurry of Strikes</strong><small>Apply the rolled 1d3+1 result as repeated strikes</small></span>
              <span className="melee-value"><input type="number" min="1" max="4" step="1" value={flurryStrikes.value} onChange={(event) => set(setFlurryStrikes, flurryStrikes, { value: Math.max(1, Math.min(4, Math.floor(event.currentTarget.valueAsNumber || 1))) })} /><small>strikes</small></span>
            </label>}
            {isSylas && has(techniques, /Standard Bearer/i) && <label className="melee-modifier-row" title={techniqueSource(/Standard Bearer/i, [/strike with[^.\n]*weapon damage[^.\n]*reiryoku investment\/2/i, /additional \+50% damage[^.\n]*6 individual souls/i])}>
              <input type="checkbox" checked={standardBearer.enabled} onChange={(event) => {
                const enabled = event.currentTarget.checked
                setStandardBearer((current) => ({ ...current, enabled }))
              }} />
              <span><strong>Standard Bearer</strong><small>Weapon damage + Reiryoku/2 · +50% above 6 contributors</small></span>
              <span className="melee-value melee-value-pair">
                <span><input type="number" min="0" step="1" value={standardBearer.reiryoku} onChange={(event) => {
                  const reiryoku = Math.max(0, event.currentTarget.valueAsNumber || 0)
                  setStandardBearer((current) => ({ ...current, reiryoku }))
                }} /><small>Rei</small></span>
                <span><input type="number" min="0" step="1" value={standardBearer.contributors} onChange={(event) => {
                  const contributors = Math.max(0, event.currentTarget.valueAsNumber || 0)
                  setStandardBearer((current) => ({ ...current, contributors }))
                }} /><small>souls</small></span>
              </span>
            </label>}
            {has(techniques, /Concentrated Force/i) && <ModifierCheck checked={concentrated} onChange={setConcentrated} title="Concentrated Force" detail="Spirit weapon damage x1.5" source={techniqueSource(/Concentrated Force/i, [/amplifies the damage dealt by his spirit weapon by 1\.5x/i])} />}
            {has(techniques, /Critical Strike/i) && <ModifierCheck checked={critical} onChange={setCritical} title="Critical Strike" detail={isSylas ? `x${criticalStageMultiplier} at ${stats.reseroActive?.stage ?? 'No'} Resero · ${criticalCost} Reiryoku` : 'Counter-attack damage x2'} source={techniqueSource(/Critical Strike/i, [/deal double damage during counter-attacks/i, /damage is increased[^.\n]*(?:partial|first|true)[^.\n]*/i])} />}
            {hasSuffering && <ModifierCheck checked={suffering} onChange={setSuffering} title="Suffering Strike" detail="Damage +50%" source={techniqueSource(/Suffering Strike/i, [/damage[^.\n]*\+50% for 1d2 turns/i])} />}
            {hasSuffering && suffering && <label className="melee-modifier-row" title={techniqueSource(/Suffering Strike/i, [/increase the total damage of the next suffering strike by 50%/i])}>
              <input type="checkbox" checked={sufferingEscalation.enabled} title={techniqueSource(/Suffering Strike/i, [/increase the total damage of the next suffering strike by 50%/i])} onChange={(event) => set(setSufferingEscalation, sufferingEscalation, { enabled: event.currentTarget.checked })} />
              <span><strong>Suffering Strike escalation</strong><small>Additional +50% for each triggered counter</small></span>
              <span className="melee-value"><input type="number" min="0" step="1" value={sufferingEscalation.value} onChange={(event) => set(setSufferingEscalation, sufferingEscalation, { value: Math.max(0, event.currentTarget.valueAsNumber || 0) })} /><small>triggers</small></span>
            </label>}
            {has(techniques, /Tempered By: Fire & Magma/i) && <ModifierCheck checked={fireMagma} onChange={setFireMagma} title="Fire & Magma tempering" detail="Spend 250 Willpower for +50% on a Rei- or Reiryoku-based attack" source={techniqueSource(/Tempered By: Fire & Magma/i, [/spend 250 willpower[^.\n]*increase the output[^.\n]*50%/i])} />}
            {dragonApplies && <ModifierCheck checked={dragonRoll} onChange={setDragonRoll} title="Dragon damage roll" detail="Spend 50 Willpower to replace hand-to-hand damage with 1d500+100" source={techniqueSource(/Tempered By: Dragon/i, [/for 50 willpower[^.\n]*1d500\+100/i])} />}
            {hasPounce && <label className="melee-modifier-row" title={techniqueSource(/Tempered by Beast/i, [/pounce for a minor action[^.\n]*/i, /\+5% damage per tile crossed[^.\n]*/i, /costing 10 willpower per tile[^.\n]*/i])}>
              <input type="checkbox" checked={pounce.enabled} title={techniqueSource(/Tempered by Beast/i, [/pounce for a minor action[^.\n]*/i])} onChange={(event) => set(setPounce, pounce, { enabled: event.currentTarget.checked })} />
              <span><strong>Pounce distance</strong><small>+5% damage per tile · 20 Willpower per tile</small></span>
              <span className="melee-value"><input type="number" min="0" max="10" step="1" value={pounce.value} onChange={(event) => set(setPounce, pounce, { value: Math.max(0, Math.min(10, Math.floor(event.currentTarget.valueAsNumber || 0))) })} /><small>tiles · {pounce.enabled && pounce.value > 0 ? `+${pounce.value * 5}%` : 'off'}</small></span>
            </label>}
          </div>
        </section>

        {nonReseroRules.length > 0 && <section className="melee-modifier-section" aria-labelledby="saved-rule-modifiers-title">
          <h3 id="saved-rule-modifiers-title">Saved sheet mechanics</h3>
          <div className="melee-modifier-list">
            {nonReseroRules.map((rule) => {
              const setting = ruleSettings[rule.id] ?? toggle(rule.value)
              const update = (patch: Partial<Toggle>) => setRuleSettings((current) => ({ ...current, [rule.id]: { ...setting, ...patch } }))
              return <label className="melee-modifier-row" key={rule.id} title={`${rule.kind}: ${rule.source}\n\n${rule.text}`}>
                <input type="checkbox" checked={setting.enabled} title={`${rule.kind}: ${rule.source}\n\n${rule.text}`} onChange={(event) => update({ enabled: event.currentTarget.checked })} />
                <span><strong>{rule.source}: {rule.label}</strong><small>{rule.kind} · {rule.target === 'damageMultiplier' ? 'damage multiplier' : rule.target === 'damageFlat' ? 'flat damage' : 'to hit'}</small></span>
                <span className="melee-value"><input type="number" step={rule.target === 'damageMultiplier' ? '0.05' : '1'} value={setting.value} onChange={(event) => {
                  const next = event.currentTarget.valueAsNumber
                  if (Number.isFinite(next)) update({ value: next })
                }} /><small>{rule.target === 'damageMultiplier' ? 'x' : 'value'}</small></span>
              </label>
            })}
          </div>
        </section>}

        {passiveRules.length > 0 && <section className="melee-passive-section" aria-labelledby="melee-passive-title">
          <h3 id="melee-passive-title">Passive effects</h3>
          <div className="melee-passive-list">
            {passiveRules.map((rule) => <div className="melee-passive-row" key={rule.id} title={`${rule.kind}: ${rule.source}\n\n${rule.text}`}>
              <span><strong>{rule.source}</strong><small>{rule.source.startsWith('Refined Handling') ? 'Determined by current Resero state' : 'Always active at current mastery'}</small></span>
              <strong>{rule.target === 'damageMultiplier' ? `x${rule.value}` : signed(rule.value)}</strong>
            </div>)}
          </div>
        </section>}

        <section className="melee-modifier-section" aria-labelledby="custom-modifiers-title">
          <h3 id="custom-modifiers-title">Temporary modifiers</h3>
          <div className="melee-modifier-list">
            <label className="melee-modifier-row" title="User-entered temporary modifier. No saved sheet rule source.">
              <input type="checkbox" checked={customFlat.enabled} title="User-entered temporary modifier. No saved sheet rule source." onChange={(event) => set(setCustomFlat, customFlat, { enabled: event.currentTarget.checked })} />
              <span><strong>Flat damage</strong><small>Situational bonus or penalty</small></span>
              <span className="melee-value"><input type="number" value={customFlat.value} onChange={(event) => set(setCustomFlat, customFlat, { value: event.currentTarget.valueAsNumber || 0 })} /><small>damage</small></span>
            </label>
            <label className="melee-modifier-row" title="User-entered temporary modifier. No saved sheet rule source.">
              <input type="checkbox" checked={customPercent.enabled} title="User-entered temporary modifier. No saved sheet rule source." onChange={(event) => set(setCustomPercent, customPercent, { enabled: event.currentTarget.checked })} />
              <span><strong>Percentage</strong><small>Applied after flat damage and sheet multipliers</small></span>
              <span className="melee-value"><input type="number" min="-100" step="5" value={customPercent.value} onChange={(event) => set(setCustomPercent, customPercent, { value: event.currentTarget.valueAsNumber || 0 })} /><small>percent</small></span>
            </label>
          </div>
        </section>
      </section>
    </div>,
    document.body,
  )
}

function ModifierCheck({ checked, onChange, title, detail, source }: { checked: boolean; onChange: (value: boolean) => void; title: string; detail: string; source?: string }) {
  return <label className="melee-modifier-row" title={source}>
    <input type="checkbox" checked={checked} title={source} onChange={(event) => onChange(event.currentTarget.checked)} />
    <span><strong>{title}</strong><small>{detail}</small></span>
    <span className="melee-modifier-state">{checked ? 'On' : 'Off'}</span>
  </label>
}
