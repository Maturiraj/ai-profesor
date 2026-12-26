// Svođenje hrvatskog teksta za pretragu i usporedbu. Koristi ga i uvoz izvora, pa promjena
// ovih pravila traži ponovni izračun question_key.
const plain = (text) => text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replaceAll("đ", "d");
const words = (text) => plain(text).match(/\p{L}+|\d+/gu) ?? [];

const LEAD = /^(?:molim te |možeš li |mi |objasni(?:te)? |reci |što je |što su |što znači |pojam )+/iu;

/**
 * Strogi zapis općeg pitanja. Zanemaruje samo uvodnu frazu, razmake, veliko slovo na početku
 * rečenice i završne znakove. Padeži, prijedlozi, oznake, eksponenti i računski znakovi ostaju, jer
 * mijenjaju značenje: x² i x³, CO i Co, "+3" i "−3".
 */
export function questionKey(text) {
  const clean = text.normalize("NFC").replace(/\s+/g, " ").replace(/[−–]/g, "-").trim()
    .replace(/[?.\s]+$/u, "")
    // Uskličnik iza riječi je naglasak, a iza broja ili oznake faktorijel.
    .replace(/(?<=\p{L}{3})!+$/u, "");
  const topic = clean.replace(LEAD, "");
  // Veliko slovo spušta se samo na početku rečenice; "Što je Zemlja?" i "Rijeka?" ostaju vlastita imena.
  if (topic !== clean || !topic.includes(" ")) return topic;
  return topic.replace(/^\p{Lu}(?=\p{Ll}{2})/u, (letter) => letter.toLowerCase());
}

const ENDING = /(ama|ima|om|em|og|eg|a|e|i|o|u)$/;
const stem = (word) => {
  const short = word.replace(ENDING, "");
  return short.length >= 4 ? short : word;
};

/** Zapis za prepoznavanje ispitnog zadatka u razgovoru; namjerno popustljiviji od questionKey. */
export const taskKey = (text) => words(text).map(stem).join(" ");

// Smetaju pretrazi gradiva.
const SEARCH_FILLER = new Set(
  ("sto je su sam si se li mi molim te objasni objasnite reci znaci pojam kako zasto kad kada koji koja koje koliko gdje tko cemu cega " +
    "ne nije ili ali da izracunaj odredi primjer razlika izmedu ovo daj jos").split(" "),
);

/** Upit za to_tsquery: početci riječi, bez znakova koje bi Postgres tumačio. Prazno → null. */
export function searchQuery(text) {
  const terms = words(text)
    .filter((word) => /^\p{L}{3,}$/u.test(word) && !SEARCH_FILLER.has(word))
    .map((word) => (word.length > 5 ? word.slice(0, Math.max(4, word.length - 2)) : word.slice(0, 4)));
  return [...new Set(terms)].slice(0, 12).map((term) => `${term}:*`).join(" | ") || null;
}
