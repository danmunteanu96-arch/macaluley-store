import { CfnOutput, Duration, Stack, type StackProps } from "aws-cdk-lib";
import { HttpApi } from "aws-cdk-lib/aws-apigatewayv2";
import { Code, Function, Runtime } from "aws-cdk-lib/aws-lambda";
import { LogGroup, RetentionDays } from "aws-cdk-lib/aws-logs";
import type { Construct } from "constructs";
import { Accounts } from "./accounts/accounts";

interface MainStackProps extends StackProps {
  assetPath: string;
}

export class MainStack extends Stack {
  constructor(scope: Construct, { assetPath, ...props }: MainStackProps) {
    super(scope, "StoreDev", { ...props, stackName: "store-dev" });

    const code = Code.fromAsset(assetPath);
    const api = new HttpApi(this, "Api");
    const handler = new Function(this, "AccountsApi", {
      runtime: Runtime.NODEJS_24_X,
      code,
      handler: "dist/apps/api/src/lambda.handler",
      timeout: Duration.seconds(15),
      logGroup: new LogGroup(this, "AccountsApiLogs", { retention: RetentionDays.ONE_WEEK }),
    });
    const profileWorker = new Function(this, "ProfileWorker", {
      runtime: Runtime.NODEJS_24_X,
      code,
      handler: "dist/apps/workers/src/accounts/save-profile-after-sign-up-confirmation.handler",
      timeout: Duration.seconds(4),
      logGroup: new LogGroup(this, "ProfileWorkerLogs", { retention: RetentionDays.ONE_WEEK }),
    });

    new Accounts(this, { environment: "dev", api, handler, profileWorker });
    new CfnOutput(this, "ApiUrl", { value: api.apiEndpoint });
  }
}
