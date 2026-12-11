import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { compareGuildCompositions, prepareGuildCompositions } from "../dist/siege-guild-compositions.js";

const readJson = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url)));
const data = readJson("../dist/data/siege-guild-compositions.json");
const catalog = readJson("../dist/data/monsters.json");
const monster = (id) => catalog.monsters.find((entry) => entry.id === id);

test("edita e desativa registros de forma independente, sem reaproveitar uma referência para outro trio", () => {
  const edited = structuredClone(data);
  const disabledDefense = edited.defenses[0];
  const removedAttack = edited.attacks.pop();
  disabledDefense.active = false;
  const withRefs = edited.attacks.find(({ id }) => id === "attack-henrik-riley-haegang");
  const [firstRef, otherRef] = withRefs.collaborative.references;
  firstRef.active = false;
  edited.attacks.push({
    id: "local-example",
    tower: "open",
    slots: [withRefs.slots[1], withRefs.slots[0], withRefs.slots[2]],
    collaborative: withRefs.collaborative,
  });

  const prepared = prepareGuildCompositions(edited, catalog);
  assert.equal(prepared.defenses.length, data.defenses.length - 1);
  assert.ok(!prepared.defenses.some(({ id }) => id === disabledDefense.id));
  assert.ok(!prepared.attacks.some(({ id }) => id === removedAttack.id));
  assert.deepEqual(prepared.attacks.find(({ id }) => id === withRefs.id).collaborative, [otherRef]);
  assert.deepEqual(prepared.attacks.find(({ id }) => id === "local-example").collaborative, []);
});

test("reconhece collab na defesa salva e exige a segunda ascensão onde o guia pede 2A", () => {
  const defense = data.defenses.find(({ id }) => id === "defense-fiona-rosemary-chamomile");
  const shumarTeam = data.defenses.find(({ id }) => id === "defense-morris-rex-shumar-dark");
  const makeUnit = (form) => ({ masterId: form.externalIds.com2us, unit_level: 40, class: 6 });
  const prepared = prepareGuildCompositions({ ...data, defenses: [shumarTeam, defense] }, catalog);
  const profile = {
    monstersById: {
      1: makeUnit(monster("ciri-dark")),
      2: makeUnit(monster("rosemary")),
      3: makeUnit(monster("chamomile")),
      4: makeUnit(monster("morris")),
      5: makeUnit(monster("rex")),
      6: makeUnit(monster("shumar")),
    },
    siegeDefenses: [{ unitIds: [1, 3, 2], equipment: [{ unitId: 1, runeIds: [], artifactIds: [123] }] }],
    runesById: {},
    artifactsById: { 123: {} },
  };

  const [saved, pending] = compareGuildCompositions(profile, prepared).defenses;
  assert.equal(saved.id, defense.id);
  assert.equal(saved.savedDeck, 1);
  assert.equal(saved.cards[0].gear.fromDeck, 1);
  assert.equal(saved.cards[0].gear.artifacts, 1);
  assert.equal(pending.cards[2].available, 1);
  assert.equal(pending.cards[2].eligible, 0);
  profile.monstersById[6] = makeUnit(monster("shumar-dark"));
  assert.equal(compareGuildCompositions(profile, prepared).defenses[1].owned, 3);
});
