import { check, literal, print } from './check-port.mjs';
await check('eur.blood', 'ai_eur', ref => {
  const inputs = ['', '0', '00.00', '0.01', '3', '3.50', '999.99', '1000', '1.', '.5', '-1', '+1', '1.234', ' 1', '1 ', '1,2', '1e2', 'abc'];
  for (let n = 0; n < 1000; n += 7) inputs.push((n / 100).toFixed(2));
  return [
    ...inputs.map(s => ({
      code: `let v = eur_to_micro_usd(${literal(s)}); match v { .Some(n) => { std.sys.Stdio.write_out("$n\\n")? }, .None => { std.sys.Stdio.write_out("-\\n")? } }`,
      expected: String(ref.eurToMicroUsd(s) ?? '-'),
    })),
    // Compare scaled conversion within the same integer unit.
    ...[0, 1, 9500, 1000000, 95000000].map(n => ({
      code: print(`(micro_usd_to_eur(${n}.0) * 1000000.0).round().to_u64()`),
      expected: String(Math.round(ref.microUsdToEur(n) * 1000000)),
    })),
  ];
});
