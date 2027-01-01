import type { EssenceCharacterData } from './EssenceTypes'

export type DamageTypeDefense = {
  damageType: string
  modifier: number
  conditional: boolean
  sources: { source: string; value: number; context?: string }[]
}

const DAMAGE_TYPES = [
  'Physical', 'Willpower', 'Reiryoku', 'Reiatsu', 'True', 'Fire', 'Magma', 'Reishi',
  'Light', 'Entropy', 'Evil', 'Piercing', 'Slashing', 'Blunt', 'Reiryoku-based', 'Reiatsu-based',
  'Reishi-based', 'Holy', 'Shadow', 'Cold', 'Lightning', 'Wind', 'Earth', 'Water'
]

function extractDamageModifiers(text: string): { type: string; value: number; context: string }[] {
  const results: { type: string; value: number; context: string }[] = []

  for (const dmgType of DAMAGE_TYPES) {
    const patterns = [
      new RegExp(`(?:takes?|suffers?|receives?|deals?)\\s+(?:only\\s+)?(-?\\d+)%\\s+(?:\\w+\\s+)*${dmgType}\\s+damage`, 'gi'),
      new RegExp(`${dmgType}\\s+damage[^.]*?(-?\\d+)%`, 'gi'),
      new RegExp(`(?:reduced|increased|halved|doubled|tripled|resist|immune|vulnerable)\\s+(?:to\\s+)?${dmgType}`, 'gi'),
    ]

    for (const pattern of patterns) {
      let match
      while ((match = pattern.exec(text)) !== null) {
        const value = match[1] ? Number(match[1]) : 0
        if (value !== 0) {
          const context = text.substring(Math.max(0, match.index - 50), Math.min(text.length, match.index + 100)).trim()
          results.push({ type: dmgType, value, context })
        }
      }
    }

    if (/immune\s+to\s+(?:all\s+)?.*?damage/i.test(text) && text.includes(dmgType)) {
      results.push({ type: dmgType, value: 100, context: 'Immunity detected' })
    }
  }

  return results
}

export function detectDamageDefenses(data: EssenceCharacterData, activeStages: string[]): DamageTypeDefense[] {
  const defenseMap = new Map<string, DamageTypeDefense>()

  const processText = (text: string | undefined, source: string) => {
    if (!text) return
    const mods = extractDamageModifiers(text)
    for (const mod of mods) {
      const key = mod.type.toLowerCase()
      const existing = defenseMap.get(key) ?? {
        damageType: mod.type,
        modifier: 0,
        conditional: false,
        sources: []
      }
      existing.sources.push({ source, value: mod.value, context: mod.context })
      existing.conditional = existing.conditional || mod.context.length > 20
      if (Math.abs(mod.value) > Math.abs(existing.modifier)) {
        existing.modifier = mod.value
      }
      defenseMap.set(key, existing)
    }
  }

  processText(data.Concept, 'Character concept')
  data.Notes.forEach(note => processText(note.Body, `Note: ${note.Title}`))
  processText(data.Zodiac.Passive, `Zodiac: ${data.Zodiac.Essence}`)
  processText(data.Zodiac.Active, `Zodiac: ${data.Zodiac.Essence}`)

  data.Techniques.forEach(tech => {
    processText(tech.Details, `Technique: ${tech.Name}`)
    processText(tech.Damage, `Technique: ${tech.Name}`)
    processText(tech.PassiveEffect, `Technique: ${tech.Name}`)
    processText(tech.ActiveEffect, `Technique: ${tech.Name}`)
  })

  data.SpiritWeapons.forEach(weapon => {
    processText(weapon.Details, `Spirit Weapon: ${weapon.Name || weapon.Category}`)
    processText(weapon.Damage, `Spirit Weapon: ${weapon.Name || weapon.Category}`)
    processText(weapon.Pact.Effect, `Spirit Weapon: ${weapon.Name || weapon.Category}`)
    processText(weapon.Curse.Effect, `Spirit Weapon: ${weapon.Name || weapon.Category}`)
  })

  data.Resero.forEach(stage => {
    const isActive = activeStages.includes(stage.Stage)
    processText(stage.Details, `${stage.Stage} Resero: ${stage.Name}${isActive ? ' (Active)' : ''}`)
  })

  data.Spells.forEach(spell => {
    processText(spell.Effect, `${spell.Path}: ${spell.Name}`)
  })

  ;(data.Statuses ?? []).forEach(status => {
    processText(status.Rules, `Status: ${status.Name}`)
  })
  ;(data.Injuries ?? []).forEach(injury => {
    processText(injury.Result, `Injury: ${injury.Name || injury.Location}`)
  })

  data.Essences.forEach(essence => {
    (essence.Markers ?? []).forEach(marker => {
      processText(marker, `Essence: ${essence.Name}`)
    })
  })

  return Array.from(defenseMap.values()).sort((a, b) => {
    const aAbs = Math.abs(a.modifier)
    const bAbs = Math.abs(b.modifier)
    return bAbs - aAbs || a.damageType.localeCompare(b.damageType)
  })
}
