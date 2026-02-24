/**
 * Run once to create all DynamoDB tables and seed communities:
 *   node scripts/setupTables.js
 */
require('dotenv').config();
const { CreateTableCommand, DescribeTableCommand } = require('@aws-sdk/client-dynamodb');
const { client } = require('../config/dynamodb');
const { TABLES, GSI, COMMUNITIES } = require('../config/constants');
const { seedCommunity } = require('../models/CommunityModel');

async function tableExists(tableName) {
  try {
    await client.send(new DescribeTableCommand({ TableName: tableName }));
    return true;
  } catch (err) {
    if (err.name === 'ResourceNotFoundException') return false;
    throw err;
  }
}

async function createTable(params) {
  await client.send(new CreateTableCommand(params));
  console.log(`  ✅ Created: ${params.TableName}`);
}

// ─── TABLE DEFINITIONS ────────────────────────────────────────────────────────

const communitiesTable = {
  TableName: TABLES.COMMUNITIES,
  AttributeDefinitions: [
    { AttributeName: 'communityId', AttributeType: 'S' },
  ],
  KeySchema: [
    { AttributeName: 'communityId', KeyType: 'HASH' },
  ],
  ProvisionedThroughput: { ReadCapacityUnits: 5, WriteCapacityUnits: 5 },
};

const agentsTable = {
  TableName: TABLES.AGENTS,
  /**
   * PK: agentId  ("AGT#<uuid>")
   * GSI: agent-email-index → look up by email
   */
  AttributeDefinitions: [
    { AttributeName: 'agentId', AttributeType: 'S' },
    { AttributeName: 'email',   AttributeType: 'S' },
  ],
  KeySchema: [
    { AttributeName: 'agentId', KeyType: 'HASH' },
  ],
  GlobalSecondaryIndexes: [
    {
      IndexName: GSI.AGENT_EMAIL,
      KeySchema: [
        { AttributeName: 'email', KeyType: 'HASH' },
      ],
      Projection: { ProjectionType: 'ALL' },
      ProvisionedThroughput: { ReadCapacityUnits: 5, WriteCapacityUnits: 5 },
    },
  ],
  ProvisionedThroughput: { ReadCapacityUnits: 5, WriteCapacityUnits: 5 },
};

const usersTable = {
  TableName: TABLES.USERS,
  /**
   * PK: userId  ("USR#<uuid>")
   * GSI: user-email-index → look up by email
   */
  AttributeDefinitions: [
    { AttributeName: 'userId', AttributeType: 'S' },
    { AttributeName: 'email',  AttributeType: 'S' },
  ],
  KeySchema: [
    { AttributeName: 'userId', KeyType: 'HASH' },
  ],
  GlobalSecondaryIndexes: [
    {
      IndexName: GSI.USER_EMAIL,
      KeySchema: [
        { AttributeName: 'email', KeyType: 'HASH' },
      ],
      Projection: { ProjectionType: 'ALL' },
      ProvisionedThroughput: { ReadCapacityUnits: 5, WriteCapacityUnits: 5 },
    },
  ],
  ProvisionedThroughput: { ReadCapacityUnits: 5, WriteCapacityUnits: 5 },
};

const messagesTable = {
  TableName: TABLES.MESSAGES,
  /**
   * PK: communityId  SK: messageId
   * GSI1: community-timestamp-index → messages in community sorted by sentAt
   * GSI2: agent-community-index     → messages by agent sorted by sentAt
   */
  AttributeDefinitions: [
    { AttributeName: 'communityId', AttributeType: 'S' },
    { AttributeName: 'messageId',   AttributeType: 'S' },
    { AttributeName: 'agentId',     AttributeType: 'S' },
    { AttributeName: 'sentAt',      AttributeType: 'S' },
  ],
  KeySchema: [
    { AttributeName: 'communityId', KeyType: 'HASH' },
    { AttributeName: 'messageId',   KeyType: 'RANGE' },
  ],
  GlobalSecondaryIndexes: [
    {
      IndexName: GSI.COMMUNITY_TIMESTAMP,
      KeySchema: [
        { AttributeName: 'communityId', KeyType: 'HASH' },
        { AttributeName: 'sentAt',      KeyType: 'RANGE' },
      ],
      Projection: { ProjectionType: 'ALL' },
      ProvisionedThroughput: { ReadCapacityUnits: 5, WriteCapacityUnits: 5 },
    },
    {
      IndexName: GSI.AGENT_COMMUNITY,
      KeySchema: [
        { AttributeName: 'agentId', KeyType: 'HASH' },
        { AttributeName: 'sentAt',  KeyType: 'RANGE' },
      ],
      Projection: { ProjectionType: 'ALL' },
      ProvisionedThroughput: { ReadCapacityUnits: 5, WriteCapacityUnits: 5 },
    },
  ],
  ProvisionedThroughput: { ReadCapacityUnits: 5, WriteCapacityUnits: 5 },
};

const messageSeenTable = {
  TableName: TABLES.MESSAGE_SEEN,
  /**
   * PK: userCommunityKey ("userId#communityId")  SK: messageId
   * GSI1: message-seen-count-index → count unique viewers per message
   * GSI2: user-community-index     → all seen records for a user
   */
  AttributeDefinitions: [
    { AttributeName: 'userCommunityKey', AttributeType: 'S' },
    { AttributeName: 'messageId',        AttributeType: 'S' },
    { AttributeName: 'userId',           AttributeType: 'S' },
    { AttributeName: 'seenAt',           AttributeType: 'S' },
  ],
  KeySchema: [
    { AttributeName: 'userCommunityKey', KeyType: 'HASH' },
    { AttributeName: 'messageId',        KeyType: 'RANGE' },
  ],
  GlobalSecondaryIndexes: [
    {
      IndexName: 'message-seen-count-index',
      KeySchema: [
        { AttributeName: 'messageId', KeyType: 'HASH' },
        { AttributeName: 'seenAt',    KeyType: 'RANGE' },
      ],
      Projection: { ProjectionType: 'ALL' },
      ProvisionedThroughput: { ReadCapacityUnits: 5, WriteCapacityUnits: 5 },
    },
    {
      IndexName: GSI.USER_COMMUNITY,
      KeySchema: [
        { AttributeName: 'userId', KeyType: 'HASH' },
        { AttributeName: 'seenAt', KeyType: 'RANGE' },
      ],
      Projection: { ProjectionType: 'ALL' },
      ProvisionedThroughput: { ReadCapacityUnits: 5, WriteCapacityUnits: 5 },
    },
  ],
  ProvisionedThroughput: { ReadCapacityUnits: 5, WriteCapacityUnits: 5 },
};

// ─── SETUP ────────────────────────────────────────────────────────────────────

async function setup() {
  console.log('🚀 RA Panel — DynamoDB Setup\n');

  const tables = [
    communitiesTable,
    agentsTable,
    usersTable,
    messagesTable,
    messageSeenTable,
  ];

  console.log('📦 Creating tables...');
  for (const table of tables) {
    if (await tableExists(table.TableName)) {
      console.log(`  ⏭️  Already exists: ${table.TableName}`);
    } else {
      await createTable(table);
    }
  }

  console.log('\n🌱 Seeding communities...');
  const seeds = [
    { communityId: COMMUNITIES.NIFTY,       name: 'Nifty',       description: 'Nifty 50 index trade signals and analysis' },
    { communityId: COMMUNITIES.EQUITY,      name: 'Equity',      description: 'Equity and stock-specific trade recommendations' },
    { communityId: COMMUNITIES.COMMODITIES, name: 'Commodities', description: 'Commodities trading signals — gold, silver, crude oil' },
    { communityId: COMMUNITIES.SWING,       name: 'Swing',       description: 'Swing trade setups with multi-day holding horizon' },
  ];

  for (const seed of seeds) {
    try {
      await seedCommunity(seed);
      console.log(`  ✅ Seeded: ${seed.communityId}`);
    } catch (err) {
      if (err.name === 'ConditionalCheckFailedException') {
        console.log(`  ⏭️  Already seeded: ${seed.communityId}`);
      } else {
        throw err;
      }
    }
  }

  console.log('\n✅ Setup complete!\n');
  console.log('Tables created:');
  tables.forEach((t) => console.log(`  • ${t.TableName}`));
}

setup().catch((err) => {
  console.error('\n❌ Setup failed:', err.message);
  process.exit(1);
});
