import type { EssenceCharacterData, EssenceResero } from './EssenceTypes'
import { splitEssenceTrait } from './SheetMechanics'

export type SheetProtection = {
  id: string
  group: 'Immunities' | 'Resistances & damage reduction'
  source: string
  context: string
  text: string
}

type Source = { id: string; source: string; context: string; texts: (string | undefined)[] }

const IMMUNITY = /\b(?:immun(?:e|ity|ities)|invulnerab(?:le|ility)|cannot be (?:harmed|damaged|affected)|can't be (?:harmed|damaged|affected))\b/i
const RESISTANCE = /\b(?:resistan(?:ce|ces|t)|damage reduction|(?:half|halved)\s+(?:all\s+)?(?:\w+\s+){0,3}damage|(?:\d+(?:\.\d+)?%|half)\s+(?:less|lower(?:ed)?)\s+(?:\w+\s+){0,3}damage|(?:reduc(?:e|es|ed|ing)|prevent(?:s|ed|ing)?|negat(?:e|es|ed|ing))\b[^.!?\n]{0,100}\bdamage\b|damage\s+(?:(?:is|are|was|were|will be|can be)\s+)?(?:reduced|halved)\b)/i
const TAKES_PERCENT_DAMAGE = /\b(?:takes?|suffers?|receives?)\s+(?:only\s+)?(-?\d+(?:\.\d+)?)%\s+(?:\w+\s+){0,3}damage\b/i
const NO_PROTECTION = /\b(?:no|not|isn't|aren't|without|ignores?|bypasses?|pierces?)\s+(?:[\w-]+\s+){0,4}(?:immun(?:e|ity|ities)|resistan(?:ce|ces|t))\b/i
const OTHER_RECIPIENT = /\b(?:enemy|enemies|target|opponent|foe)\s+(?:is|are|becomes?|gains?)\s+(?:immune|resistant)\b/i

function passages(text: string): string[] {
  return text
    .split(/\r?\n\s*\r?\n|\r?\n(?=\s*(?:this character\b|the (?:character|wielder|user)\b|[-•]\s))/i)
    .map((part) => part.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
}

export function sheetProtections(
  data: EssenceCharacterData,
  activeStages: EssenceResero['Stage'][],
  activeStage: EssenceResero['Stage'] | null,
  activeWeapons: string[],
): SheetProtection[] {
  const sources: Source[] = [
    { id: 'concept', source: 'Character concept', context: '', texts: [data.Concept] },
    { id: 'zodiac-passive', source: `Zodiac: ${data.Zodiac.Name || data.Zodiac.Essence}`, context: 'Passive', texts: [data.Zodiac.Passive] },
    { id: 'zodiac-active', source: `Zodiac: ${data.Zodiac.Name || data.Zodiac.Essence}`, context: 'Active ability', texts: [data.Zodiac.Active] },
    ...data.Techniques.map((item, index) => ({
      id: `technique:${index}`, source: `Technique: ${item.Name}`, context: item.Action,
      texts: [item.Damage, item.Details, item.PassiveEffect, item.ActiveEffect, item.Flavour],
    })),
    ...data.SpiritWeapons.flatMap((item, index) => [
      { id: `weapon:${index}`, source: `Spirit weapon: ${item.Name || item.Category}`, context: activeWeapons.includes(item.Name) ? 'Summoned' : 'Not summoned', texts: [item.Name, item.Damage, item.Details] },
      { id: `pact:${index}`, source: `Pact: ${item.Pact.Name || item.Name}`, context: '', texts: [item.Pact.Name, item.Pact.Description, item.Pact.Effect] },
      { id: `curse:${index}`, source: `Curse: ${item.Curse.Name || item.Name}`, context: '', texts: [item.Curse.Name, item.Curse.Description, item.Curse.Effect] },
    ]),
    ...data.Resero.flatMap((item, index) => {
      const { body, trait } = splitEssenceTrait(item.Details)
      const source = `${item.Stage} Resero: ${item.Name}`
      return [
        { id: `resero:${index}`, source, context: activeStages.includes(item.Stage) ? 'Active or carried over' : 'Not active', texts: [item.Name, body] },
        { id: `resero-trait:${index}`, source, context: activeStage === item.Stage ? 'Current essence trait' : 'Essence trait not active', texts: [trait ?? undefined] },
      ]
    }),
    ...data.Spells.map((item, index) => ({
      id: `spell:${index}`, source: `${item.Path}: ${item.Name}`,
      context: data.DisabledSpellPaths?.includes(item.Path) ? 'Spell path disabled' : 'Spell; requires casting',
      texts: [item.Name, item.Effect],
    })),
    ...data.Notes.map((item, index) => ({ id: `note:${index}`, source: `Other Note: ${item.Title}`, context: '', texts: [item.Title, item.Body] })),
    ...(data.Statuses ?? []).map((item, index) => ({ id: `status:${index}`, source: `Status: ${item.Name}`, context: item.Duration, texts: [item.Name, item.Rules] })),
    ...(data.Injuries ?? []).map((item, index) => ({ id: `injury:${index}`, source: `Injury: ${item.Name || item.Location}`, context: item.Duration, texts: [item.Name, item.Result] })),
    ...data.Armour.map((item, index) => ({ id: `armour:${index}`, source: `Armour: ${item.Name}`, context: item.Slot, texts: [item.Name, item.Type] })),
    ...(data.Inventory ?? []).map((item, index) => ({ id: `inventory:${index}`, source: `Inventory: ${item.Name}`, context: `Quantity ${item.Quantity}`, texts: [item.Name] })),
    ...data.Essences.map((item, index) => ({ id: `essence:${index}`, source: `Essence: ${item.Name}`, context: '', texts: [item.Name, ...(item.Markers ?? [])] })),
  ]

  const protections = sources.flatMap((source) => {
    const seen = new Set<string>()
    return source.texts.flatMap((text, fieldIndex) => passages(text ?? '').flatMap((passage, passageIndex) => {
      if (seen.has(passage.toLowerCase())) return []
      seen.add(passage.toLowerCase())
      const sentences = passage.split(/(?<=[.!?])\s+(?=[A-Z])/)
      const eligible = (sentence: string) => !NO_PROTECTION.test(sentence) && !OTHER_RECIPIENT.test(sentence)
      const groups: SheetProtection['group'][] = []
      if (sentences.some((sentence) => eligible(sentence) && IMMUNITY.test(sentence))) groups.push('Immunities')
      if (sentences.some((sentence) => {
        const percentage = TAKES_PERCENT_DAMAGE.exec(sentence)
        return eligible(sentence) && (RESISTANCE.test(sentence) || Boolean(percentage && Number(percentage[1]) < 100))
      })) groups.push('Resistances & damage reduction')
      return groups.map((group) => ({
        id: `${source.id}:${fieldIndex}:${passageIndex}:${group}`,
        group,
        source: source.source,
        context: source.context,
        text: passage,
      }))
    }))
  })

  // Consolidate Divine Sign immunities into a single entry with injury slots
  const divineSignEntries = protections.filter((p) => p.source === 'Essence: Divine Sign' && p.group === 'Immunities')

  if (divineSignEntries.length > 0) {
    // Extract injury slots that have Divine Sign immunity from the injuries data
    const immuneSlots = new Set<string>()
    ;(data.Injuries ?? []).forEach((injury) => {
      if (
        injury.Result &&
        /divine\s+sign|immune|invulnerable|cannot be (?:harmed|damaged|injured)/i.test(injury.Result)
      ) {
        if (injury.Location) {
          immuneSlots.add(injury.Location)
        }
      }
    })

    // Remove all Divine Sign immunity entries
    const filtered = protections.filter((p) => !(p.source === 'Essence: Divine Sign' && p.group === 'Immunities'))

    // Create a single consolidated entry
    if (immuneSlots.size > 0) {
      const slotsList = Array.from(immuneSlots)
        .sort()
        .map((s) => s.charAt(0).toUpperCase() + s.slice(1))
        .join(', ')
      filtered.push({
        id: 'divine-sign-consolidated-injuries',
        group: 'Immunities',
        source: 'Essence: Divine Sign',
        context: `${immuneSlots.size} injury slot${immuneSlots.size === 1 ? '' : 's'} immune`,
        text: slotsList,
      })
    } else if (divineSignEntries.length > 0) {
      // Fallback: if no injury locations found, just create a generic immunity entry
      filtered.push({
        id: 'divine-sign-consolidated',
        group: 'Immunities',
        source: 'Essence: Divine Sign',
        context: 'Divine protection',
        text: 'Immune to injuries',
      })
    }

    return filtered
  }

  return protections
}
}
