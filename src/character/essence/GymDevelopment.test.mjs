import assert from 'node:assert/strict'
import test from 'node:test'
import {
  assignDevelopmentTargets,
  developmentSetCount,
  parseDevelopmentRollResults,
  roll20DevelopmentCommand,
} from './GymDevelopment.ts'

test('damage produces one development set per 100 Willpower damage', () => {
  assert.equal(developmentSetCount(1400), 14)
  assert.equal(developmentSetCount(199), 1)
  assert.equal(developmentSetCount(99), 0)
  assert.equal(developmentSetCount(-100), 0)
})

test('Roll20 commands preserve each individual result', () => {
  assert.equal(
    roll20DevelopmentCommand('target-count', 5, 2),
    '/em Gym Partial Resero target count: [[1d5]] [[1d5]]',
  )
  assert.equal(roll20DevelopmentCommand('development-gain', 30, 0), '')
})

test('pasted roll results must match the trigger count and die range', () => {
  assert.deepEqual(parseDevelopmentRollResults('Gym Partial Resero target count: 3, 5', 5, 2), [3, 5])
  assert.throws(() => parseDevelopmentRollResults('3 5 2', 5, 2), /exactly 2 results/)
  assert.throws(() => parseDevelopmentRollResults('3 6', 5, 2), /from 1 to 5/)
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
