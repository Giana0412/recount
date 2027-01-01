import { defineBackend } from '@aws-amplify/backend';
import { Duration, RemovalPolicy, Stack } from 'aws-cdk-lib';
import { AttributeType, BillingMode, Table } from 'aws-cdk-lib/aws-dynamodb';
import { PolicyStatement } from 'aws-cdk-lib/aws-iam';
import { FunctionUrlAuthType, HttpMethod } from 'aws-cdk-lib/aws-lambda';
import { linkClaims } from './functions/link-claims/resource';

const backend = defineBackend({ linkClaims });
const fn = backend.linkClaims.resources.lambda;
const stack = Stack.of(fn); // same stack as the function: no cross-stack cycles

// Claude on Bedrock: only Opus 5.6, through the global inference profile.
fn.addToRolePolicy(new PolicyStatement({
  actions: ['bedrock:InvokeModel', 'bedrock:InvokeModelWithResponseStream'],
  resources: [
    'arn:aws:bedrock:*::foundation-model/anthropic.claude-opus-5-6*',
    `arn:aws:bedrock:*:${stack.account}:inference-profile/global.anthropic.claude-opus-5-6*`,
  ],
}));

// Daily request counters (total and per IP), expiring after two days.
const quota = new Table(stack, 'RecountQuota', {
  partitionKey: { name: 'k', type: AttributeType.STRING },
  billingMode: BillingMode.PAY_PER_REQUEST,
  timeToLiveAttribute: 'ttl',
  removalPolicy: RemovalPolicy.DESTROY,
});
quota.grantReadWriteData(fn);
backend.linkClaims.addEnvironment('QUOTA_TABLE', quota.tableName);

// Public HTTPS endpoint with a 120 s budget (AppSync would stop at 30 s).
const url = fn.addFunctionUrl({
  authType: FunctionUrlAuthType.NONE,
  cors: {
    allowedOrigins: (process.env.RECOUNT_ORIGINS ?? '*').split(','),
    allowedMethods: [HttpMethod.POST],
    allowedHeaders: ['content-type'],
    maxAge: Duration.hours(1),
  },
});

backend.addOutput({ custom: { linkClaimsUrl: url.url } });
