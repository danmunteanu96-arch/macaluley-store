import {
  ConditionalCheckFailedException,
  GetItemCommand,
  PutItemCommand,
  type GetItemCommandOutput,
  type PutItemCommandOutput,
} from "@aws-sdk/client-dynamodb";
import { confirmedProfile } from "./confirmed-profile";
import type { Profile, ProfileRepository } from "./profile.contract";
import { ProfileUnavailable } from "../../../common/errors/accounts/profile.errors";

interface ProfileTableClient {
  send(command: GetItemCommand): Promise<GetItemCommandOutput>;
  send(command: PutItemCommand): Promise<PutItemCommandOutput>;
}

export class DynamoProfileRepository implements ProfileRepository {
  constructor(
    private readonly dynamo: ProfileTableClient,
    private readonly tableName: string,
  ) {}

  async get(sub: string): Promise<Profile | undefined> {
    const { Item } = await this.run(() =>
      this.dynamo.send(
        new GetItemCommand({
          TableName: this.tableName,
          Key: { sub: { S: sub } },
          ConsistentRead: true,
        }),
      ),
    );
    if (!Item) return undefined;
    if (Item.sub?.S !== sub) throw new ProfileUnavailable();
    return confirmedProfile(sub, Item.name?.S);
  }

  putIfAbsent({ sub, name }: Profile): Promise<void> {
    return this.run(
      async () => {
        await this.dynamo.send(
          new PutItemCommand({
            TableName: this.tableName,
            Item: { sub: { S: sub }, name: { S: name } },
            ConditionExpression: "attribute_not_exists(#sub)",
            ExpressionAttributeNames: { "#sub": "sub" },
          }),
        );
      },
      () => undefined,
    );
  }

  private async run<T>(send: () => Promise<T>, duplicate?: () => T): Promise<T> {
    try {
      return await send();
    } catch (error) {
      if (duplicate && error instanceof ConditionalCheckFailedException) return duplicate();
      throw new ProfileUnavailable();
    }
  }
}
