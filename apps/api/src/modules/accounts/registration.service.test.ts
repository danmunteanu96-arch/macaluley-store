import assert from "node:assert/strict";
import { test } from "node:test";
import type { RegistrationInput } from "./registration.contract";
import { AccountAlreadyExists } from "./registration.errors";
import { RegistrationService } from "./registration.service";

const input = { name: "  Ana Test  ", email: "ANA@example.com", password: "Safe-Test123!" };
const accepted = { status: "accepted" };

test("registration normalizes identity, not password; duplicates get the same result", async () => {
  const calls: RegistrationInput[] = [];
  const service = new RegistrationService({
    async signUp(user) {
      calls.push(user);
      if (calls.length === 2) throw new AccountAlreadyExists();
    },
  });
  assert.deepEqual(await service.register(input), accepted);
  assert.deepEqual(await service.register(input), accepted);
  assert.deepEqual(calls, Array(2).fill({ name: "Ana Test", email: "ana@example.com", password: input.password }));
});

test("registration does not turn an unexpected upstream failure into success", async () => {
  const failure = new Error("upstream failed");
  const service = new RegistrationService({
    async signUp() {
      throw failure;
    },
  });
  await assert.rejects(service.register(input), (error) => error === failure);
});
