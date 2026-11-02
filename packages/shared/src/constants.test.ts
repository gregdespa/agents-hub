import assert from "node:assert/strict";
import test from "node:test";
import { AGENT_MODELS, DEFAULT_AGENT_MODEL, agentModelLabel, isAgentModel } from "./constants.ts";

test("Haiku est le modèle par défaut et fait partie de la liste", () => {
  assert.equal(DEFAULT_AGENT_MODEL, "claude-haiku-5-5");
  assert.ok(isAgentModel(DEFAULT_AGENT_MODEL));
  assert.equal(AGENT_MODELS[0].id, DEFAULT_AGENT_MODEL);
});

test("isAgentModel refuse un identifiant inconnu", () => {
  assert.equal(isAgentModel("claude-opus-5-5"), true);
  assert.equal(isAgentModel("gpt-5"), false);
});

test("agentModelLabel", () => {
  assert.equal(agentModelLabel("claude-sonnet-5-5"), "Sonnet 5.5");
  assert.equal(agentModelLabel("inconnu"), "inconnu");
  assert.equal(agentModelLabel(null), "—");
});
