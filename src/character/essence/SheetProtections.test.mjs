import assert from 'node:assert/strict'
import test from 'node:test'
import { GILES_YAVIN_MEGATRON } from './EssenceCharacters.ts'
import { blankEssenceCharacter } from './EssenceSystem.ts'
import { sheetProtections } from './SheetProtections.ts'

test('finds Gym’s protections in techniques, weapons and Other Notes with their conditions', () => {
  const found = sheetProtections(GILES_YAVIN_MEGATRON, [], null, [])
  const has = (source, text) => found.some((entry) => entry.source.includes(source) && entry.text.includes(text))
  assert.ok(has('Tempered', 'immune to Reishi poisoning'))
  assert.ok(has('Steel Constitution', '25% less physical damage'))
  assert.ok(has('Half-Human, Half-Construct', 'half damage from all physical sources'))
  assert.ok(has('Half-Human, Half-Construct', '50% damage from all Heart'))
  assert.ok(found.some((entry) => entry.source.includes('Spirit weapon') && entry.text.includes('suffers -10% damage') && entry.context === 'Not summoned'))
  assert.ok(!found.some((entry) => entry.text.includes('suffers treble damage')))
  assert.ok(!found.some((entry) => entry.text.includes('damage die that reduced them')))
})

test('keeps state and source context, including inherited Resero and current essence traits', () => {
  const data = blankEssenceCharacter({
    Zodiac: { Name: 'Dragon', Essence: 'Fire', Passive: 'Immune to fire.', Active: 'Become resistant to cold.' },
    Resero: [
      { Stage: 'Partial', Name: 'Form', Details: 'Resistant to fire.\n\nEssence trait: Immune to poison.' },
      { Stage: 'First', Name: 'Form', Details: 'Take half damage from cold.\n\nEssence trait: Immune to fear.' },
    ],
    Statuses: [{ Name: 'Ward', Duration: '2 rounds', Rules: 'Immune to sleep while this lasts.' }],
    Notes: [{ Title: 'Ward note', Body: 'Immune to Harmony effects unless positive.\nThis character takes 50% damage from Heart techniques.' }],
  })
  const found = sheetProtections(data, ['Partial', 'First'], 'First', [])
  assert.ok(found.some((entry) => entry.source === 'Partial Resero: Form' && entry.context === 'Active or carried over' && entry.text === 'Resistant to fire.'))
  assert.ok(found.some((entry) => entry.text === 'Immune to poison.' && entry.context === 'Essence trait not active'))
  assert.ok(found.some((entry) => entry.text === 'Immune to fear.' && entry.context === 'Current essence trait'))
  assert.ok(found.some((entry) => entry.source === 'Status: Ward' && entry.context === '2 rounds'))
  assert.ok(found.some((entry) => entry.source === 'Zodiac: Dragon' && entry.context === 'Active ability'))
  assert.ok(found.some((entry) => entry.source === 'Other Note: Ward note' && entry.text.includes('unless positive')))
  assert.ok(found.some((entry) => entry.source === 'Other Note: Ward note' && entry.text.includes('50% damage')))
})

test('does not present bypassed resistances, enemy immunity or increased damage as protections', () => {
  const data = blankEssenceCharacter({ Notes: [
    { Title: 'Attack', Body: 'No essence-based resistance applies to it.\nThe target is immune to poison.\nThis character takes 150% fire damage.' },
    { Title: 'Conditional', Body: 'When wearing the ward, this character is immune to fire.' },
  ] })
  const found = sheetProtections(data, [], null, [])
  assert.equal(found.length, 1)
  assert.match(found[0].text, /When wearing the ward/)
})
