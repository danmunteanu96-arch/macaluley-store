import type { HttpApi } from "aws-cdk-lib/aws-apigatewayv2";
import { UserPoolOperation } from "aws-cdk-lib/aws-cognito";
import type { Function } from "aws-cdk-lib/aws-lambda";
import type { Construct } from "constructs";
import { AccountsCognito } from "./cognito";
import { AccountProfiles } from "./profiles";
import { addAccountRoutes } from "./routes";

interface AccountsProps {
  environment: "dev" | "prod";
  api: HttpApi;
  handler: Function;
  profileWorker: Function;
}

export class Accounts {
  constructor(stack: Construct, { environment, api, handler, profileWorker }: AccountsProps) {
    // Keep these constructs directly under the stack to preserve their logical IDs.
    const cognito = new AccountsCognito(stack, "Accounts", { environment, handler });
    const profiles = new AccountProfiles(stack, "AccountProfiles", { environment, profileWorker });
    profiles.grantReadAndRepairTo(handler);
    cognito.pool.addTrigger(UserPoolOperation.POST_CONFIRMATION, profileWorker);

    addAccountRoutes({
      api,
      handler,
      issuer: cognito.pool.userPoolProviderUrl,
      clientId: cognito.client.userPoolClientId,
    });
  }
}
