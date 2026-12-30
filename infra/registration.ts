import { RemovalPolicy, Stack } from "aws-cdk-lib";
import { HttpMethod, HttpNoneAuthorizer, type HttpApi } from "aws-cdk-lib/aws-apigatewayv2";
import { HttpLambdaIntegration } from "aws-cdk-lib/aws-apigatewayv2-integrations";
import { UserPool, type UserPoolClient } from "aws-cdk-lib/aws-cognito";
import { PolicyStatement } from "aws-cdk-lib/aws-iam";
import type { Function } from "aws-cdk-lib/aws-lambda";
import { StringParameter } from "aws-cdk-lib/aws-ssm";
import { Construct } from "constructs";

export interface RegistrationProps {
  environment: "dev" | "prod";
  api: HttpApi;
  handler: Function;
}

export class Registration extends Construct {
  readonly pool: UserPool;
  readonly client: UserPoolClient;

  constructor(scope: Construct, id: string, { environment, api, handler }: RegistrationProps) {
    super(scope, id);
    const resourcePrefix = `store-${environment}-accounts`;
    this.pool = new UserPool(this, "Pool", {
      userPoolName: `${resourcePrefix}-pool`,
      signInAliases: { email: true },
      signInCaseSensitive: false,
      selfSignUpEnabled: true,
      autoVerify: { email: true },
      standardAttributes: { fullname: { required: true, mutable: true } },
      passwordPolicy: {
        minLength: 12,
        requireDigits: true,
        requireLowercase: true,
        requireUppercase: true,
        requireSymbols: true,
      },
      removalPolicy: environment === "prod"  ? RemovalPolicy.RETAIN : RemovalPolicy.DESTROY,
      deletionProtection: environment === "prod",
    });
    this.client = this.pool.addClient("Client", {
      userPoolClientName: `${resourcePrefix}-api`,
      generateSecret: false,
      preventUserExistenceErrors: true,
      disableOAuth: true,
    });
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
    // Cognito sign-up and confirmation routes do not require an access token.
    const routes = {
      Registration: "/v1/accounts",
      ConfirmAccount: "/v1/accounts/confirm",
      ResendConfirmation: "/v1/accounts/resend-confirmation",
    } as const;
    for (const [name, path] of Object.entries(routes)) {
      api.addRoutes({
        path,
        methods: [HttpMethod.POST],
        authorizer: new HttpNoneAuthorizer(),
        integration: new HttpLambdaIntegration(name, handler),
      });
    }
  }
}
