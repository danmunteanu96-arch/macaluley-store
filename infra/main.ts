import type { HttpApi } from "aws-cdk-lib/aws-apigatewayv2";
import { UserPoolOperation } from "aws-cdk-lib/aws-cognito";
import type { Function } from "aws-cdk-lib/aws-lambda";
import type { Construct } from "constructs";
import { AccountProfiles } from "./account-profiles";
import { addAccountRoutes } from "./accounts-routes";
import { AccountsCognito } from "./cognito";

interface InfrastructureProps {
  environment: "dev" | "prod";
  api: HttpApi;
  handler: Function;
  profileWorker: Function;
}

// The environment stack supplies the HTTP API and both Lambda functions.
export function configureInfrastructure(
  scope: Construct,
  { environment, api, handler, profileWorker }: InfrastructureProps,
): void {
  const cognito = new AccountsCognito(scope, "Accounts", { environment, handler });
  const profiles = new AccountProfiles(scope, "AccountProfiles", { environment, profileWorker });
  profiles.grantReadAndRepairTo(handler);
  cognito.pool.addTrigger(UserPoolOperation.POST_CONFIRMATION, profileWorker);

  addAccountRoutes({
    api,
    handler,
    issuer: cognito.pool.userPoolProviderUrl,
    clientId: cognito.client.userPoolClientId,
  });
}
