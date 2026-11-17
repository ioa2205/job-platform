/** The STIR (tax number) is nine digits; people often type it in groups. The API applies the same rule. */
export function stirDigits(value: string): string {
  return value.replace(/[\s-]/g, "");
}

export function isValidStir(value: string): boolean {
  return /^\d{9}$/.test(stirDigits(value));
}
