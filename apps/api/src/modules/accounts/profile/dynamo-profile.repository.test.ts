import { ConditionalCheckFailedException, GetItemCommand, PutItemCommand } from "@aws-sdk/client-dynamodb";
import { expect, test, vi } from "vitest";
import { DynamoProfileRepository } from "./dynamo-profile.repository";

const profile = { sub: "buyer-1", name: "Ana" };
const metadata = { $metadata: {} };

test("uses an atomic insert and a replay does not replace the existing profile", async () => {
  const send = vi.fn().mockResolvedValueOnce(metadata)
    .mockRejectedValueOnce(new ConditionalCheckFailedException({ ...metadata, message: "Profile already exists" }));
  const repository = new DynamoProfileRepository({ send }, "profiles");

  await repository.putIfAbsent(profile);
  await expect(repository.putIfAbsent({ ...profile, name: "Changed name" })).resolves.toBeUndefined();

  for (const [command] of send.mock.calls) {
    expect(command).toBeInstanceOf(PutItemCommand);
    expect(command.input).toMatchObject({
      TableName: "profiles", ConditionExpression: "attribute_not_exists(#sub)",
      ExpressionAttributeNames: { "#sub": "sub" },
    });
  }
  expect(send.mock.calls[0][0].input.Item).toEqual({ sub: { S: "buyer-1" }, name: { S: "Ana" } });
});

test("reads by sub with strong consistency and maps real failures", async () => {
  const send = vi.fn().mockResolvedValueOnce({ ...metadata, Item: { sub: { S: "buyer-1" }, name: { S: "Ana" } } })
    .mockRejectedValueOnce(new Error("private DynamoDB detail"));
  const repository = new DynamoProfileRepository({ send }, "profiles");

  await expect(repository.get("buyer-1")).resolves.toEqual(profile);
  expect(send.mock.calls[0][0]).toBeInstanceOf(GetItemCommand);
  expect(send.mock.calls[0][0].input).toEqual({
    TableName: "profiles", Key: { sub: { S: "buyer-1" } }, ConsistentRead: true,
  });
  await expect(repository.get("buyer-1")).rejects.toMatchObject({ name: "ProfileUnavailable" });
});
