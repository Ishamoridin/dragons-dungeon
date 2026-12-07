import assert from 'node:assert/strict'
import test from 'node:test'
import { tsImport } from 'tsx/esm/api'

const { GILES_YAVIN_MEGATRON } = await tsImport('../src/character/essence/EssenceCharacters.ts', import.meta.url)
const { computeEssenceStats, weaponFormBonus, hasWeaponForm } = await tsImport('../src/character/essence/EssenceSystem.ts', import.meta.url)
const { movementFor } = await tsImport('../src/character/essence/SheetMechanics.ts', import.meta.url)

const weapon = (name) => GILES_YAVIN_MEGATRON.SpiritWeapons.find((item) => item.Name === name)

test('Stick reads as a weapon form: armour, bar maxima and an extra minor action while wielded', () => {
  const form = weaponFormBonus(weapon('Stick'))
  assert.deepEqual(form, { name: 'Stick', armour: 200, hp: 300, reiryoku: 300, extraMinorActions: 1 })
  assert.equal(hasWeaponForm(form), true)
  assert.equal(hasWeaponForm(weaponFormBonus(weapon('Snowball'))), false, 'Snowball grants no standing form bonus')
})

test('summoned weapon forms stack onto the derived stats alongside Resero', () => {
  const base = computeEssenceStats(GILES_YAVIN_MEGATRON)
  const withStick = computeEssenceStats(GILES_YAVIN_MEGATRON, null, ['Stick'])
  assert.equal(withStick.armour, base.armour + 200)
  assert.equal(withStick.maxHP, base.maxHP + 300)
  assert.equal(withStick.maxReiryoku, base.maxReiryoku + 300)
  assert.deepEqual(withStick.weaponForms.map((form) => form.name), ['Stick'])
  const both = computeEssenceStats(GILES_YAVIN_MEGATRON, 'Partial', ['Stick', 'Snowball'])
  const partial = GILES_YAVIN_MEGATRON.Resero.find((stage) => stage.Stage === 'Partial')
  assert.equal(both.armour, base.armour + 200 + partial.BonusArmour)
  assert.equal(both.maxHP, base.maxHP + 300 + partial.BonusHP)
  assert.deepEqual(both.weaponForms.map((form) => form.name), ['Stick'], 'weapons without a form bonus are not listed')
  assert.deepEqual(computeEssenceStats(GILES_YAVIN_MEGATRON, null, ['Nope']).weaponForms, [])
})

test('higher Resero stages inherit bar bonuses and take the highest armour bonus', () => {
  const base = computeEssenceStats(GILES_YAVIN_MEGATRON)
  const applied = (stage) => GILES_YAVIN_MEGATRON.Resero.slice(0, ['Partial', 'First', 'True'].indexOf(stage) + 1)

  for (const stage of ['First', 'True']) {
    const stats = computeEssenceStats(GILES_YAVIN_MEGATRON, stage)
    const stages = applied(stage)
    assert.equal(stats.maxHP, base.maxHP + stages.reduce((total, item) => total + item.BonusHP, 0))
    assert.equal(stats.maxReiryoku, base.maxReiryoku + stages.reduce((total, item) => total + item.BonusReiryoku, 0))
    assert.equal(stats.armour, base.armour + Math.max(...stages.map((item) => item.BonusArmour)))
  }
})

test('stored Potential affects Gym only from First onward and uses live combat overrides', () => {
  const base = computeEssenceStats(GILES_YAVIN_MEGATRON, null, [], 1500)
  const partial = computeEssenceStats(GILES_YAVIN_MEGATRON, 'Partial', [], 1500)
  const first = computeEssenceStats(GILES_YAVIN_MEGATRON, 'First', [], 1500)
  const trueForm = computeEssenceStats(GILES_YAVIN_MEGATRON, 'True', [], 1500)

  assert.equal(base.resero.damageBonus, 0)
  assert.equal(partial.resero.damageBonus, 0)
  assert.equal(partial.armour, base.armour + GILES_YAVIN_MEGATRON.Resero[0].BonusArmour)
  assert.equal(first.resero.damageBonus, 75)
  assert.equal(first.resero.rollBonus, 3)
  assert.equal(first.armour, base.armour + 75 + GILES_YAVIN_MEGATRON.Resero[1].BonusArmour)
  assert.equal(trueForm.resero.damageBonus, 75)
  assert.equal(trueForm.resero.rollBonus, 3)
})

test('Gym movement uses the Barrens 10-tile base, fixed training bonuses, and nearby Zodiac count', () => {
  const currentGym = structuredClone(GILES_YAVIN_MEGATRON)
  currentGym.Notes = currentGym.Notes.filter((note) => note.Title !== 'Gauntlet Training')
  currentGym.Notes.push({ Title: 'Spire-Kin Tower Captain', Body: 'For every member of the Zodiac around Gym, Gym gets to move 1 extra tile.' })
  currentGym.Techniques.push(
    { Name: 'Tempered by Beast', Details: 'Granting them +2 movement range.', Damage: '', MinReiryoku: 0, MaxReiryoku: 0, MinSkill: '', DC: '', Action: 'Passive', Range: 'Personal' },
    { Name: 'Tempered by Insight', Details: 'This results in +3 movement speed.', Damage: '', MinReiryoku: 0, MaxReiryoku: 0, MinSkill: '', DC: '', Action: 'Passive', Range: 'Personal' },
  )
  const alone = movementFor(currentGym, null, 0)
  const withZodiac = movementFor(currentGym, null, 5)

  assert.equal(alone.total, 16)
  assert.equal(withZodiac.total, 21)
  assert.equal(alone.parts.some((part) => part.source.includes('Barrens') && part.value === 10), true)
})

test('First Resero Mastery updates the potential cap and all mastery-scaled effects', () => {
  const base = computeEssenceStats(GILES_YAVIN_MEGATRON, 'First', [], 2000, 0)
  const advanced = computeEssenceStats(GILES_YAVIN_MEGATRON, 'First', [], 2000, 75)
  const mastered = computeEssenceStats(GILES_YAVIN_MEGATRON, 'First', [], 2000, 150)

  assert.equal(base.resero.maxPotential, 5000)
  assert.equal(base.resero.damageBonus, 100)
  assert.equal(base.resero.rollBonus, 4)
  assert.equal(base.resero.potentialDivisor, 4)
  assert.equal(advanced.resero.maxPotential, 5700)
  assert.equal(advanced.resero.damageBonus, 220)
  assert.equal(advanced.resero.rollBonus, 4)
  assert.equal(advanced.resero.potentialDivisor, 3)
  assert.equal(mastered.resero.maxPotential, 6500)
  assert.equal(mastered.resero.damageBonus, 340)
  assert.equal(mastered.resero.rollBonus, 4)
  assert.equal(mastered.resero.potentialDivisor, 2)
})
