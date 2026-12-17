const mainStats = { 100: "hp", 101: "atk", 102: "def" };
const uniqueEffects = [
  ["Dano causado", "ATK"], ["Dano causado", "DEF"], ["Dano causado", "HP máx."],
  ["Dano recebido", "ATK", -1], ["Dano recebido", "DEF", -1], ["Dano recebido", "HP máx.", -1],
  ["ATK", "SPD"], ["ATK", "DEF"], ["ATK", "HP máx."],
  ["DEF", "ATK"], ["DEF", "SPD"], ["DEF", "HP máx."],
  ["HP máx.", "ATK"], ["HP máx.", "SPD"], ["HP máx.", "DEF"],
  ["Cura e escudo", "HP máx."],
];

export function suggestSiegeRelic(relics, unit, checks) {
  const base = { hp: unit?.baseStats?.con * 15, atk: unit?.baseStats?.atk, def: unit?.baseStats?.def };
  const equipped = new Set((unit?.relicIds ?? []).map(String));
  const options = Object.entries(relics ?? {}).flatMap(([id, relic]) => {
    const [mainCode, amount] = relic.main ?? [];
    const stat = mainStats[mainCode];
    if (!stat || !Number.isFinite(amount) || amount <= 0) return [];
    const check = checks.find((item) => item.stat === stat);
    const suggested = check && Number.isFinite(base[stat]) && base[stat] > 0 && check.target > 0;
    if (!suggested && !equipped.has(id)) return [];
    const score = suggested ? (base[stat] * amount / 100) / check.target : 0;
    return [{ id, stat, amount, relic, equipped: equipped.has(id), score }];
  });
  return options.sort((a, b) => b.score - a.score || Number(b.equipped) - Number(a.equipped))[0] ?? null;
}

export function describeRelicEffect(secondary) {
  const [code, threshold, amount] = secondary ?? [];
  const effect = uniqueEffects[code - 1];
  if (!effect || !Number.isFinite(threshold) || threshold <= 0 || !Number.isFinite(amount) || amount <= 0) return null;
  const [label, stat, sign = 1] = effect;
  return { label, stat, threshold, amount: sign * amount };
}
