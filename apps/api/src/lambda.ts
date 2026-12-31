import serverlessExpress from "@codegenie/serverless-express";
import { CognitoIdentityProviderClient } from "@aws-sdk/client-cognito-identity-provider";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { SSMClient } from "@aws-sdk/client-ssm";
import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2, Handler } from "aws-lambda";
import { createApp } from "./app";
import { CognitoAccountsService } from "./modules/accounts/cognito/cognito-accounts.service";
import { createCognitoClientIdReader } from "./modules/accounts/cognito/cognito-client-id";

import { readCognitoConfirmedProfile } from "./modules/accounts/me/cognito-confirmed-profile";
import { MeService } from "./modules/accounts/me/me.service";
import { DynamoProfileRepository } from "./modules/accounts/profile/dynamo-profile.repository";
import { provisionProfile } from "./modules/accounts/profile/provision-profile";

type Proxy = ReturnType<typeof serverlessExpress<APIGatewayProxyEventV2, APIGatewayProxyResultV2>>;
let proxy: Promise<Proxy> | undefined;

async function initialize(): Promise<Proxy> {
  const parameter = process.env.COGNITO_CLIENT_ID_PARAMETER;
  if (!parameter) throw new Error("COGNITO_CLIENT_ID_PARAMETER is required");
  const tableName = process.env.PROFILE_TABLE_NAME;
  if (!tableName) throw new Error("PROFILE_TABLE_NAME is required");
  const clientId = createCognitoClientIdReader(new SSMClient({}), parameter);
  const cognito = new CognitoIdentityProviderClient({});
  const auth = new CognitoAccountsService(cognito, clientId);
  const profiles = new DynamoProfileRepository(new DynamoDBClient({}), tableName);
  const me = new MeService({
    findBySub: sub => profiles.findBySub(sub),
    readConfirmed: token => readCognitoConfirmedProfile(cognito, token),
    provision: profile => provisionProfile(profile, profiles),
  });
  const app = await createApp(auth, me);
  await app.init();
  return serverlessExpress<APIGatewayProxyEventV2, APIGatewayProxyResultV2>({
    app: app.getHttpAdapter().getInstance(),
    respondWithErrors: false,
    log: {
      error: () => console.error("HTTP adapter failure"),
      warn: () => {},
      info: () => {},
      debug: () => {},
      verbose: () => {},
    },
  });
}

export const handler: Handler<APIGatewayProxyEventV2, APIGatewayProxyResultV2> = async (event, context) => {
  const run = await (proxy ??= initialize().catch((error: unknown) => {
    proxy = undefined;
    throw error;
  }));
  // The bridge returns a promise in buffered mode; the callback is only needed by its legacy types.
  const response = await run(event, context, () => {});
  if (response === undefined) throw new Error("HTTP adapter returned no response");
  return response;
};
