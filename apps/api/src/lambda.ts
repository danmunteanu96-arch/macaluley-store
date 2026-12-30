import serverlessExpress from "@codegenie/serverless-express";
import { CognitoIdentityProviderClient } from "@aws-sdk/client-cognito-identity-provider";
import { SSMClient } from "@aws-sdk/client-ssm";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2, Handler } from "aws-lambda";
import { DynamoProfileRepository } from "./modules/accounts/profile/dynamo-profile.repository";
import { createApp } from "./app";
import { createCognitoClientIdReader } from "./modules/accounts/cognito/cognito-client-id";
import { CognitoConfirmation } from "./modules/accounts/cognito/cognito-confirmation";
import { CognitoSignUp } from "./modules/accounts/cognito/cognito-sign-up";
import { CognitoCurrentUser } from "./modules/accounts/cognito/cognito-current-user";
import { ProfileService } from "./modules/accounts/profile/profile.service";

type Proxy = ReturnType<typeof serverlessExpress<APIGatewayProxyEventV2, APIGatewayProxyResultV2>>;
let proxy: Promise<Proxy> | undefined;

async function initialize(): Promise<Proxy> {
  const parameter = process.env.COGNITO_CLIENT_ID_PARAMETER;
  if (!parameter) throw new Error("COGNITO_CLIENT_ID_PARAMETER is required");
  const table = process.env.PROFILE_TABLE_NAME;
  if (!table) throw new Error("PROFILE_TABLE_NAME is required");
  const clientId = createCognitoClientIdReader(new SSMClient({}), parameter);
  const cognito = new CognitoIdentityProviderClient({});
  const profiles = new ProfileService(
    new DynamoProfileRepository(new DynamoDBClient({}), table),
    new CognitoCurrentUser(cognito),
  );
  const app = await createApp(
    new CognitoSignUp(cognito, clientId),
    new CognitoConfirmation(cognito, clientId),
    profiles,
  );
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
