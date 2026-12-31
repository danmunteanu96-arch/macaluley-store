import { Duration, RemovalPolicy, Stack } from "aws-cdk-lib";
import { AccountRecovery, CfnUserPoolGroup, UserPool, type UserPoolClient } from "aws-cdk-lib/aws-cognito";
import { PolicyStatement } from "aws-cdk-lib/aws-iam";
import type { Function } from "aws-cdk-lib/aws-lambda";
import { StringParameter } from "aws-cdk-lib/aws-ssm";
import { Construct } from "constructs";

interface AccountsCognitoProps {
  environment: "dev" | "prod";
  handler: Function;
}

export class AccountsCognito extends Construct {
  readonly pool: UserPool;
  readonly client: UserPoolClient;

  constructor(scope: Construct, id: string, { environment, handler }: AccountsCognitoProps) {
    super(scope, id);
    const resourcePrefix = `store-${environment}-accounts`;
    this.pool = new UserPool(this, "Pool", {
      userPoolName: `${resourcePrefix}-pool`,
      signInAliases: { email: true },
      signInCaseSensitive: false,
      selfSignUpEnabled: true,
      autoVerify: { email: true },
      accountRecovery: AccountRecovery.EMAIL_ONLY,
      standardAttributes: { fullname: { required: true, mutable: true } },
      passwordPolicy: {
        minLength: 12,
        requireDigits: true,
        requireLowercase: true,
        requireUppercase: true,
        requireSymbols: true,
      },
      removalPolicy: environment === "prod" ? RemovalPolicy.RETAIN : RemovalPolicy.DESTROY,
      deletionProtection: environment === "prod",
    });
    this.client = this.pool.addClient("Client", {
      userPoolClientName: `${resourcePrefix}-api`,
      generateSecret: false,
      preventUserExistenceErrors: true,
      disableOAuth: true,
      authFlows: { userPassword: true, userSrp: true, custom: true },
      accessTokenValidity: Duration.minutes(15),
      idTokenValidity: Duration.minutes(15),
      refreshTokenValidity: Duration.days(30),
      enableTokenRevocation: true,
    });
    new CfnUserPoolGroup(this, "AdminGroup", { groupName: "admin", userPoolId: this.pool.userPoolId });
    const parameterName = `/store/${environment}/accounts/client-id`;
    new StringParameter(this, "ClientId", { parameterName, stringValue: this.client.userPoolClientId });

    handler.addEnvironment("COGNITO_CLIENT_ID_PARAMETER", parameterName);
    handler.addEnvironment("STORE_ENV", environment);
    handler.addToRolePolicy(
      new PolicyStatement({
        actions: ["ssm:GetParameter"],
        resources: [
          Stack.of(this).formatArn({ service: "ssm", resource: "parameter", resourceName: parameterName.slice(1) }),
        ],
      }),
    );
  }
}
