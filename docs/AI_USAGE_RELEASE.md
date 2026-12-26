# AI potrošnja: provjera prije uključivanja

Datum: 22. rujna 2026. Prva etapa obračunava stvarne Anthropic API tokene u milijuntinkama USD. Cijene su u `lib/ai-usage/prices.js`; izvor: https://platform.claude.com/docs/en/about-claude/pricing . CLI pretplate za Codex, Claude Code i Grok nisu dio ove evidencije.

## Inventar poziva

| Poziv | Model u kodu | Pristup | Evidencija | Napomena |
| --- | --- | --- | --- | --- |
| `/api/ai` profesor | Haiku 5.5, teže Sonnet 5.6 (`lib/ai-usage/models.js`) | Pro | rezervacija + završni stream usage | prekid učenika obračunava stvarnu potrošnju; prekid veze s pružateljem ostavlja `uncertain` |
| `/api/ai` explain | Haiku 5.5 | Pro | rezervacija + završni stream usage | isti mjesečni račun po korisniku |
| `/api/ai-simulator` | Sonnet 4.6 | Starter+ | rezervacija + response usage | ograničen izlaz |
| `/api/generate-study-plan` | Sonnet 4.6 | Pro | rezervacija + response usage | provjera dužine prompta |
| `/api/prijemni/compare-insight` | Haiku 4.5 | Pro | rezervacija + response usage | kratki odgovor |
| `/api/medicinar/briefing/generate` | Sonnet 4.6 | Pro ili ovlašteni cron | rezervacija + response usage | postojeći tjedni rezultat vraća se bez novog poziva; `ai_briefings` i ledger nisu dvije naplate |
| `/api/agents/*` preko `lib/agent-core/anthropicClient.js` | Sonnet 4.6 | `AI_ENDPOINTS_ENABLED` + `AGENT_API_ENABLED` | **nije obuhvaćeno** | `runAgent` ne prosljeđuje Supabase u capability gate; ne uključivati AGENT_API dok se pristup i obračun ne poprave |
| `scripts/gen-skripta.mjs`, `scripts/gen-distractors.mjs` | ovisno o kategoriji | lokalni autor, API ključ | nije u korisničkom ledgeru | izvan produkcijskih ruta; voditi zaseban proizvodni trošak |
| hrvatske skripte `app/skripte/data/hrv-components/poglavlje*.jsx` | zastarjeli Sonnet 4 | preglednik | nema valjanog server poziva | nekoliko mjesta pokušava izravni `api.anthropic.com` bez ključa; zaseban funkcionalni popravak i provjera dometa prije tvrdnje o punoj pokrivenosti |
| `/api/discere/ask-ai` | nema | Pro | nema troška | trenutačno vraća placeholder |

`/api/ai/usage` vraća `coverage: "partial"` sve dok postoje nepokriveni naplativi putovi. To polje nije potvrda ukupnog organizacijskog troška. Za pristup pregledniku nije dopušten proizvoljan ID korisnika.

## Pristup i modeli (26. prosinca 2026.)

- AI je dio samo Pro plana. `/api/ai` to provjerava u oba načina rada; rute drugih modula prelaze zasebno, u svojim repozitorijima.
- Izbor modela je na jednom mjestu, u `lib/ai-usage/models.js`. Haiku 5.5 je zadan. Sonnet 5.6 dobivaju sav hrvatski (po oznaci predmeta s popisa i u razgovoru o pisanju), pitanja profesoru bez odabranog predmeta, „ne razumijem” i drugo objašnjenje, dokaz, izvod ili analiza te dugo pitanje. Haiku dobiva dodatnu uputu da piše sve korake i mjerne jedinice. Kad rezervacija za Sonnet ne stane u ostatak limita, odgovara Haiku.
- `max_tokens` ograničava razmišljanje i odgovor zajedno, a oba se naplaćuju kao izlaz, pa rezervacija po `max_tokens` pokriva cijeli izlaz. Tko uključi međuspremnik upita, mora rezervirati s `usesCache: true`.
- Zamjenski model nakon odbijanja (`fallbacks`) nije uključen jer ledger obračunava jedan model po zahtjevu. Učenik umjesto toga dobiva poruku.
- Granica od 150 poruka i mjesečni iznos ostaju. Poruka o potrošenom limitu je u `lib/ai-usage/messages.js`.

## Usporedba modela

`lib/ai-usage/usporedba/` sadrži 26 vlastitih zadataka iz šest predmeta. Računski odgovori provjereni su programom, a ostali imaju opisni ključ. Bez zastavice skripta samo ispisuje najveći trošak; plaćeno pokretanje traži odobrenje.

Rezultat 26. prosinca 2026. (podagenti `claude-haiku-5-5` i `claude-sonnet-5-6`, po jedan odgovor na zadatak; objašnjenja je ocijenio podagent koji nije znao autora, ljestvica 1–5):

| | Računski točno | Točnost | Jasnoća | Jezik | Bolji odgovor |
| --- | --- | --- | --- | --- | --- |
| Haiku 5.5 | 13/13 | 4,58 | 4,19 | 4,54 | 1 |
| Sonnet 5.6 | 13/13 | 4,96 | 5,00 | 4,85 | 19 |

Šest parova bilo je izjednačeno. Oba modela prepoznala su sve pogrešne pretpostavke i zadatak bez dovoljno podataka. Ozbiljne greške imao je samo Haiku, i to u hrvatskom: u tezi o romanu i u raščlambi rečenice. Zato sav hrvatski ide na Sonnet. Uz dodatnu uputu o koracima Haiku je ponovio 15 zadataka izvan hrvatskog na kojima je imao neku ocjenu 4 ili nižu. Jasnoća je porasla s 4,20 na 4,87, a točnost (4,80 → 4,67) i jezik (4,67 → 4,47) blago su pali. Jednom je najveću moguću površinu ponudio kao rješenje, pa uputa sada izričito traži da kaže koji podatak nedostaje; na dva takva zadatka zatim je odgovorio ispravno. Uzorak je malen, a okruženje podagenata razlikuje se od aplikacije, pa je ovo smjernica, a ne mjerenje aplikacije.

## Offline provjera budžeta

`npm test` uključuje sedam SQL testova u `__tests__/ai-profesor/ai-usage-ledger.test.js`.
Za ciljani prolaz u sastavljenoj aplikaciji pokrenuti:

```bash
npm test -- __tests__/ai-profesor/ai-usage-ledger.test.js
```

Testovi izvršavaju migraciju u zasebnoj PGlite bazi po testu i zatvaraju je u
`finally` bloku. Provjeravaju rezervaciju budžeta, idempotentan obračun,
statistiku, zadržavanje neizvjesne potrošnje, privilegije browser uloga,
ograničenje broja poruka i brisanje korisnika. Ne zovu AI pružatelja ni vanjsku
bazu. Taj prolaz ne potvrđuje primijenjene staging/produkcijske migracije,
PostgREST ni stvarnu mrežnu konkurentnost; provjere u nastavku i dalje vrijede.

## Konfiguracija i redoslijed

1. Potvrditi koja je Supabase baza povezana s ovom aplikacijom. Trenutačni repozitorij ne sadržava migracije za stari browser RPC `check_and_increment_ai_usage`; provjeriti stvarnu bazu prije promjene. Ne pokretati migraciju na produkciji bez pregleda rezultata na izoliranoj grani/staging bazi.
2. Primijeniti `supabase/migrations/20260922000000_ai_usage_ledger.sql` na staging. Testirati istodobne rezervacije, idempotentni završetak, RLS/grantove za `authenticated` i `anon`, prekinuti stream, brisanje korisnika i retenciju. Lokalni PGlite testovi pokrivaju SQL ponašanje, ali ne dokazuju PostgREST i stvarnu mrežnu konkurentnost.
3. Postaviti **server-only** `AI_MONTHLY_BUDGET_EUR_PRO=3` (eura po učeniku mjesečno, za sve AI funkcije zajedno; dopušten je zapis `3` ili `3.50`). Ranija varijabla `AI_MONTHLY_BUDGET_MICROUSD_PRO` više se ne čita. `AI_MONTHLY_BUDGET_EUR_STARTER` ne postavljati jer Standard nema AI. Preračun je u `lib/ai-usage/eur.js`: 1 EUR računa se kao 0,95 USD (ECB 24. 12. 2026.: 1,0695), pa je limit 2,85 USD, danas najviše 2,66 EUR. Bez valjane konfiguracije novi naplativi poziv staje prije pružatelja.
4. Provjeriti aktualni cjenik i modele prije uključivanja; kod modela koji nema cijenu poziv se odbija. Provjeriti da računi ne uključuju dodatne usluge poput web searcha, koje trenutni pozivi ne koriste.
5. Na stagingu testirati AI Profesora, objašnjenje, simulator, plan, usporedbu i briefing uz stvarni Anthropic završni `usage`. Usporediti mjesečni agregat s Anthropicovim izvještajem. Provjeriti ponašanje pri 429, 503, prekidu i `uncertain` rezervacijama.
   Potvrđeno odbijanje pružatelja (400/401/403/429) oslobađa rezervaciju; nedovršen stream bez završnog `message_delta` ostaje `uncertain` čak i ako iterator završi bez iznimke.
6. Tek nakon toga uključiti `AI_ENDPOINTS_ENABLED=true`. Ostaviti `AGENT_API_ENABLED=false` dok taj poseban put ne dobije ispravan capability gate i obračun. Ne proglašavati globalni GO dok direktni pozivi iz hrvatskih skripti nisu zamijenjeni sigurnim server rutama ili uklonjeni iz aktivne značajke.

## Povrat i održavanje

Zaustaviti nove AI pozive vraćanjem `AI_ENDPOINTS_ENABLED=false`; ne brisati već obračunate događaje. `ai_usage_prune()` je ograničen na service role i mora se zakazati tek nakon provjere na stagingu: sirovi događaji 90 dana, mjesečni agregati 13 mjeseci. Nepoznate rezervacije ostaju rezervirane dok se sigurno ne pomire; ne oslobađati ih samo zato što je korisnik zatvorio karticu. Zabilježiti broj `uncertain` stavki i provesti ručno pomirenje s izvještajem pružatelja.

## Baza znanja (isključena)

`AI_KNOWLEDGE_ENABLED=true` uključuje bazu znanja u `app/api/ai/znanje/`. Preduvjeti, ovim redom:

1. Primijenjene migracije `20261226115000_attempt_record.sql`, `20261226115100_attempt_record_backfill.sql` i `20261226120000_ai_knowledge.sql` iz modula `server`.
2. Ruta za ocjenjivanje upisuje pokušaj kao poslužitelj, s `verified = true` i ishodima po zadatku. Do tada svi zadaci ostaju zaključani.
3. Uvezeni izvori. `question_key` zadatka računa `taskKey()`, a općeg pitanja `questionKey()` iz `app/api/ai/znanje/text.js`. Tekst eseja i sažetka ne uvoziti kao zadatak, jer bi zaključao razgovor o pisanju.
4. Odgovori pripremljeni kroz `prepareAnswer()`: jedan model piše, drugi provjerava, račun potvrđuje program.

Zadatak zalijepljen u razgovor prepoznaje se po rijetkim nizovima od tri uzastopne riječi. Sve zadatke treba uvesti jednom naredbom, jer se popis nizova računa jednom po naredbi.
