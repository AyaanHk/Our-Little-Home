/** A repeatable "random" number between 0 and 1, so the scenery is the same on every visit. */
export function rand(i: number, k = 0): number {
  const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453
  return x - Math.floor(x)
}
