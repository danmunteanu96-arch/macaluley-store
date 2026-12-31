import {
  ConditionalCheckFailedException,
  GetItemCommand,
  PutItemCommand,
  type AttributeValue,
  type GetItemCommandOutput,
  type PutItemCommandOutput,
} from "@aws-sdk/client-dynamodb";
import type { AccountProfile, ProfileRepository } from "./profile.contract";

interface ProfileTableClient {
  send(command: GetItemCommand): Promise<GetItemCommandOutput>;
  send(command: PutItemCommand): Promise<PutItemCommandOutput>;
}

function profileKey(sub: string) {
  return { PK: { S: `USER#${sub}` }, SK: { S: "PROFILE" } };
}

function profileField(item: Record<string, AttributeValue>, field: keyof AccountProfile): string {
  const value = item[field]?.S;
  if (!value) throw new Error("Invalid stored profile");
  return value;
}

export class DynamoProfileRepository implements ProfileRepository {
  constructor(
    private readonly client: ProfileTableClient,
    private readonly tableName: string,
  ) {}

  async putIfAbsent({ sub, email, name, createdAt, updatedAt }: AccountProfile): Promise<void> {
    try {
      await this.client.send(
        new PutItemCommand({
          TableName: this.tableName,
          Item: {
            ...profileKey(sub),
            sub: { S: sub },
            email: { S: email },
            name: { S: name },
            createdAt: { S: createdAt },
            updatedAt: { S: updatedAt },
          },
          ConditionExpression: "attribute_not_exists(PK)",
        }),
      );
    } catch (error) {
      if (!(error instanceof ConditionalCheckFailedException)) throw error;
    }
  }

  async findBySub(sub: string): Promise<AccountProfile | undefined> {
    const { Item } = await this.client.send(
      new GetItemCommand({
        TableName: this.tableName,
        Key: profileKey(sub),
        ConsistentRead: true,
      }),
    );
    if (!Item) return undefined;
    if (profileField(Item, "sub") !== sub) throw new Error("Invalid stored profile");
    return {
      sub,
      email: profileField(Item, "email"),
      name: profileField(Item, "name"),
      createdAt: profileField(Item, "createdAt"),
      updatedAt: profileField(Item, "updatedAt"),
    };
  }
}
