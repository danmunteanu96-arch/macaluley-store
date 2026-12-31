import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import type { PostConfirmationTriggerEvent, PostConfirmationTriggerHandler } from "aws-lambda";
import { DynamoProfileRepository } from "../../../api/src/modules/accounts/profile/dynamo-profile.repository";
import type { ProfileRepository } from "../../../api/src/modules/accounts/profile/profile.contract";
import { provisionProfile } from "../../../api/src/modules/accounts/profile/provision-profile";

export async function saveProfileAfterSignUpConfirmation(
  event: PostConfirmationTriggerEvent,
  writer: Pick<ProfileRepository, "putIfAbsent">,
): Promise<PostConfirmationTriggerEvent> {
  if (event.triggerSource === "PostConfirmation_ConfirmSignUp") {
    const { sub, email, name } = event.request.userAttributes;
    await provisionProfile({ sub, email, name }, writer);
  }
  return event;
}

const dynamo = new DynamoDBClient({});

export const handler = (async (event: PostConfirmationTriggerEvent) => {
  const tableName = process.env.PROFILE_TABLE_NAME;
  if (!tableName) throw new Error("PROFILE_TABLE_NAME is required");
  return saveProfileAfterSignUpConfirmation(event, new DynamoProfileRepository(dynamo, tableName));
}) satisfies PostConfirmationTriggerHandler;
