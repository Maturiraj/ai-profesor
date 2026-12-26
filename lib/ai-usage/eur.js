// Limit je zadan u eurima, a API naplaćuje u dolarima.
//
// Tečaj ECB-a 24. 12. 2026.: 1 EUR = 1,0695 USD
// https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml
//
// Obračun namjerno koristi niži tečaj. Stvarni trošak ostaje ispod zadanog iznosa
// u eurima dok god euro vrijedi barem toliko dolara. Ako mu se tečaj približi,
// smanjiti ovu vrijednost.
export const SAFE_USD_PER_EUR = 0.95

/** "3" ili "3.50" → mikrodolari, zaokruženo naniže. Neispravan zapis → null. */
export function eurToMicroUsd(text) {
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(text ?? '')) return null
  const cents = Math.round(Number(text) * 100)
  return Math.floor(cents * 10_000 * SAFE_USD_PER_EUR) || null
}

export const microUsdToEur = (microUsd) => microUsd / 1_000_000 / SAFE_USD_PER_EUR
