import type { HttpApi } from "aws-cdk-lib/aws-apigatewayv2";
import type { Function } from "aws-cdk-lib/aws-lambda";
import type { Construct } from "constructs";
import { addAccountRoutes } from "./accounts-routes";
import { AccountsCognito } from "./cognito";

interface InfrastructureProps {
  environment: "dev" | "prod";
  api: HttpApi;
  handler: Function;
}

// The environment stack supplies the HTTP API and Nest Lambda.
export function configureInfrastructure(scope: Construct, { environment, api, handler }: InfrastructureProps): void {
  const cognito = new AccountsCognito(scope, "Accounts", { environment, handler });

  addAccountRoutes({
    api,
    handler,
    issuer: cognito.pool.userPoolProviderUrl,
    clientId: cognito.client.userPoolClientId,
  });
}
