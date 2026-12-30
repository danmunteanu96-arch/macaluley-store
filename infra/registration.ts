import { Duration, RemovalPolicy, Stack } from "aws-cdk-lib";
import { HttpMethod, HttpNoneAuthorizer, type HttpApi } from "aws-cdk-lib/aws-apigatewayv2";
import { HttpJwtAuthorizer } from "aws-cdk-lib/aws-apigatewayv2-authorizers";
import { HttpLambdaIntegration } from "aws-cdk-lib/aws-apigatewayv2-integrations";
import { UserPool } from "aws-cdk-lib/aws-cognito";
import { PolicyStatement } from "aws-cdk-lib/aws-iam";
import type { Function } from "aws-cdk-lib/aws-lambda";
import { StringParameter } from "aws-cdk-lib/aws-ssm";
import { Construct } from "constructs";

export interface RegistrationProps {
  environment: "dev" | "prod";
  api: HttpApi;
  handler: Function;
}

// Assembled by S0 with the environment's HTTP API and Nest Lambda.
export class Registration extends Construct {
  constructor(scope: Construct, id: string, { environment, api, handler }: RegistrationProps) {
    super(scope, id);
    const resourcePrefix = `store-${environment}-accounts`;
    const pool = new UserPool(this, "Pool", {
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
    const client = pool.addClient("Client", {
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
    const parameterName = `/store/${environment}/accounts/client-id`;
    new StringParameter(this, "ClientId", { parameterName, stringValue: client.userPoolClientId });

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
    // These Cognito operations are public. Only SSM requires a Lambda role permission.
    const routes = {
      Registration: "/v1/accounts",
      ConfirmAccount: "/v1/accounts/confirm",
      ResendConfirmation: "/v1/accounts/resend-confirmation",
      Login: "/v1/accounts/login",
      RefreshSession: "/v1/accounts/refresh",
    } as const;
    for (const [name, path] of Object.entries(routes)) {
      api.addRoutes({
        path,
        methods: [HttpMethod.POST],
        authorizer: new HttpNoneAuthorizer(),
        integration: new HttpLambdaIntegration(name, handler),
      });
    }

    api.addRoutes({
      path: "/v1/accounts/logout",
      methods: [HttpMethod.POST],
      authorizer: new HttpJwtAuthorizer("LogoutToken", pool.userPoolProviderUrl, {
        jwtAudience: [client.userPoolClientId],
      }),
      authorizationScopes: ["aws.cognito.signin.user.admin"],
      integration: new HttpLambdaIntegration("Logout", handler),
    });
  }
}
