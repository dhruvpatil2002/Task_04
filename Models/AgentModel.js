const {
  PutCommand,
  GetCommand,
  QueryCommand,
  UpdateCommand,
  DeleteCommand,
  ScanCommand,
} = require('@aws-sdk/lib-dynamodb');
const { v4: uuidv4 } = require('uuid');
const { docClient } = require('../config/dynamodb');
const { TABLES, GSI } = require('../config/constants');

/**
 * ra_panel_agents table structure:
 *   PK: agentId   — "AGT#<uuid>"
 *
 * Attributes:
 *   agentId       - partition key
 *   name          - display name
 *   email         - unique email (used for login lookup via GSI)
 *   phone         - contact number
 *   isActive      - whether agent can post messages
 *   communities   - string set of communities this agent is assigned to
 *   totalMessages - running count of messages posted
 *   createdAt     - registration timestamp
 *   updatedAt     - last profile update
 *   lastActiveAt  - last time agent posted a message
 *
 * GSI:
 *   agent-email-index  → look up agent by email (for login/auth flows)
 */

// ─── CREATE ───────────────────────────────────────────────────────────────────

/**
 * Register a new agent
 * @param {Object} params
 * @param {string} params.name
 * @param {string} params.email
 * @param {string} [params.phone]
 * @param {string[]} [params.communities]  - communities they are assigned to
 */
async function createAgent({ name, email, phone, communities = [] }) {
  // Check email uniqueness first
  const existing = await getAgentByEmail(email);
  if (existing) {
    throw new Error(`Agent with email "${email}" already exists`);
  }

  const agentId  = `AGT#${uuidv4()}`;
  const now      = new Date().toISOString();

  const item = {
    agentId,
    name,
    email:         email.toLowerCase().trim(),
    ...(phone   && { phone }),
    communities,
    isActive:      true,
    totalMessages: 0,
    createdAt:     now,
    updatedAt:     now,
    lastActiveAt:  null,
  };

  await docClient.send(
    new PutCommand({
      TableName: TABLES.AGENTS,
      Item: item,
      ConditionExpression: 'attribute_not_exists(agentId)',
    })
  );

  return item;
}

// ─── READ ─────────────────────────────────────────────────────────────────────

/**
 * Get agent by their agentId
 */
async function getAgentById(agentId) {
  const result = await docClient.send(
    new GetCommand({
      TableName: TABLES.AGENTS,
      Key: { agentId },
    })
  );
  return result.Item || null;
}

/**
 * Get agent by email — uses agent-email-index GSI
 */
async function getAgentByEmail(email) {
  const result = await docClient.send(
    new QueryCommand({
      TableName:                 TABLES.AGENTS,
      IndexName:                 GSI.AGENT_EMAIL,
      KeyConditionExpression:    'email = :email',
      ExpressionAttributeValues: { ':email': email.toLowerCase().trim() },
      Limit: 1,
    })
  );
  return result.Items?.[0] || null;
}

/**
 * Get all agents (small table — scan is fine)
 */
async function getAllAgents() {
  const result = await docClient.send(
    new ScanCommand({ TableName: TABLES.AGENTS })
  );
  return (result.Items || []).sort((a, b) => a.name.localeCompare(b.name));
}

// ─── UPDATE ───────────────────────────────────────────────────────────────────

/**
 * Update agent profile — name, phone, isActive, communities
 */
async function updateAgent(agentId, updates) {
  const now     = new Date().toISOString();
  const allowed = ['name', 'phone', 'isActive', 'communities'];

  const setExpressions  = ['updatedAt = :updatedAt'];
  const expressionValues = { ':updatedAt': now };
  const expressionNames  = {};

  allowed.forEach((field) => {
    if (updates[field] !== undefined) {
      setExpressions.push(`#${field} = :${field}`);
      expressionValues[`:${field}`] = updates[field];
      expressionNames[`#${field}`]  = field;
    }
  });

  const result = await docClient.send(
    new UpdateCommand({
      TableName:                 TABLES.AGENTS,
      Key:                       { agentId },
      UpdateExpression:          `SET ${setExpressions.join(', ')}`,
      ExpressionAttributeValues: expressionValues,
      ...(Object.keys(expressionNames).length > 0 && { ExpressionAttributeNames: expressionNames }),
      ConditionExpression:       'attribute_exists(agentId)',
      ReturnValues:              'ALL_NEW',
    })
  );

  return result.Attributes;
}

/**
 * Atomically increment totalMessages and update lastActiveAt.
 * Called every time an agent posts a message.
 */
async function recordAgentActivity(agentId) {
  const now = new Date().toISOString();
  await docClient.send(
    new UpdateCommand({
      TableName:                 TABLES.AGENTS,
      Key:                       { agentId },
      UpdateExpression:          'ADD totalMessages :inc SET lastActiveAt = :now',
      ExpressionAttributeValues: { ':inc': 1, ':now': now },
    })
  );
}

// ─── DELETE ───────────────────────────────────────────────────────────────────

async function deleteAgent(agentId) {
  await docClient.send(
    new DeleteCommand({
      TableName:           TABLES.AGENTS,
      Key:                 { agentId },
      ConditionExpression: 'attribute_exists(agentId)',
    })
  );
}

module.exports = {
  createAgent,
  getAgentById,
  getAgentByEmail,
  getAllAgents,
  updateAgent,
  recordAgentActivity,
  deleteAgent,
};