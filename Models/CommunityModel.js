const {
  PutCommand,
  GetCommand,
  ScanCommand,
  UpdateCommand,
} = require('@aws-sdk/lib-dynamodb');
const { docClient } = require('../Config/dynamodb.js');
const { TABLES, COMMUNITY_LIST } = require('../Config/Constants.js');

/**
 * ra_panel_communities table structure:
 *   PK: communityId  — "nifty" | "equity" | "commodities" | "swing"
 *
 * Attributes:
 *   communityId   - partition key
 *   name          - display name  e.g. "Nifty"
 *   description   - short description
 *   isActive      - whether the community is open/visible
 *   createdAt     - when the record was seeded
 *   updatedAt     - last metadata update
 *   totalMessages - running count (incremented when agent posts)
 *   totalMembers  - count of subscribed users (optional — if you track subscriptions)
 */

// ─── READ ─────────────────────────────────────────────────────────────────────

/**
 * Get a single community by ID
 */
async function getCommunityById(communityId) {
  const result = await docClient.send(
    new GetCommand({
      TableName: TABLES.COMMUNITIES,
      Key: { communityId },
    })
  );
  return result.Item || null;
}

/**
 * Get all communities
 */
async function getAllCommunities() {
  const result = await docClient.send(
    new ScanCommand({
      TableName: TABLES.COMMUNITIES,
    })
  );
  // Always return in a consistent fixed order
  const order = ['nifty', 'equity', 'commodities', 'swing'];
  const items = result.Items || [];
  return items.sort((a, b) => order.indexOf(a.communityId) - order.indexOf(b.communityId));
}

// ─── CREATE / SEED ────────────────────────────────────────────────────────────

/**
 * Seed a single community record.
 * Called by setupTables.js — safe to re-run (will not overwrite existing).
 */
async function seedCommunity({ communityId, name, description }) {
  const now = new Date().toISOString();
  const item = {
    communityId,
    name,
    description,
    isActive:      true,
    createdAt:     now,
    updatedAt:     now,
    totalMessages: 0,
    totalMembers:  0,
  };

  await docClient.send(
    new PutCommand({
      TableName: TABLES.COMMUNITIES,
      Item: item,
      // Don't overwrite if already exists
      ConditionExpression: 'attribute_not_exists(communityId)',
    })
  );

  return item;
}

// ─── UPDATE ───────────────────────────────────────────────────────────────────

/**
 * Update community metadata (name, description, isActive)
 */
async function updateCommunity(communityId, updates) {
  const now = new Date().toISOString();
  const allowed = ['name', 'description', 'isActive'];

  const setExpressions = ['updatedAt = :updatedAt'];
  const expressionValues = { ':updatedAt': now };
  const expressionNames = {};

  allowed.forEach((field) => {
    if (updates[field] !== undefined) {
      setExpressions.push(`#${field} = :${field}`);
      expressionValues[`:${field}`] = updates[field];
      expressionNames[`#${field}`] = field;
    }
  });

  const result = await docClient.send(
    new UpdateCommand({
      TableName: TABLES.COMMUNITIES,
      Key: { communityId },
      UpdateExpression: `SET ${setExpressions.join(', ')}`,
      ExpressionAttributeValues: expressionValues,
      ...(Object.keys(expressionNames).length > 0 && { ExpressionAttributeNames: expressionNames }),
      ConditionExpression: 'attribute_exists(communityId)',
      ReturnValues: 'ALL_NEW',
    })
  );

  return result.Attributes;
}

/**
 * Atomically increment the community's totalMessages counter.
 * Called whenever an agent posts a new message.
 */
async function incrementMessageCount(communityId) {
  await docClient.send(
    new UpdateCommand({
      TableName: TABLES.COMMUNITIES,
      Key: { communityId },
      UpdateExpression: 'ADD totalMessages :inc',
      ExpressionAttributeValues: { ':inc': 1 },
    })
  );
}

module.exports = {
  getCommunityById,
  getAllCommunities,
  seedCommunity,
  updateCommunity,
  incrementMessageCount,
};