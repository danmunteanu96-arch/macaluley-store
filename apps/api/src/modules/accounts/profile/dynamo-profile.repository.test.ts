import { ConditionalCheckFailedException, GetItemCommand, PutItemCommand } from "@aws-sdk/client-dynamodb";
import { expect, test, vi } from "vitest";
import { DynamoProfileRepository } from "./dynamo-profile.repository";

const profile = {
  sub: "buyer-1", email: "buyer@example.com", name: "Ana",
  createdAt: "2026-05-01T12:00:00.000Z", updatedAt: "2026-05-01T12:00:00.000Z",
};
const metadata = { $metadata: {} };
const key = { PK: { S: "USER#buyer-1" }, SK: { S: "PROFILE" } };
const item = {
  ...key, sub: { S: profile.sub }, email: { S: profile.email }, name: { S: profile.name },
  createdAt: { S: profile.createdAt }, updatedAt: { S: profile.updatedAt },
};

test("an atomic insert ignores duplicate deliveries without replacing the original profile", async () => {
  const send = vi.fn<(command: GetItemCommand | PutItemCommand) => Promise<typeof metadata>>()
    .mockResolvedValueOnce(metadata)
    .mockRejectedValueOnce(new ConditionalCheckFailedException({ ...metadata, message: "Profile already exists" }));
  const repository = new DynamoProfileRepository({ send }, "profiles");

  await expect(Promise.all([
    repository.putIfAbsent(profile), repository.putIfAbsent({ ...profile, name: "Changed" }),
  ])).resolves.toEqual([undefined, undefined]);

  expect(send.mock.calls[0][0]).toBeInstanceOf(PutItemCommand);
  expect(send.mock.calls[0][0].input).toEqual({
    TableName: "profiles", Item: item, ConditionExpression: "attribute_not_exists(PK)",
  });
  expect(send.mock.calls[1][0].input).toMatchObject({
    Item: { ...item, name: { S: "Changed" } }, ConditionExpression: "attribute_not_exists(PK)",
  });
});

test("propagates a write failure and retries with the same key", async () => {
  const failure = new Error("database unavailable");
  const send = vi.fn().mockRejectedValueOnce(failure).mockResolvedValueOnce(metadata);
  const repository = new DynamoProfileRepository({ send }, "profiles");

  await expect(repository.putIfAbsent(profile)).rejects.toBe(failure);
  await expect(repository.putIfAbsent(profile)).resolves.toBeUndefined();
  expect(send.mock.calls[0][0].input).toEqual(send.mock.calls[1][0].input);
});

test("reads by sub with strong consistency and reports absent records", async () => {
  const send = vi.fn().mockResolvedValueOnce({ ...metadata, Item: item }).mockResolvedValueOnce(metadata);
  const repository = new DynamoProfileRepository({ send }, "profiles");

  await expect(repository.findBySub(profile.sub)).resolves.toEqual(profile);
  expect(send.mock.calls[0][0]).toBeInstanceOf(GetItemCommand);
  expect(send.mock.calls[0][0].input).toEqual({ TableName: "profiles", Key: key, ConsistentRead: true });
  await expect(repository.findBySub(profile.sub)).resolves.toBeUndefined();
});

test.each([{ ...item, email: undefined }, { ...item, sub: { S: "other-account" } }])(
  "refuses invalid or mismatched profile records",
  async (Item) => {
    const repository = new DynamoProfileRepository({ send: vi.fn().mockResolvedValue({ ...metadata, Item }) }, "profiles");

    await expect(repository.findBySub(profile.sub)).rejects.toThrow("Invalid stored profile");
  },
);
