/**
 * Top of a count axis with gridlines at 0, top/2 and top. The half step is a
 * whole 1/2/5 × 10ⁿ number, so every label is a distinct integer
 * (0·1·2, 0·2·4, 0·5·10, 0·10·20 …) and the tallest bar always fits.
 */
export function countAxisTop(max: number): number {
  const half = Math.max(1, max / 2)
  const magnitude = 10 ** Math.floor(Math.log10(half))
  const step = [1, 2, 5, 10].map((factor) => factor * magnitude).find((value) => value >= half)!
  return step * 2
}
