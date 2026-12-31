import { test } from "vitest";
import { App, Stack } from "aws-cdk-lib";
import { HttpApi } from "aws-cdk-lib/aws-apigatewayv2";
import { Function, Code, Runtime } from "aws-cdk-lib/aws-lambda";
import { Match, Template } from "aws-cdk-lib/assertions";
import { configureInfrastructure } from "./main";

test("retains the production user pool and prevents its accidental deletion", () => {
  const stack = new Stack(new App(), "ProductionTest");
  const api = new HttpApi(stack, "Api");
  const handler = new Function(stack, "Handler", {
    runtime: Runtime.NODEJS_24_X,
    handler: "index.handler",
    code: Code.fromInline("exports.handler = () => {};"),
  });
  configureInfrastructure(stack, { environment: "prod", api, handler });
  Template.fromStack(stack).hasResource("AWS::Cognito::UserPool", {
    DeletionPolicy: "Retain",
    UpdateReplacePolicy: "Retain",
    Properties: { DeletionProtection: "ACTIVE", UserPoolName: "store-prod-accounts-pool" },
  });
});

test("wires account routes and Cognito with access to only the configured SSM parameter", () => {
  const stack = new Stack(new App(), "Test");
  const api = new HttpApi(stack, "Api");
  const handler = new Function(stack, "Handler", {
    runtime: Runtime.NODEJS_24_X,
    handler: "index.handler",
    code: Code.fromInline("exports.handler = () => {};"),
  });
  configureInfrastructure(stack, { environment: "dev", api, handler });
  const template = Template.fromStack(stack);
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
    Environment: { Variables: { COGNITO_CLIENT_ID_PARAMETER: "/store/dev/accounts/client-id" } },
  });
  template.hasResourceProperties("AWS::IAM::Policy", {
    PolicyDocument: {
      Statement: [
        {
          Action: "ssm:GetParameter",
          Effect: "Allow",
          Resource: { "Fn::Join": ["", Match.arrayWith([":parameter/store/dev/accounts/client-id"])] },
        },
      ],
    },
  });
});
