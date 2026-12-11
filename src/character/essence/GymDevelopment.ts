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

export function roll20DevelopmentCommand(kind: 'target-count' | 'development-gain', sides: 5 | 30, count: number): string {
  const rolls = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0
  if (rolls === 0) return ''
  const label = kind === 'target-count' ? 'target count' : 'development gain'
  return `/em Gym Partial Resero ${label}: ${Array.from({ length: rolls }, () => `[[1d${sides}]]`).join(' ')}`
}

export function parseDevelopmentRollResults(text: string, sides: 5 | 30, expected: number): number[] {
  const values = (text.match(/\d+/g) ?? []).map(Number)
  if (values.length !== expected) {
    throw new Error(`Paste exactly ${expected} results; found ${values.length}.`)
  }
  if (values.some((value) => !Number.isInteger(value) || value < 1 || value > sides)) {
    throw new Error(`Each result must be a whole number from 1 to ${sides}.`)
  }
  return values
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
