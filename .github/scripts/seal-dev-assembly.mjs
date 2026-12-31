import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, createReadStream, existsSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import cdk from "aws-cdk-lib";
import infra from "../../dist/infra/main-stack.js";

const account = process.env.STORE_DEV_AWS_ACCOUNT;
const region = process.env.STORE_DEV_AWS_REGION;
if (!/^\d{12}$/.test(account ?? "") || !/^[a-z]{2}-[a-z]+-\d$/.test(region ?? "")) {
  throw new Error("Configure the AWS dev account and region");
}
if (existsSync("cdk.out")) throw new Error("Use a clean cdk.out path before sealing a new assembly");

const app = new cdk.App({ outdir: "cdk.out" });
new infra.MainStack(app, { assetPath: resolve(".release/lambda"), env: { account, region } });
app.synth();

const archive = ".release/cloud-assembly.tgz";
execFileSync("tar", ["-czf", archive, "cdk.out"], { stdio: "inherit" });
const hash = createHash("sha256");
for await (const chunk of createReadStream(archive)) hash.update(chunk);
const digest = hash.digest("hex");
const checksum = digest + "  " + archive + "\n";
writeFileSync(".release/SHA256SUMS", checksum);
process.stdout.write(checksum);

if (process.env.GITHUB_OUTPUT) {
  appendFileSync(process.env.GITHUB_OUTPUT, "digest=" + digest + "\naccount=" + account + "\nregion=" + region + "\n");
}
