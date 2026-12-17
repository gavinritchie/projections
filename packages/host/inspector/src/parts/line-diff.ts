import {alignSequences} from '@githubnext/projections-renderer-sdk/presentation'

/** A line diff of two texts (the SDK's `alignSequences`: a longest common subsequence), as `-`, `+` and ` ` lines. */
export function lineDiff(before: string, after: string): {kind: ' ' | '-' | '+'; text: string}[] {
  const a = before.split('\n')
  const b = after.split('\n')
  return alignSequences(a, b, String, {budget: Infinity, maxDistance: Infinity}).steps.map(step => {
    if (step.op === 'same') return {kind: ' ', text: a[step.before] ?? ''}
    if (step.op === 'removed') return {kind: '-', text: a[step.before] ?? ''}
    return {kind: '+', text: b[step.after] ?? ''}
  })
}
