import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { addArtifactRecommendations, artifactBand, describeArtifact, scoreArtifact } from "../dist/artifact-assessment.js";

const data = (name) => JSON.parse(readFileSync(new URL(`../dist/data/${name}.json`, import.meta.url)));
const policy = data("siege-artifact-assessment");

function artifact(type, restriction, substats, level = 15) {
  return {
    type, attribute: type === 1 ? restriction : 0, unit_style: type === 2 ? restriction : 0,
    main: [100, 1500], substats, level, natural_rank: 5,
  };
}

test("decodifica o slot, as reduções e as casas decimais do SWEX", () => {
  const piece = describeArtifact(artifact(1, 1, [[307, 15], [214, 6], [218, 0.26], [999, 4]]));
  assert.equal(piece.restrictionLabel, "Água");
  assert.deepEqual(piece.main, { label: "HP", value: 1500 });
  assert.deepEqual(piece.lines.map(({ label, value, reduction }) => [label, value, Boolean(reduction)]), [
    ["Dano recebido de Vento", 15, true], ["Dano crítico recebido", 6, true],
    ["Dano adicional por HP", 0.26, false], ["Efeito #999", 4, false],
  ]);
  const incomplete = scoreArtifact(piece, policy, "tank");
  assert.equal(incomplete.rolls, null);
  assert.equal(incomplete.incomplete, true);
  assert.equal(scoreArtifact(describeArtifact(artifact(1, 1, [[307, 18]], 12)), policy, "tank").fit, null);
});

test("qualidade dos rolls é independente do encaixe e usa os cortes da régua", () => {
  const piece = describeArtifact(artifact(1, 1, [[214, 16], [307, 12], [306, 6], [308, 6]]));
  const tank = scoreArtifact(piece, policy, "tank");
  const damage = scoreArtifact(piece, policy, "damage");
  assert.equal(tank.rolls, damage.rolls);
  assert.equal(tank.rolls, 5);
  assert.equal(artifactBand(tank.fit, policy).id, "strong");
  assert.equal(artifactBand(damage.fit, policy).id, "below");
  assert.equal(artifactBand(3, policy).id, "developing");
});

const unit = (id, attribute, masterId, classId = 6) => ({ id, masterId, attribute, class: classId });
const inventory = {
  1: artifact(1, 1, [[307, 20], [214, 6]]),
  2: artifact(1, 98, [[307, 15], [214, 4]]),
  3: artifact(2, 3, [[214, 10]]),
  4: artifact(2, 98, [[214, 5]]),
  5: artifact(1, 2, [[307, 30], [214, 14]]),
  6: artifact(2, 2, [[214, 17]]),
};
const monsterTypes = { 1000: 3, 2000: 4 };

function team(id, savedDeck, units, planId = "tank") {
  return {
    entry: { id, savedDeck, cards: units.map((value) => ({ fitUnits: [value] })) },
    pick: { id, fit: { planId, builds: units.map(({ id }) => ({ unitId: id, artifactRole: "shield-tank" })) } },
  };
}

const teamPieces = ({ fit }, index = 0) => fit.builds[index].artifacts.pieces.map((piece) => piece?.id);

test("reserva artefatos de outras defesas e permite reaproveitar os do próprio deck", () => {
  const first = team("first", null, [unit(100, 1, 1000)]);
  const second = team("second", 1, [unit(110, 1, 1000)]);
  const third = team("third", null, [unit(120, 1, 1000)]);
  const decks = [{ equipment: [{ artifactIds: [1, 3] }] }];
  const ranked = [first, second, third];
  const picks = addArtifactRecommendations(ranked.map(({ pick }) => pick), ranked.map(({ entry }) => entry),
    inventory, decks, policy, monsterTypes, "defenses");
  assert.deepEqual(picks.map((pick) => teamPieces(pick)), [["2", "4"], ["1", "3"], [undefined, undefined]]);
});

test("distribui as peças compatíveis por trio e permite repetir entre ataques", () => {
  const lineup = [unit(100, 1, 1000), unit(101, 1, 2000), unit(102, 1, 1000, 5)];
  const first = team("first", null, lineup);
  const second = team("second", null, lineup);
  const picks = addArtifactRecommendations([first.pick, second.pick], [first.entry, second.entry], inventory,
    [], policy, monsterTypes, "attacks");
  for (const pick of picks) {
    assert.deepEqual(teamPieces(pick, 0), ["1", "3"]);
    assert.deepEqual(teamPieces(pick, 1), ["2", "4"]);
    assert.deepEqual(teamPieces(pick, 2), [undefined, undefined]);
  }
});

test("consolida os efeitos dos dois slots e sinaliza as faltas contra Lushen", () => {
  const { pick, entry } = team("defense-fiona-vigor-chamomile", null, [unit(100, 1, 1000)]);
  const pieces = { 1: artifact(1, 1, [[307, 10], [214, 2]]), 3: artifact(2, 3, [[214, 5]]) };
  addArtifactRecommendations([pick], [entry], pieces, [], policy, monsterTypes, "defenses");
  assert.equal(pick.fit.artifactThreat, "Lushen");
  assert.deepEqual(pick.fit.builds[0].artifacts.targets.map(({ code, value, target }) => [code, value, target]), [
    [214, 7, 6], [307, 10, 12],
  ]);
});

test("a régua pública referencia funções, composições e variantes existentes", () => {
  const { attacks, defenses } = data("siege-guild-compositions");
  const roles = data("siege-rune-assessment");
  const teams = new Map([...attacks, ...defenses].map((team) => [team.id, team]));
  for (const name of [...Object.keys(roles.attackFit.roles), ...Object.keys(roles.defenseFit.roles)]) {
    assert.ok(policy.roles[policy.runeRoles[name]], name);
  }
  for (const [id, plans] of Object.entries(policy.plans)) {
    for (const [variant, config] of Object.entries(plans)) {
      const plan = teams.get(id)?.runeFit.plans.find(({ id }) => id === variant);
      assert.ok(plan, `${id}/${variant}`);
      for (const [index, { role }] of Object.entries(config.slots ?? {})) {
        assert.ok(plan.roles[index]);
        if (role) assert.ok(policy.roles[role], role);
      }
    }
  }
});
