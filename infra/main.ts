import type { HttpApi } from "aws-cdk-lib/aws-apigatewayv2";
import { UserPoolOperation } from "aws-cdk-lib/aws-cognito";
import type { Function } from "aws-cdk-lib/aws-lambda";
import type { Construct } from "constructs";
import { AccountProfiles } from "./account-profiles";
import { Registration } from "./registration";

interface InfrastructureProps {
  environment: "dev" | "prod";
  api: HttpApi;
  apiHandler: Function;
  profileWorker: Function;
}

// Composition entry point: the environment stack supplies the HTTP API and Lambda functions.
export function configureInfrastructure(
  scope: Construct,
  { environment, api, apiHandler, profileWorker }: InfrastructureProps,
): void {
  const registration = new Registration(scope, "Accounts", { environment, api, handler: apiHandler });

  new AccountProfiles(scope, "AccountProfiles", {
    environment,
    api,
    handler: apiHandler,
    worker: profileWorker,
    issuer: registration.pool.userPoolProviderUrl,
    clientId: registration.client.userPoolClientId,
  });

  registration.pool.addTrigger(UserPoolOperation.POST_CONFIRMATION, profileWorker);
}
