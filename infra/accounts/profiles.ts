import { RemovalPolicy } from "aws-cdk-lib";
import { AttributeType, BillingMode, Table } from "aws-cdk-lib/aws-dynamodb";
import { PolicyStatement } from "aws-cdk-lib/aws-iam";
import type { Function } from "aws-cdk-lib/aws-lambda";
import { Construct } from "constructs";

interface AccountProfilesProps {
  environment: "dev" | "prod";
  profileWorker: Function;
}

export class AccountProfiles extends Construct {
  readonly table: Table;

  constructor(scope: Construct, id: string, { environment, profileWorker }: AccountProfilesProps) {
    super(scope, id);
    const production = environment === "prod";
    this.table = new Table(this, "Table", {
      tableName: `store-${environment}-accounts-profiles`,
      partitionKey: { name: "PK", type: AttributeType.STRING },
      sortKey: { name: "SK", type: AttributeType.STRING },
      billingMode: BillingMode.PAY_PER_REQUEST,
      removalPolicy: production ? RemovalPolicy.RETAIN : RemovalPolicy.DESTROY,
      deletionProtection: production,
    });

    profileWorker.addEnvironment("PROFILE_TABLE_NAME", this.table.tableName);
    profileWorker.addToRolePolicy(
      new PolicyStatement({
        actions: ["dynamodb:PutItem"],
        resources: [this.table.tableArn],
      }),
    );
  }

  grantReadAndRepairTo(handler: Function): void {
    handler.addEnvironment("PROFILE_TABLE_NAME", this.table.tableName);
    handler.addToRolePolicy(new PolicyStatement({
      actions: ["dynamodb:GetItem", "dynamodb:PutItem"],
      resources: [this.table.tableArn],
    }));
  }
}
