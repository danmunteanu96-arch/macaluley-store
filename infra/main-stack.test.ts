import { test } from "vitest";
import { App, Stack } from "aws-cdk-lib";
import { HttpApi } from "aws-cdk-lib/aws-apigatewayv2";
import { Function, Code, Runtime } from "aws-cdk-lib/aws-lambda";
import { Match, Template } from "aws-cdk-lib/assertions";
import { Accounts } from "./accounts/accounts";
import { MainStack } from "./main-stack";

test("the deployable dev stack uses the packaged handlers and exposes the API URL", ({ expect }) => {
  const stack = new MainStack(new App(), { assetPath: "tests/http" });
  expect(stack.node.id).toBe("StoreDev");
  expect(stack.stackName).toBe("store-dev");
  const template = Template.fromStack(stack);
  template.resourceCountIs("AWS::Lambda::Function", 2);
  template.hasResourceProperties("AWS::Lambda::Function", {
    Handler: "dist/apps/api/src/lambda.handler",
    Runtime: "nodejs24.x",
  });
  template.hasResourceProperties("AWS::Lambda::Function", {
    Handler: "dist/apps/workers/src/accounts/save-profile-after-sign-up-confirmation.handler",
    Runtime: "nodejs24.x",
  });
  template.hasResourceProperties("AWS::ApiGatewayV2::Route", {
    RouteKey: "GET /v1/me", AuthorizationType: "JWT",
  });
  template.hasResourceProperties("AWS::Cognito::UserPool", {
    LambdaConfig: { PostConfirmation: Match.anyValue() },
  });
  template.hasOutput("ApiUrl", { Value: Match.anyValue() });
});

function synthesize(environment: "dev" | "prod"): Template {
  const stack = new Stack(new App(), "Test");
  const api = new HttpApi(stack, "Api");
  const functionProps = {
    runtime: Runtime.NODEJS_24_X,
    handler: "index.handler",
    code: Code.fromInline("exports.handler = () => {};"),
  };
  const handler = new Function(stack, "Handler", functionProps);
  const profileWorker = new Function(stack, "ProfileWorker", functionProps);
  new Accounts(stack, { environment, api, handler, profileWorker });
  return Template.fromStack(stack);
}

test("retains the production user pool and profiles on deletion or replacement", () => {
  const template = synthesize("prod");
  template.hasResource("AWS::DynamoDB::Table", {
    DeletionPolicy: "Retain",
    UpdateReplacePolicy: "Retain",
    Properties: { DeletionProtectionEnabled: true, TableName: "store-prod-accounts-profiles" },
  });
  template.hasResource("AWS::Cognito::UserPool", {
    DeletionPolicy: "Retain",
    UpdateReplacePolicy: "Retain",
    Properties: { DeletionProtection: "ACTIVE", UserPoolName: "store-prod-accounts-pool" },
  });
});

test("wires account routes and Cognito with access to only the configured SSM parameter", () => {
  const template = synthesize("dev");
  template.hasResourceProperties("AWS::ApiGatewayV2::Route", {
    RouteKey: "POST /v1/accounts",
    AuthorizationType: "NONE",
  });
  for (const route of [
    "POST /v1/accounts/confirm",
    "POST /v1/accounts/resend-confirmation",
    "POST /v1/accounts/login",
    "POST /v1/accounts/refresh",
    "POST /v1/accounts/password-reset",
    "POST /v1/accounts/password-reset/confirm",
  ]) {
    template.hasResourceProperties("AWS::ApiGatewayV2::Route", { RouteKey: route, AuthorizationType: "NONE" });
  }
  template.hasResourceProperties("AWS::ApiGatewayV2::Route", {
    RouteKey: "POST /v1/accounts/logout",
    AuthorizationType: "JWT",
    AuthorizationScopes: ["aws.cognito.signin.user.admin"],
  });
  template.hasResourceProperties("AWS::ApiGatewayV2::Route", {
    RouteKey: "GET /v1/me",
    AuthorizationType: "JWT",
    AuthorizationScopes: Match.absent(),
    AuthorizerId: { Ref: Match.stringLikeRegexp("^ApiLogoutToken") },
  });
  template.resourceCountIs("AWS::ApiGatewayV2::Authorizer", 1);
  template.hasResourceProperties("AWS::ApiGatewayV2::Authorizer", {
    AuthorizerType: "JWT",
    IdentitySource: ["$request.header.Authorization"],
    JwtConfiguration: {
      Audience: [Match.objectLike({ Ref: Match.stringLikeRegexp("^AccountsPoolClient") })],
      Issuer: { "Fn::GetAtt": [Match.stringLikeRegexp("^AccountsPool"), "ProviderURL"] },
    },
  });
  template.hasResourceProperties("AWS::Cognito::UserPool", {
    UsernameAttributes: ["email"],
    UsernameConfiguration: { CaseSensitive: false },
    AutoVerifiedAttributes: ["email"],
    AccountRecoverySetting: { RecoveryMechanisms: [{ Name: "verified_email", Priority: 1 }] },
    AdminCreateUserConfig: { AllowAdminCreateUserOnly: false },
    Policies: {
      PasswordPolicy: Match.objectLike({
        MinimumLength: 12,
        RequireLowercase: true,
        RequireUppercase: true,
        RequireNumbers: true,
        RequireSymbols: true,
      }),
    },
  });
  template.hasResourceProperties("AWS::Cognito::UserPoolGroup", {
    GroupName: "admin",
    UserPoolId: { Ref: Match.stringLikeRegexp("^AccountsPool") },
    RoleArn: Match.absent(),
  });
  template.hasResourceProperties("AWS::Cognito::UserPoolClient", {
    GenerateSecret: false,
    PreventUserExistenceErrors: "ENABLED",
    ExplicitAuthFlows: Match.arrayWith(["ALLOW_USER_PASSWORD_AUTH"]),
    AccessTokenValidity: 15,
    IdTokenValidity: 15,
    RefreshTokenValidity: 43200,
    TokenValidityUnits: { AccessToken: "minutes", IdToken: "minutes", RefreshToken: "minutes" },
    EnableTokenRevocation: true,
  });
  template.hasResourceProperties("AWS::SSM::Parameter", { Name: "/store/dev/accounts/client-id", Type: "String" });
  template.hasResourceProperties("AWS::Lambda::Function", {
    Environment: { Variables: {
      COGNITO_CLIENT_ID_PARAMETER: "/store/dev/accounts/client-id",
      PROFILE_TABLE_NAME: { Ref: Match.stringLikeRegexp("^AccountProfilesTable") },
    } },
  });
  template.hasResourceProperties("AWS::IAM::Policy", {
    PolicyDocument: {
      Statement: [
        {
          Action: "ssm:GetParameter",
          Effect: "Allow",
          Resource: { "Fn::Join": ["", Match.arrayWith([":parameter/store/dev/accounts/client-id"])] },
        },
        {
          Action: ["dynamodb:GetItem", "dynamodb:PutItem"],
          Effect: "Allow",
          Resource: { "Fn::GetAtt": [Match.stringLikeRegexp("^AccountProfilesTable"), "Arn"] },
        },
      ],
    },
  });
});
