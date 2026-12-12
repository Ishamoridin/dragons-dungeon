import type { StepKind } from './EssenceChanges'

export type GymDevelopmentTarget = {
  Key: string
  Id: string
  Kind: StepKind
  Name: string
}

export function developmentSetCount(damage: number): number {
  return Math.floor(Math.max(0, Number.isFinite(damage) ? damage : 0) / 100)
}

export function roll20DevelopmentCommand(sides: 5 | 30, count: number): string {
  const rolls = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0
  if (rolls === 0) return ''
  const label = sides === 5 ? 'target counts' : 'development gains'
  return `/roll ${rolls}d${sides} [Snowball: Overrun - ${label}]`
}

export function parseDevelopmentRollResults(text: string, sides: 5 | 30, expected: number): number[] {
  const values = (text.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number)
  if (values.length !== expected) {
    throw new Error(`Paste exactly ${expected} results; found ${values.length}.`)
  }
  if (values.some((value) => !Number.isInteger(value) || value < 1 || value > sides)) {
    throw new Error(`Each result must be a whole number from 1 to ${sides}.`)
  }
  return values
}

export function groupDevelopmentGains(targetCounts: number[], gains: number[]): number[][] {
  if (targetCounts.some((count) => !Number.isInteger(count) || count < 1 || count > 5)) {
    throw new Error('Each target count must be a whole number from 1 to 5.')
  }
  const expected = targetCounts.reduce((total, count) => total + count, 0)
  if (gains.length !== expected || gains.some((gain) => !Number.isInteger(gain) || gain < 1 || gain > 30)) {
    throw new Error(`Enter exactly ${expected} development gains from 1 to 30.`)
  }
  let offset = 0
  return targetCounts.map((count) => {
    const set = gains.slice(offset, offset + count)
    offset += count
    return set
  })
}

export function assignDevelopmentTargets(
  count: number,
  favorites: string[],
  allTargets: string[],
  favoriteOffset = 0,
  random: () => number = Math.random,
): { targets: string[]; nextFavoriteOffset: number } {
  const uniqueTargets = [...new Set(allTargets)]
  const available = new Set(uniqueTargets)
  const orderedFavorites = [...new Set(favorites)].filter((key) => available.has(key))
  const requested = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0
  const targetCount = Math.min(requested, uniqueTargets.length)
  const favoriteCount = Math.min(targetCount, orderedFavorites.length)
  const targets = Array.from({ length: favoriteCount }, (_, index) =>
    orderedFavorites[(favoriteOffset + index) % orderedFavorites.length],
  )

  const remaining = uniqueTargets.filter((key) => !targets.includes(key))
  for (let index = remaining.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1))
    ;[remaining[index], remaining[swapIndex]] = [remaining[swapIndex], remaining[index]]
  }

  targets.push(...remaining.slice(0, targetCount - targets.length))
  return {
    targets,
    nextFavoriteOffset: orderedFavorites.length > 0
      ? (favoriteOffset + favoriteCount) % orderedFavorites.length
      : 0,
  }
}
