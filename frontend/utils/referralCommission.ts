/** A typed amount as whole drams, or null when it is empty or not a positive whole number */
export function parseOrderAmount(input: string): number | null {
  const digits = input.replace(/[\s,]/g, '')
  if (!/^\d+$/.test(digits)) return null
  const amount = Number(digits)
  return amount > 0 ? amount : null
}
