// scripts/setupSingleTable.js - FIXED IMPORTS
const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { CreateTableCommand } = require('@aws-sdk/client-dynamodb');  // ← FIXED!
require('dotenv').config();

const client = new DynamoDBClient({
  region: process.env.AWS_REGION || 'ap-south-1',
  credentials: {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
  },
});

async function createTable() {
  try {
    await client.send(new CreateTableCommand({
      TableName: 'RA-Panel',
      KeySchema: [
        { AttributeName: 'pk', KeyType: 'HASH' },
        { AttributeName: 'sk', KeyType: 'RANGE' }
      ],
      AttributeDefinitions: [
        { AttributeName: 'pk', AttributeType: 'S' },
        { AttributeName: 'sk', AttributeType: 'S' },
        { AttributeName: 'communityId', AttributeType: 'S' },
        { AttributeName: 'agentId', AttributeType: 'S' },
        { AttributeName: 'timestamp', AttributeType: 'N' }  // ← REQUIRED!
      ],
      GlobalSecondaryIndexes: [
        {
          IndexName: 'CommunityMessages',
          KeySchema: [
            { AttributeName: 'communityId', KeyType: 'HASH' },
            { AttributeName: 'timestamp', KeyType: 'RANGE' }
          ],
          Projection: { ProjectionType: 'ALL' },
          BillingMode: 'PAY_PER_REQUEST'
        }
      ],
      BillingMode: 'PAY_PER_REQUEST',
    }));
    
    console.log('✅ RA-Panel table CREATED with CommunityMessages GSI!');
    console.log('⏳ Wait 60 seconds for ACTIVE status');
    console.log('💡 Then: npm start + POST http://localhost:7000/api/users');
  } catch (err) {
    console.log('Error details:', err.name, err.message);
    if (err.name === 'ResourceInUseException') {
      console.log('✅ Table exists - check AWS Console (DynamoDB → RA-Panel)');
    } else if (err.name === 'LimitExceededException') {
      console.log('⏳ AWS limit - wait 5 minutes and retry');
    }
  }
}

createTable();
