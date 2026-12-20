import { createRequire } from 'node:module';
import { setTimeout as delay } from 'node:timers/promises';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';

process.loadEnvFile(resolve(import.meta.dirname,'../.env'));
const { S3Client, HeadBucketCommand, CreateBucketCommand } =
  createRequire(new URL('../apps/api/package.json',import.meta.url))('@aws-sdk/client-s3');
const env = process.env;
assert.ok(['http://127.0.0.1:9000','http://localhost:9000'].includes(env.ORBE_S3_ENDPOINT) && env.NODE_ENV !== 'production');
const client = new S3Client({
  endpoint:env.ORBE_S3_ENDPOINT,region:env.ORBE_S3_REGION,forcePathStyle:true,
  credentials:{accessKeyId:env.ORBE_S3_ACCESS_KEY,secretAccessKey:env.ORBE_S3_SECRET_KEY}
});
const params = {Bucket:env.ORBE_S3_BUCKET};
for(let attempt=0;attempt<30;attempt++){
  try {
    await client.send(new HeadBucketCommand(params));
    console.log('Armazenamento local disponível.');
    break;
  } catch(error) {
    if(attempt===29) throw error;
    if(error.$metadata?.httpStatusCode===404) await client.send(new CreateBucketCommand(params));
    else if(error.$metadata?.httpStatusCode) throw error;
    await delay(1000);
  }
}
client.destroy();
