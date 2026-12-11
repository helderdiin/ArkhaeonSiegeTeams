import assert from "node:assert/strict";
import test from "node:test";
import { evaluateDupes } from "../dist/swex-dupes.js";

const target = { name: "Exemplo 2A", min: 3, max: 4, awakenLevel: 2, forms: new Map([[1, 1], [2, 2]]) };
const caps = { 1: [[100, 4]], 2: [[200, 3], [201, 2]] };

test("2A exclui cópias pré-despertar e full skill usa os limites da forma atual", () => {
  const monstersById = {
    base: { masterId: 1, skills: [[100, 4]] },
    full: { masterId: 2, skills: [[201, 2], [200, 3]] },
    partial: { masterId: 2, skills: [[200, 2], [201, 2]] },
    missing: { masterId: 2, skills: [[200, 3]] },
    changed: { masterId: 2, skills: [[200, 4], [201, 2]] },
  };
  const [result] = evaluateDupes({ monstersById }, [target], caps);
  assert.equal(result.count, 4);
  assert.equal(result.pending, 1);
  assert.equal(result.fullSkill, 1);
  assert.equal(result.unknownSkills, 2);
  assert.equal(result.state, "ideal");
});

test("preserva a quantidade quando o catálogo de níveis de skill não tem a forma", () => {
  const monstersById = { only: { masterId: 2, skills: [[200, 3], [201, 2]] } };
  const [result] = evaluateDupes({ monstersById }, [target]);
  assert.equal(result.count, 1);
  assert.equal(result.fullSkill, 0);
  assert.equal(result.unknownSkills, 1);
});
