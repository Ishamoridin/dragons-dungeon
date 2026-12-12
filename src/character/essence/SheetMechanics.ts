import type { EssenceCharacterData, EssenceResero } from './EssenceTypes'

export type SheetRuleSourceKind = 'Technique' | 'Resero' | 'Other Note'
export type SheetRuleTarget = 'toHit' | 'damageFlat' | 'damageMultiplier'
export type SheetRuleModifier = {
  id: string
  kind: SheetRuleSourceKind
  source: string
  target: SheetRuleTarget
  value: number
  label: string
  text: string
  attackMode?: 'brawl' | 'weaponry'
  rollScope?: string
  rollTargets?: string[]
  rollType?: 'all' | 'attack'
}

type RuleSource = { id: string; kind: SheetRuleSourceKind; source: string; text: string; stage?: EssenceResero['Stage'] }

const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
const signed = (value: number) => value >= 0 ? `+${value}` : String(value)
const RESERO_ORDER: EssenceResero['Stage'][] = ['Partial', 'First', 'True']
const EXPLICITLY_HANDLED = /Concentrated Force|Critical Strike|Suffering Strike|Phantom Wield|Flurry of Strikes|Standard Bearer|I am Inevitable|Tempered by Beast|Tempered by Drive|Tempered by Determination|Tempered by Insight|Tempered By:\s*Fire & Magma|Tempered By:\s*Gloom|Divine Sign\s*-\s*Body|Current Title:|Snowball:\s*Realised Potential|Snowball:\s*Avalanche|Snowball\s*-\s*Overrun/i
const NON_MELEE_MECHANICS = /Trickster Tracking|Creative Cluster|Re-Layered Defense/i
const SPELL_ONLY_MECHANICS = /Recursive Casting|Recursive Collapse/i

export function splitEssenceTrait(details: string): { body: string; trait: string | null } {
  const match = /(?:^|\n)\s*Essence trait:\s*/i.exec(details)
  if (!match) return { body: details.trim(), trait: null }
  const body = details.slice(0, match.index).trim()
  const trait = details.slice(match.index + match[0].length).trim()
  return { body, trait: trait || null }
}

export function sentenceContaining(text: string, index: number): string {
  const before = text.slice(0, index)
  const after = text.slice(index)
  const startBreak = Math.max(before.lastIndexOf('.'), before.lastIndexOf(';'), before.lastIndexOf('\n'))
  const nextBreak = after.search(/[.;\n]/)
  const end = nextBreak >= 0 ? index + nextBreak + 1 : text.length
  return text.slice(startBreak + 1, end).replace(/\s+/g, ' ').trim()
}

export function focusedTooltip(source: string, text: string, patterns: RegExp[]): string {
  const excerpts = patterns.flatMap((pattern) => {
    const flags = pattern.flags.replace(/[gy]/g, '')
    const global = new RegExp(pattern.source, `${flags}g`)
    return [...text.matchAll(global)].map((match) => sentenceContaining(text, match.index ?? 0))
  })
  const unique = [...new Set(excerpts.filter(Boolean))]
  return `${source}${unique.length ? `\n\n${unique.join(' ')}` : ''}`
}

function paragraphAppliesToCharacter(text: string, data: EssenceCharacterData): boolean {
  const categoryRequirement = text.match(/for\s+([^:.]{2,40})\s+wielders?/i)?.[1]?.trim()
  if (categoryRequirement) {
    const categories = [...data.SpiritWeapons.map((weapon) => weapon.Category), data.SpiritWeaponCategory].filter(Boolean).join(' ').toLowerCase()
    if (!categories.includes(categoryRequirement.toLowerCase().replace(/\s+weapon$/i, ''))) return false
  }
  return true
}

export function sheetRuleSources(data: EssenceCharacterData): RuleSource[] {
  return [
    ...data.Techniques.map((technique, index) => ({
      id: `technique:${index}:${slug(technique.Name)}`,
      kind: 'Technique' as const,
      source: technique.Name,
      text: `${technique.Damage}\n${technique.Details}`,
    })),
    ...data.Resero.map((stage) => ({
      id: `resero:${stage.Stage}:${slug(stage.Name)}`,
      kind: 'Resero' as const,
      source: `${stage.Stage} Resero: ${stage.Name}`,
      text: stage.Details,
      stage: stage.Stage,
    })),
    ...data.Notes.map((note, index) => ({
      id: `note:${index}:${slug(note.Title)}`,
      kind: 'Other Note' as const,
      source: note.Title,
      text: note.Body,
    })),
  ]
}

export function sheetRuleModifiers(data: EssenceCharacterData, activeStage: EssenceResero['Stage'] | null): SheetRuleModifier[] {
  const modifiers: SheetRuleModifier[] = []
  const activeIndex = activeStage ? RESERO_ORDER.indexOf(activeStage) : -1
  for (const source of sheetRuleSources(data)) {
    if (source.kind === 'Resero' && (!source.stage || RESERO_ORDER.indexOf(source.stage) > activeIndex)) continue
    if (/^Tempered by Beast$/i.test(source.source)) {
      const match = /\+(\d+)\s+to\s+all\s+Strength\s+and\s+Constitution\s+rolls/i.exec(source.text)
      if (match) modifiers.push({
        id: `${source.id}:strength-rolls`, kind: source.kind, source: source.source, target: 'toHit',
        value: Number(match[1]), label: `+${match[1]} to Strength and Constitution rolls`,
        text: sentenceContaining(source.text, match.index), rollScope: 'strength', rollTargets: ['strength', 'constitution'], rollType: 'all',
      })
      continue
    }
    if (/Divine Sign\s*-\s*Body/i.test(source.source)) {
      const progress = Number(source.text.match(/current progress[^:]*:\s*(\d+)\s*\/\s*100/i)?.[1] ?? 0)
      if (progress >= 15 && /Brawl damage[^\n]*\+100/i.test(source.text)) {
        modifiers.push({
          id: `${source.id}:brawl-15`, kind: source.kind, source: source.source, target: 'damageFlat',
          value: 100, label: '+100 Brawl damage (Mastery 15)', text: sentenceContaining(source.text, source.text.search(/15\s*-\s*The user's Brawl damage/i)), attackMode: 'brawl',
        })
      }
      continue
    }
    if (EXPLICITLY_HANDLED.test(source.source) || NON_MELEE_MECHANICS.test(source.source) || (source.kind === 'Technique' && SPELL_ONLY_MECHANICS.test(source.source))) continue
    if (/^Refined Handling$/i.test(source.source)) {
      if (!activeStage) continue
      const values: Record<EssenceResero['Stage'], number> = { Partial: 50, First: 100, True: 250 }
      modifiers.push({
        id: `${source.id}:resero-stage`, kind: source.kind, source: source.source, target: 'damageFlat',
        value: values[activeStage], label: `+${values[activeStage]} damage at ${activeStage} Resero`, text: sentenceContaining(source.text, source.text.search(/for each successive stage of Resero enabled/i)),
      })
      continue
    }
    const paragraphs = source.text.split(/\n\s*\n/).map((text) => text.replace(/\s+/g, ' ').trim()).filter(Boolean)
    for (const [paragraphIndex, text] of paragraphs.entries()) {
      if (!paragraphAppliesToCharacter(text, data)) continue
      let match: RegExpMatchArray | null
      const base = `${source.id}:${paragraphIndex}`

      match = text.match(/(?:additional|bonus|extra|deal|deals|add|adds|gain|gains)?\s*\+(\d+(?:\.\d+)?)\s*(?:flat\s*)?damage\b/i)
      if (match) modifiers.push({ id: `${base}:damage-flat`, kind: source.kind, source: source.source, target: 'damageFlat', value: Number(match[1]), label: `+${match[1]} damage`, text: sentenceContaining(text, match.index ?? 0) })

      match = text.match(/\+(\d+(?:\.\d+)?)\s*%\s*(?:to|additional)?\s*(?:total\s*)?damage|(?:increase|increased|boost|boosted|amplif(?:y|ies|ied))[^.]*?(?:damage[^.]*?)?\+(\d+(?:\.\d+)?)\s*%|(?:increase|increased|boost|boosted|amplif(?:y|ies|ied))[^.]*?damage[^.]*?(\d+(?:\.\d+)?)\s*%/i)
      if (match) {
        const percent = Number(match[1] ?? match[2] ?? match[3])
        modifiers.push({ id: `${base}:damage-percent`, kind: source.kind, source: source.source, target: 'damageMultiplier', value: 1 + percent / 100, label: `Damage +${percent}%`, text: sentenceContaining(text, match.index ?? 0) })
      }

      const doubleMatch = /\bdouble(?:d)?\s+(?:(?:the|all|total)\s+)*damage\b/i.exec(text)
      if (doubleMatch) {
        modifiers.push({ id: `${base}:damage-double`, kind: source.kind, source: source.source, target: 'damageMultiplier', value: 2, label: 'Damage x2', text: sentenceContaining(text, doubleMatch.index) })
      }

      match = text.match(/\b(?:damage|output)[^.]{0,60}?\bx\s*(\d+(?:\.\d+)?)\b/i)
      if (match) modifiers.push({ id: `${base}:damage-scale`, kind: source.kind, source: source.source, target: 'damageMultiplier', value: Number(match[1]), label: `Damage x${match[1]}`, text: sentenceContaining(text, match.index ?? 0) })

      match = text.match(/([+-])(\d+(?:\.\d+)?)\s+to\s+([a-z][a-z /&,-]*?)\s+(?:to-hit|attack|rolls?|actions?)\b/i)
      if (match) {
        const value = Number(`${match[1]}${match[2]}`)
        const scopeText = match[3]
        const targets = ['brawl', 'weaponry', 'ranged', 'physical', 'mental', 'spiritual', 'social', 'dodge', 'defence', 'defense', 'initiative', 'strength', 'constitution', 'agility', 'intelligence', 'wisdom', 'resolve', 'presence', 'manipulation', 'composure', 'reiryoku', 'reiatsu', 'reishi', 'skills', 'attributes', 'casting']
          .filter((target) => new RegExp(`\\b${target}\\b`, 'i').test(scopeText))
        if (/\bcon\b/i.test(scopeText)) targets.push('constitution')
        if (/\brei based\b/i.test(scopeText)) targets.push('rei')
        if (/\ball\b/i.test(scopeText) && !targets.some((target) => !['physical', 'mental', 'spiritual', 'social'].includes(target))) targets.push('all')
        if (!targets.length && /^(?:all|their|a|any)$/i.test(scopeText.trim())) targets.push('all')
        const normalizedTargets = [...new Set(targets.map((target) => target === 'defence' ? 'defense' : target === 'social' ? 'spiritual' : target))]
        if (normalizedTargets.length) modifiers.push({
          id: `${base}:to-hit`, kind: source.kind, source: source.source, target: 'toHit', value,
          label: `${signed(value)} to applicable rolls`, text: sentenceContaining(text, match.index ?? 0), rollScope: normalizedTargets[0], rollTargets: normalizedTargets,
          rollType: /\bto-hit\b|\battacks?\b/i.test(text) ? 'attack' : 'all',
        })
      }

      match = text.match(/\brolls?\s+(?:all\s+)?(?:skills?\s*(?:and|&)\s*attributes?|attributes?\s*(?:and|&)\s*skills?)\s+with\s+(?:a\s+)?([+-])(\d+(?:\.\d+)?)/i)
      if (match) {
        const value = Number(`${match[1]}${match[2]}`)
        modifiers.push({
          id: `${base}:skill-attribute-roll`, kind: source.kind, source: source.source, target: 'toHit', value,
          label: `${signed(value)} to skills and attributes`, text: sentenceContaining(text, match.index ?? 0), rollScope: 'skills', rollTargets: ['skills', 'attributes'], rollType: 'all',
        })
      }
    }
  }
  return modifiers.filter((modifier, index, all) => all.findIndex((item) => item.id === modifier.id) === index)
}

export type MovementPart = { source: string; label: string; value: number }

export function movementFor(data: EssenceCharacterData, activeStage: EssenceResero['Stage'] | null, nearbyZodiac = 0): { total: number; parts: MovementPart[] } {
  const sources = [
    ...data.Techniques.map((technique) => ({ source: `Technique: ${technique.Name}`, text: technique.Details })),
    ...data.Resero
      .filter((stage) => activeStage && RESERO_ORDER.indexOf(stage.Stage) <= RESERO_ORDER.indexOf(activeStage))
      .map((stage) => ({ source: `${stage.Stage} Resero: ${stage.Name}`, text: stage.Details })),
    ...data.Notes.map((note) => ({ source: `Other Note: ${note.Title}`, text: note.Body })),
    { source: `Zodiac of ${data.Zodiac.Essence}`, text: data.Zodiac.Passive },
  ]
  const bases = sources.flatMap(({ source, text }) => {
    const match = /(?:ability to|can)\s+move\s+(\d+)\s+tiles?/i.exec(text)
    return match ? [{ source, label: `Base ${match[1]} tiles`, value: Number(match[1]) }] : []
  })
  const base = Math.max(5, ...bases.map((part) => part.value))
  const parts: MovementPart[] = base > 5
    ? bases.filter((part) => part.value === base)
    : [{ source: 'Standard movement', label: 'Base 5 tiles', value: 5 }]
  let total = base
  for (const { source, text } of sources) {
    const matches = [
      ...text.matchAll(/(?:permanent\s+)?\+(\d+)\s+(?:to\s+)?movement(?:\s+(?:distance|range|speed))?/gi),
      ...text.matchAll(/(?:extend|increase)\s+movement\s+(?:distance|range|speed)\s+by\s+\+?(\d+)/gi),
      ...text.matchAll(/(?:granting|gain|gains)[^.\n]*?\+(\d+)\s+(?:movement|move)\s+(?:distance|range|speed)/gi),
    ]
    const seen = new Set<string>()
    for (const match of matches) {
      const value = Number(match[1])
      const key = `${match.index}:${match[0].toLowerCase()}`
      if (!value || seen.has(key)) continue
      seen.add(key)
      const sameValueNearby = parts.some((part) => part.source === source && part.value === value)
      if (sameValueNearby) continue
      parts.push({ source, label: `+${value} tiles`, value })
      total += value
    }
    for (const match of text.matchAll(/\+(\d+)%\s+(?:to\s+)?move(?:ment)?\s+distance/gi)) {
      const percent = Number(match[1])
      const value = total * percent / 100
      parts.push({ source, label: `+${percent}% (${value} tiles)`, value })
      total += value
    }
  }
  const spireBonus = Math.max(0, Math.floor(nearbyZodiac))
  if (spireBonus && data.Notes.some((note) => /Spire-Kin Tower Captain/i.test(note.Title))) {
    parts.push({ source: 'Other Note: Spire-Kin Tower Captain', label: `+${spireBonus} nearby Zodiac`, value: spireBonus })
    total += spireBonus
  }
  return { total, parts }
}

export type RollTarget = { name: string; group?: string; aliases?: string[]; kind?: 'general' | 'attack' }

const normalizeRollTarget = (value: string) => {
  const normalized = value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '')
  if (normalized === 'skills') return 'skill'
  if (normalized === 'attributes') return 'attribute'
  return normalized
}

export function rollModifiersFor(rules: SheetRuleModifier[], target: RollTarget): SheetRuleModifier[] {
  const aliases = new Set([target.name, target.group, ...(target.aliases ?? [])].filter(Boolean).map((value) => normalizeRollTarget(value!)))
  return rules.filter((rule) => {
    if (rule.target !== 'toHit') return false
    if (rule.rollType === 'attack' && target.kind !== 'attack') return false
    const scopes = rule.rollTargets?.length ? rule.rollTargets : [rule.rollScope ?? 'all']
    return scopes.includes('all') || scopes.some((scope) => aliases.has(normalizeRollTarget(scope)))
  })
}
