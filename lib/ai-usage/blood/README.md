# Pretvorba EUR u mikro-USD

Port `lib/ai-usage/eur.js` prihvaća decimalni tekst s najviše tri znamenke
prije točke i dvije poslije. None odgovara JavaScript null. Brojčani
argument za povratnu pretvorbu ima tip f64. Tečaj je isti kao u izvoru.

## Provjera

Blood 0.0.30 uz Clang i Node 24. Iz korijena repozitorija pokrenuti

```sh
bash lib/ai-usage/blood/run.sh
```

Usporedba koristi izvor iz iste revizije. Ovaj izdvojeni kod još nije povezan s aktivnim rutama.
