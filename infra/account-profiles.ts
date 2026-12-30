import { RemovalPolicy } from "aws-cdk-lib";
import { HttpMethod, type HttpApi } from "aws-cdk-lib/aws-apigatewayv2";
import { HttpJwtAuthorizer } from "aws-cdk-lib/aws-apigatewayv2-authorizers";
import { HttpLambdaIntegration } from "aws-cdk-lib/aws-apigatewayv2-integrations";
import { AttributeType, BillingMode, Table } from "aws-cdk-lib/aws-dynamodb";
import { PolicyStatement } from "aws-cdk-lib/aws-iam";
import type { Function } from "aws-cdk-lib/aws-lambda";
import { Construct } from "constructs";
import { COGNITO_USER_SCOPE } from "../apps/api/src/modules/accounts/profile/profile-auth";

interface AccountProfilesProps {
  environment: "dev" | "prod";
  api: HttpApi;
  handler: Function;
  worker: Function;
  issuer: string;
  clientId: string;
}

export class AccountProfiles extends Construct {
  constructor(scope: Construct, id: string, { environment, api, handler, worker, issuer, clientId }: AccountProfilesProps) {
    super(scope, id);

    const table = new Table(this, "Table", {
      tableName: `store-${environment}-accounts-profiles`,
      partitionKey: { name: "sub", type: AttributeType.STRING },
      billingMode: BillingMode.PAY_PER_REQUEST,
      removalPolicy: environment === "prod" ? RemovalPolicy.RETAIN : RemovalPolicy.DESTROY,
      deletionProtection: environment === "prod",
    });

    for (const fn of [worker, handler]) {
      fn.addEnvironment("PROFILE_TABLE_NAME", table.tableName);
      fn.addToRolePolicy(new PolicyStatement({ actions: ["dynamodb:PutItem"], resources: [table.tableArn] }));
    }
    worker.addEnvironment("STORE_ENV", environment);
    handler.addToRolePolicy(new PolicyStatement({ actions: ["dynamodb:GetItem"], resources: [table.tableArn] }));

    api.addRoutes({
      path: "/v1/me",
      methods: [HttpMethod.GET],
      authorizer: new HttpJwtAuthorizer("AccountToken", issuer, {
        jwtAudience: [clientId],
      }),
      authorizationScopes: [COGNITO_USER_SCOPE],
      integration: new HttpLambdaIntegration("ReadOwnProfile", handler),
    });
  }
}
