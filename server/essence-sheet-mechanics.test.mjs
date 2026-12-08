import assert from 'node:assert/strict'
import test from 'node:test'
import { tsImport } from 'tsx/esm/api'

const { blankEssenceCharacter } = await tsImport('../src/character/essence/EssenceSystem.ts', import.meta.url)
const { rollModifiersFor, sheetRuleModifiers } = await tsImport('../src/character/essence/SheetMechanics.ts', import.meta.url)

const character = blankEssenceCharacter({ PlayerName: 'Test', Alias: 'Rule bearer' })
character.Techniques = [
  {
    Name: 'Measured Strike', MinReiryoku: 0, MaxReiryoku: 0, MinSkill: '', DC: '', Action: 'Major Action', Range: 'Melee',
    Damage: '+20 damage', Details: 'A successful strike deals +20 damage.',
  },
  {
    Name: 'Reishi Edge', MinReiryoku: 0, MaxReiryoku: 0, MinSkill: '', DC: '', Action: 'Major Action', Range: 'Melee',
    Damage: '+10 damage', Details: 'For Reishi Weapon wielders: each strike deals +10 damage.',
  },
  {
    Name: 'Recursive Casting', MinReiryoku: 0, MaxReiryoku: 0, MinSkill: '', DC: '', Action: 'Full Turn', Range: 'Spell',
    Damage: 'Boost of +10%', Details: 'Boost of +10% per spell instance generated.',
  },
  {
    Name: 'Refined Handling', MinReiryoku: 0, MaxReiryoku: 0, MinSkill: '', DC: '', Action: 'Passive', Range: '',
    Damage: '', Details: 'For each successive stage of Resero enabled, Spirit weapons deal increased damage; +25, +50, +100, then +250 damage.',
  },
]
character.Resero = [
  {
    Stage: 'Partial', Name: 'Partial form', Action: 'Major Action', DC: '', CostToTrigger: 0, CostToMaintain: 0,
    BonusHP: 0, BonusReiryoku: 0, BonusArmour: 0, RequiredSpiritWeaponUses: 0, RequiredSkillPoints: 0,
    AlignedEssence: '', EssenceInvested: 0, Details: 'Gain +1 to all to-hit rolls.',
  },
  {
    Stage: 'First', Name: 'First form', Action: 'Major Action', DC: '', CostToTrigger: 0, CostToMaintain: 0,
    BonusHP: 0, BonusReiryoku: 0, BonusArmour: 0, RequiredSpiritWeaponUses: 0, RequiredSkillPoints: 0,
    AlignedEssence: '', EssenceInvested: 0, Details: 'All damage is boosted +50%.',
  },
  {
    Stage: 'True', Name: 'True form', Action: 'Major Action', DC: '', CostToTrigger: 0, CostToMaintain: 0,
    BonusHP: 0, BonusReiryoku: 0, BonusArmour: 0, RequiredSpiritWeaponUses: 0, RequiredSkillPoints: 0,
    AlignedEssence: '', EssenceInvested: 0, Details: 'Double all damage.',
  },
]
character.Notes = [{ Title: 'Training', Body: 'Gain +2 to all actions.' }]

test('techniques and notes are available without exposing inactive Resero mechanics', () => {
  const modifiers = sheetRuleModifiers(character, null)
  assert.deepEqual(modifiers.map((item) => item.kind), ['Technique', 'Other Note'])
  assert.equal(modifiers.some((item) => item.source === 'Reishi Edge'), false)
  assert.equal(modifiers.some((item) => item.source === 'Recursive Casting'), false)
})

test('Brawl Mod roll modifiers distinguish Brawl, Physical, Weaponry and all-roll scopes', () => {
  character.Notes = [
    { Title: 'Brawl boost', Body: 'Gain +2 to Brawl rolls.' },
    { Title: 'Physical boost', Body: 'Gain +3 to Physical rolls.' },
    { Title: 'Weaponry boost', Body: 'Gain +4 to Weaponry rolls.' },
    { Title: 'General boost', Body: 'Gain +1 to all rolls.' },
  ]
  const rules = sheetRuleModifiers(character, null).filter((item) => item.kind === 'Other Note')
  assert.deepEqual(rules.map((item) => [item.value, item.rollScope]), [[2, 'brawl'], [3, 'physical'], [4, 'weaponry'], [1, 'all']])

  character.Notes = [
    { Title: 'Body training', Body: 'Gain +1 to all Strength and Constitution rolls.' },
    { Title: 'Sire effect', Body: 'This character rolls all skills and attributes with a +3.' },
  ]
  const exact = sheetRuleModifiers(character, null).filter((item) => item.kind === 'Other Note')
  assert.equal(rollModifiersFor(exact, { name: 'Strength', group: 'physical', aliases: ['attribute'] }).reduce((sum, item) => sum + item.value, 0), 4)
  assert.equal(rollModifiersFor(exact, { name: 'Constitution', group: 'physical', aliases: ['attribute'] }).reduce((sum, item) => sum + item.value, 0), 4)
  assert.equal(rollModifiersFor(exact, { name: 'Agility', group: 'physical', aliases: ['attribute'] }).reduce((sum, item) => sum + item.value, 0), 3)
  assert.equal(rollModifiersFor(exact, { name: 'Brawl', group: 'physical', aliases: ['skill'] }).reduce((sum, item) => sum + item.value, 0), 3)
})

test('Tempered by Beast contributes its Strength bonus as a passive rule without a separate pounce multiplier', () => {
  const beastCharacter = structuredClone(character)
  beastCharacter.Techniques = [{
    Name: 'Tempered by Beast', MinReiryoku: 'Passive', MaxReiryoku: 'Passive', MinSkill: '', DC: '', Action: 'Passive', Range: '',
    Damage: '', Details: 'Granting them a +1 to all Strength and Constitution rolls. A pounce deals +5% damage per tile crossed.',
  }]
  beastCharacter.Notes = []
  const rules = sheetRuleModifiers(beastCharacter, null)
  assert.deepEqual(rules.map((rule) => ({ target: rule.target, value: rule.value, targets: rule.rollTargets })), [
    { target: 'toHit', value: 1, targets: ['strength', 'constitution'] },
  ])
})

test('Divine Body exposes only the Brawl damage tier reached by current mastery', () => {
  character.Notes = [{
    Title: 'Divine Sign - Body (Risen)',
    Body: 'Current progress towards mastering Divine Body is: 45/100\n\n15 - The user\'s Brawl damage is increased by +100\n60 - Gains +10% bonus damage on all physical attacks\n90+ - Gains +5,000 HP',
  }]
  const at45 = sheetRuleModifiers(character, null).filter((item) => item.source === 'Divine Sign - Body (Risen)')
  assert.deepEqual(at45.map((item) => ({ value: item.value, attackMode: item.attackMode, target: item.target })), [{ value: 100, attackMode: 'brawl', target: 'damageFlat' }])
  assert.match(at45[0].text, /Brawl damage[^.]*\+100/i)
  assert.doesNotMatch(at45[0].text, /60 -|90\+|10% bonus damage/i)

  character.Notes[0].Body = character.Notes[0].Body.replace('45/100', '14/100')
  assert.equal(sheetRuleModifiers(character, null).some((item) => item.source === 'Divine Sign - Body (Risen)'), false)
})

test('Resero mechanics include only stages inherited by the active character form', () => {
  const partial = sheetRuleModifiers(character, 'Partial')
  const first = sheetRuleModifiers(character, 'First')
  const trueForm = sheetRuleModifiers(character, 'True')

  assert.equal(partial.some((item) => item.source.startsWith('Partial')), true)
  assert.equal(partial.some((item) => item.source.startsWith('First')), false)
  assert.equal(first.some((item) => item.source.startsWith('Partial')), true)
  assert.equal(first.some((item) => item.source.startsWith('First')), true)
  assert.equal(first.some((item) => item.source.startsWith('True')), false)
  assert.equal(partial.some((item) => item.source === 'Refined Handling' && item.value === 50), true)
  assert.equal(first.some((item) => item.source === 'Refined Handling' && item.value === 100), true)
  assert.equal(sheetRuleModifiers(character, null).some((item) => item.source === 'Refined Handling'), false)
  assert.equal(trueForm.filter((item) => item.kind === 'Resero').length, 3)
})
