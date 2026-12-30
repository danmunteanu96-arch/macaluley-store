import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import type { PostConfirmationTriggerEvent, PostConfirmationTriggerHandler } from "aws-lambda";
import { DynamoProfileRepository } from "../../../api/src/modules/accounts/profile/dynamo-profile.repository";
import type { ProfileWriter } from "../../../api/src/modules/accounts/profile/profile.contract";
import { provisionProfile } from "../../../api/src/modules/accounts/profile/provision-profile";

export async function saveProfileAfterSignUpConfirmation(
  event: PostConfirmationTriggerEvent,
  profileWriter: ProfileWriter,
): Promise<PostConfirmationTriggerEvent> {
  if (event.triggerSource === "PostConfirmation_ConfirmSignUp") {
    await provisionProfile(profileWriter, event.request.userAttributes);
  }
  return event;
}

let cachedProfileWriter: ProfileWriter | undefined;

export const handler: PostConfirmationTriggerHandler = async (event) => {
  const profileTableName = process.env.PROFILE_TABLE_NAME;
  if (!profileTableName) throw new Error("PROFILE_TABLE_NAME is required");
  cachedProfileWriter ??= new DynamoProfileRepository(new DynamoDBClient({}), profileTableName);
  return saveProfileAfterSignUpConfirmation(event, cachedProfileWriter);
};
