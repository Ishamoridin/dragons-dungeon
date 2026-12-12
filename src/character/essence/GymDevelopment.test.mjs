import assert from 'node:assert/strict'
import test from 'node:test'
import {
  assignDevelopmentTargets,
  developmentSetCount,
  groupDevelopmentGains,
  parseDevelopmentRollResults,
  roll20DevelopmentCommand,
} from './GymDevelopment.ts'

test('damage produces one development set per 100 Willpower damage', () => {
  assert.equal(developmentSetCount(1400), 14)
  assert.equal(developmentSetCount(199), 1)
  assert.equal(developmentSetCount(99), 0)
  assert.equal(developmentSetCount(-100), 0)
})

test('Roll20 commands generate consolidated dice rolls', () => {
  assert.equal(
    roll20DevelopmentCommand(5, 3),
    '/roll 3d5 [Snowball: Overrun - target counts]',
  )
  assert.equal(roll20DevelopmentCommand(30, 11), '/roll 11d30 [Snowball: Overrun - development gains]')
  assert.equal(roll20DevelopmentCommand(30, 0), '')
})

test('pasted roll results must match the trigger count and die range', () => {
  assert.deepEqual(parseDevelopmentRollResults('Gym Partial Resero target count: 3, 5', 5, 2), [3, 5])
  assert.throws(() => parseDevelopmentRollResults('3 5 2', 5, 2), /exactly 2 results/)
  assert.throws(() => parseDevelopmentRollResults('3 6', 5, 2), /from 1 to 5/)
  assert.throws(() => parseDevelopmentRollResults('-1', 5, 1), /from 1 to 5/)
  assert.throws(() => parseDevelopmentRollResults('1.5', 5, 1), /from 1 to 5/)
})

test('individual d30 gains are grouped in order according to the d5 results', () => {
  const counts = parseDevelopmentRollResults('2 1 3', 5, developmentSetCount(350))
  const numberOfGains = counts.reduce((total, count) => total + count, 0)
  const gains = parseDevelopmentRollResults('7 20 30 1 11 15', 30, numberOfGains)
  assert.deepEqual(groupDevelopmentGains(counts, gains), [[7, 20], [30], [1, 11, 15]])
  assert.throws(() => groupDevelopmentGains([2, 1], [1, 2]), /exactly 3/)
  assert.throws(() => groupDevelopmentGains([6], [1, 2, 3, 4, 5, 6]), /from 1 to 5/)
})

test('copies of Roll20 dice expressions can be pasted and grouped', () => {
  const counts = parseDevelopmentRollResults('(\n5\n+\n5\n+\n1\n)', 5, 3)
  const gains = parseDevelopmentRollResults('(\n2\n+\n14\n+\n16\n+\n22\n+\n4\n+\n11\n+\n9\n+\n28\n+\n11\n+\n21\n+\n30\n)', 30, 11)
  assert.deepEqual(groupDevelopmentGains(counts, gains), [[2, 14, 16, 22, 4], [11, 9, 28, 11, 21], [30]])
})

test('auto-assignment visits favourites in order and randomly fills remaining unique targets', () => {
  const first = assignDevelopmentTargets(2, ['a', 'b', 'c'], ['a', 'b', 'c', 'd'], 0, () => 0)
  assert.deepEqual(first.targets, ['a', 'b'])
  assert.equal(first.nextFavoriteOffset, 2)

  const second = assignDevelopmentTargets(2, ['a', 'b', 'c'], ['a', 'b', 'c', 'd'], first.nextFavoriteOffset, () => 0)
  assert.deepEqual(second.targets, ['c', 'a'])

  const filled = assignDevelopmentTargets(4, ['a', 'b'], ['a', 'b', 'c', 'd', 'e'], 0, () => 0)
  assert.deepEqual(filled.targets.slice(0, 2), ['a', 'b'])
  assert.equal(new Set(filled.targets).size, 4)

  const randomOnly = assignDevelopmentTargets(3, [], ['a', 'b', 'c', 'd'], 0, () => 0)
  assert.equal(randomOnly.targets.length, 3)
  assert.equal(new Set(randomOnly.targets).size, 3)
})
