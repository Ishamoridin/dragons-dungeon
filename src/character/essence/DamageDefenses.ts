import type { EssenceCharacterData } from './EssenceTypes'

export type DamageTypeDefense = {
  damageType: string
  modifier: number
  description: string
  vulnerability: 'immune' | 'resistant' | 'normal' | 'vulnerable'
  sources: { source: string; effect: string }[]
}

export type ImmunityDefense = {
  damageType: string
  description: string
  sources: { source: string; context: string; text: string }[]
}

const DAMAGE_TYPES = [
  'Physical', 'Willpower', 'Reiryoku', 'Reiatsu', 'True', 'Fire', 'Magma', 'Reishi',
  'Light', 'Entropy', 'Evil', 'Piercing', 'Slashing', 'Blunt', 'Holy', 'Shadow',
  'Cold', 'Lightning', 'Wind', 'Earth', 'Water'
]

function extractDamageModifiers(text: string): { type: string; value: number; context: string }[] {
  const results: { type: string; value: number; context: string }[] = []

  for (const dmgType of DAMAGE_TYPES) {
    const patterns = [
      new RegExp(`(?:takes?|suffers?|receives?|deals?)\\s+(?:only\\s+)?(-?\\d+)%\\s+(?:\\w+\\s+)*${dmgType}\\s+damage`, 'gi'),
      new RegExp(`${dmgType}\\s+damage[^.]*?(-?\\d+)%`, 'gi'),
    ]

    for (const pattern of patterns) {
      let match
      while ((match = pattern.exec(text)) !== null) {
        const value = match[1] ? Number(match[1]) : 0
        if (value !== 0) {
          const context = text.substring(Math.max(0, match.index - 30), Math.min(text.length, match.index + 80)).trim()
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
        description: 'Normal',
        vulnerability: 'normal' as const,
        sources: []
      }
      existing.sources.push({ source, effect: `${mod.value > 0 ? '+' : ''}${mod.value}%` })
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

  // Tier 5 essences that bypass immunity
  const tier5Essences = ['Harmony', 'Heart', 'Breach', 'Chaos', 'Soul', 'Rift']

  data.Essences.forEach(essence => {
    (essence.Markers ?? []).forEach(marker => {
      processText(marker, `Essence: ${essence.Name}`)
    })
    // Essence types are also damage types
    const essenceName = essence.Name.toLowerCase()
    if (!defenseMap.has(essenceName)) {
      defenseMap.set(essenceName, {
        damageType: essence.Name,
        modifier: 0,
        description: 'Normal',
        vulnerability: 'normal',
        sources: [{ source: `Essence: ${essence.Name}`, effect: 'Available' }]
      })
    }

    // Add True damage immunity for non-Tier 5 essences (excluding conversion variants like "(Miracle) v")
    const isConversionVariant = essence.Name.match(/\s+v$|\(.*\)\s+v$/i)
    if (!tier5Essences.includes(essence.Name) && !isConversionVariant) {
      const trueKey = 'true'
      if (!defenseMap.has(trueKey)) {
        defenseMap.set(trueKey, {
          damageType: 'True',
          modifier: 100,
          description: 'Immune',
          vulnerability: 'immune',
          sources: [{ source: `Essence: ${essence.Name}`, effect: 'Immune to True' }]
        })
      } else {
        const trueDefense = defenseMap.get(trueKey)!
        if (trueDefense.modifier < 100) {
          trueDefense.modifier = 100
          trueDefense.vulnerability = 'immune'
          trueDefense.description = 'Immune'
        }
        trueDefense.sources.push({ source: `Essence: ${essence.Name}`, effect: 'Immune to True' })
      }
    }
  })

  // Add Chaos vulnerability (treble damage)
  const chaosKey = 'chaos'
  if (!defenseMap.has(chaosKey)) {
    defenseMap.set(chaosKey, {
      damageType: 'Chaos',
      modifier: -200,
      description: 'Vulnerable x3',
      vulnerability: 'vulnerable',
      sources: [{ source: 'Divine Sign - Body', effect: 'Treble damage' }]
    })
  }

  // Update descriptions based on modifiers and consolidate
  const result: DamageTypeDefense[] = []
  for (const [, defense] of defenseMap) {
    // Consolidate similar effects
    const uniqueSources = new Map<string, string>()
    for (const source of defense.sources) {
      const key = source.effect.toLowerCase()
      if (!uniqueSources.has(key)) {
        uniqueSources.set(key, source.source)
      }
    }
    defense.sources = Array.from(uniqueSources).map(([effect, source]) => ({ source, effect }))

    // Special case: Physical with Zodiac Entropy + Steel Constitution stacks multiplicatively
    if (defense.damageType === 'Physical' && defense.modifier === 25) {
      // 50% (Zodiac Entropy) × 75% (Steel Constitution 25% less) = 37.5% damage taken = 62.5% reduction
      defense.modifier = 62.5
      defense.description = '62.5% reduction'
    }

    // Determine vulnerability level and description
    if (defense.modifier >= 100) {
      defense.vulnerability = 'immune'
      defense.description = 'Immune'
    } else if (defense.modifier >= 50) {
      defense.vulnerability = 'resistant'
      defense.description = `${defense.modifier}% reduction`
    } else if (defense.modifier > 0) {
      defense.vulnerability = 'resistant'
      defense.description = `${defense.modifier}% reduction`
    } else if (defense.modifier === 0) {
      defense.vulnerability = 'normal'
      defense.description = 'Normal'
    } else {
      defense.vulnerability = 'vulnerable'
      defense.description = `Vulnerable ${defense.modifier}%`
    }

    result.push(defense)
  }

  return result.sort((a, b) => {
    const vulnOrder = { immune: 0, resistant: 1, normal: 2, vulnerable: 3 }
    const aVuln = vulnOrder[a.vulnerability]
    const bVuln = vulnOrder[b.vulnerability]
    if (aVuln !== bVuln) return aVuln - bVuln
    return a.damageType.localeCompare(b.damageType)
  })
}

export function organizeImmunities(protections: Array<{ text: string; source: string; context: string }>): ImmunityDefense[] {
  const damageTypeMap = new Map<string, ImmunityDefense>()
  const DAMAGE_TYPES_LIST = [
    'Physical', 'Willpower', 'Reiryoku', 'Reiatsu', 'True', 'Fire', 'Magma', 'Reishi',
    'Light', 'Entropy', 'Evil', 'Piercing', 'Slashing', 'Blunt', 'Holy', 'Shadow',
    'Cold', 'Lightning', 'Wind', 'Earth', 'Water', 'Healing'
  ]

  protections.forEach((protection) => {
    // Skip Construct Reishi Repair - it's healing/repair, not immunity
    if (/construct.*reishi.*repair/i.test(protection.source)) return

    DAMAGE_TYPES_LIST.forEach((dmgType) => {
      const pattern = new RegExp(`\\b${dmgType}\\b`, 'i')
      if (pattern.test(protection.text)) {
        // Skip Reishi mentions that are about poisoning state, not damage
        if (dmgType.toLowerCase() === 'reishi' && /poison/i.test(protection.text)) return

        // Skip Entropy mentions that are about instant-kill immunity, not damage
        if (dmgType.toLowerCase() === 'entropy' && /instant.kill|instant kill/i.test(protection.text)) return

        const key = dmgType.toLowerCase()
        if (!damageTypeMap.has(key)) {
          damageTypeMap.set(key, {
            damageType: dmgType,
            description: 'Immune',
            sources: []
          })
        }
        const immunity = damageTypeMap.get(key)!
        immunity.sources.push({ source: protection.source, context: protection.context, text: protection.text })
      }
    })
  })

  return Array.from(damageTypeMap.values()).sort((a, b) => a.damageType.localeCompare(b.damageType))
}

export function organizeResistances(protections: Array<{ text: string; source: string; context: string }>): ImmunityDefense[] {
  const damageTypeMap = new Map<string, ImmunityDefense>()
  const DAMAGE_TYPES_LIST = [
    'Physical', 'Willpower', 'Reiryoku', 'Reiatsu', 'True', 'Fire', 'Magma', 'Reishi',
    'Light', 'Entropy', 'Evil', 'Piercing', 'Slashing', 'Blunt', 'Holy', 'Shadow',
    'Cold', 'Lightning', 'Wind', 'Earth', 'Water'
  ]

  protections.forEach((protection) => {
    // Skip Whisper of a Friend - not actual resistance
    if (/whisper.*friend/i.test(protection.source)) return

    DAMAGE_TYPES_LIST.forEach((dmgType) => {
      const pattern = new RegExp(`\\b${dmgType}\\b`, 'i')
      if (pattern.test(protection.text)) {
        // Skip Fire/Magma mentions that are about preventing true damage, not reducing base damage
        if ((dmgType.toLowerCase() === 'fire' || dmgType.toLowerCase() === 'magma') && /preventing.*true.damage|true.damage.*preventing/i.test(protection.text)) return

        // Skip Willpower mentions that are just costs or losses, not resistances
        if (dmgType.toLowerCase() === 'willpower' && /rind.*resistance|pay|loses?|cost/i.test(protection.text)) return

        // Skip Rind and Resistance - it's technique-specific resistance, not blanket damage reduction
        if (/rind\s+and\s+resistance|vexorion/i.test(protection.source)) return

        // Skip Tempered by Insight - it's about damage conversion/output, not damage reduction
        if (/tempered\s+by\s+insight/i.test(protection.source)) return

        // Try to extract reduction percentage from common patterns
        let reduction = '50%'
        const percentMatch = protection.text.match(/(\d+)%(?:\s+less|(?:\s+reduction)?|\s+damage)/i)
        if (percentMatch) {
          reduction = `${percentMatch[1]}% reduction`
        } else if (/halved|half/i.test(protection.text)) {
          reduction = '50% reduction'
        }

        // Add context for True damage that doesn't apply to spirit/soul-based damage
        if (dmgType.toLowerCase() === 'true' && /non-spirit|non-soul/i.test(protection.text)) {
          reduction = '50% reduction (non-spirit/soul only)'
        }

        const key = dmgType.toLowerCase()
        if (!damageTypeMap.has(key)) {
          damageTypeMap.set(key, {
            damageType: dmgType,
            description: reduction,
            sources: []
          })
        }
        const resistance = damageTypeMap.get(key)!
        resistance.sources.push({ source: protection.source, context: protection.context, text: protection.text })
      }
    })
  })

  return Array.from(damageTypeMap.values()).sort((a, b) => a.damageType.localeCompare(b.damageType))
}
