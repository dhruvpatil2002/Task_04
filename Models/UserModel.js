const {
  PutCommand,
  GetCommand,
  QueryCommand,
  UpdateCommand,
  DeleteCommand,
} = require('@aws-sdk/lib-dynamodb');
const { v4: uuidv4 } = require('uuid');
const { docClient } = require('../config/dynamodb');
const { TABLES, GSI } = require('../config/constants');

/**
 * ra_panel_users table structure:
 *   PK: userId   — "USR#<uuid>"
 *
 * Attributes:
 *   userId            - partition key
 *   name              - display name
 *   email             - unique (GSI lookup)
 *   phone             - contact number
 *   isActive          - account status
 *   subscribedCommunities - list of community IDs user has joined
 *   createdAt         - registration timestamp
 *   updatedAt         - last profile update
 *   lastLoginAt       - last time user logged in
 *   loginCount        - total number of logins
 *   lastSeenCommunity - which community they were in last
 *
 * GSI:
 *   user-email-index  → look up user by email (for login/auth flows)
 */

// ─── CREATE ───────────────────────────────────────────────────────────────────

/**
 * Register a new user
 * @param {Object} params
 * @param {string} params.name
 * @param {string} params.email
 * @param {string} [params.phone]
 * @param {string[]} [params.subscribedCommunities]
 */
async function createUser({ name, email, phone, subscribedCommunities = [] }) {
  const existing = await getUserByEmail(email);
  if (existing) {
    throw new Error(`User with email "${email}" already exists`);
  }

  const userId = `USR#${uuidv4()}`;
  const now    = new Date().toISOString();

  const item = {
    userId,
    name,
    email:                 email.toLowerCase().trim(),
    ...(phone           && { phone }),
    subscribedCommunities,
    isActive:              true,
    loginCount:            0,
    createdAt:             now,
    updatedAt:             now,
    lastLoginAt:           null,
    lastSeenCommunity:     null,
  };

  await docClient.send(
    new PutCommand({
      TableName:           TABLES.USERS,
      Item:                item,
      ConditionExpression: 'attribute_not_exists(userId)',
    })
  );

  return item;
}

// ─── READ ─────────────────────────────────────────────────────────────────────

/**
 * Get user by userId
 */
async function getUserById(userId) {
  const result = await docClient.send(
    new GetCommand({
      TableName: TABLES.USERS,
      Key:       { userId },
    })
  );
  return result.Item || null;
}

/**
 * Get user by email — uses user-email-index GSI
 */
async function getUserByEmail(email) {
  const result = await docClient.send(
    new QueryCommand({
      TableName:                 TABLES.USERS,
      IndexName:                 GSI.USER_EMAIL,
      KeyConditionExpression:    'email = :email',
      ExpressionAttributeValues: { ':email': email.toLowerCase().trim() },
      Limit: 1,
    })
  );
  return result.Items?.[0] || null;
}

// ─── UPDATE ───────────────────────────────────────────────────────────────────

/**
 * Update user profile — name, phone, isActive, subscribedCommunities
 */
async function updateUser(userId, updates) {
  const now     = new Date().toISOString();
  const allowed = ['name', 'phone', 'isActive', 'subscribedCommunities'];

  const setExpressions   = ['updatedAt = :updatedAt'];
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
      TableName:                 TABLES.USERS,
      Key:                       { userId },
      UpdateExpression:          `SET ${setExpressions.join(', ')}`,
      ExpressionAttributeValues: expressionValues,
      ...(Object.keys(expressionNames).length > 0 && { ExpressionAttributeNames: expressionNames }),
      ConditionExpression:       'attribute_exists(userId)',
      ReturnValues:              'ALL_NEW',
    })
  );

  return result.Attributes;
}

/**
 * Record a user login event.
 * Updates lastLoginAt, increments loginCount, and records which community
 * they are entering (if provided).
 *
 * @param {string} userId
 * @param {string} [communityId]  - community the user is opening after login
 */
async function recordUserLogin(userId, communityId = null) {
  const now = new Date().toISOString();

  const setExpressions   = ['lastLoginAt = :now', 'updatedAt = :now'];
  const expressionValues = { ':now': now, ':inc': 1 };

  if (communityId) {
    setExpressions.push('lastSeenCommunity = :community');
    expressionValues[':community'] = communityId;
  }

  await docClient.send(
    new UpdateCommand({
      TableName:                 TABLES.USERS,
      Key:                       { userId },
      UpdateExpression:          `SET ${setExpressions.join(', ')} ADD loginCount :inc`,
      ExpressionAttributeValues: expressionValues,
    })
  );

  return { userId, lastLoginAt: now, communityId };
}

/**
 * Record which community the user is currently viewing.
 * Called whenever user navigates into a community (not just on login).
 */
async function recordCommunityVisit(userId, communityId) {
  const now = new Date().toISOString();
  await docClient.send(
    new UpdateCommand({
      TableName:                 TABLES.USERS,
      Key:                       { userId },
      UpdateExpression:          'SET lastSeenCommunity = :community, updatedAt = :now',
      ExpressionAttributeValues: { ':community': communityId, ':now': now },
    })
  );
  return { userId, communityId, visitedAt: now };
}

/**
 * Subscribe user to a community (add to subscribedCommunities list)
 */
async function subscribeToCommunity(userId, communityId) {
  const now = new Date().toISOString();
  const result = await docClient.send(
    new UpdateCommand({
      TableName:                 TABLES.USERS,
      Key:                       { userId },
      // ADD on a List attribute appends if not already present
      UpdateExpression:          'SET updatedAt = :now ADD subscribedCommunities :comm',
      ExpressionAttributeValues: {
        ':now':  now,
        ':comm': new Set([communityId]),
      },
      ConditionExpression:       'attribute_exists(userId)',
      ReturnValues:              'ALL_NEW',
    })
  );
  return result.Attributes;
}

/**
 * Unsubscribe user from a community
 */
async function unsubscribeFromCommunity(userId, communityId) {
  const now = new Date().toISOString();
  const result = await docClient.send(
    new UpdateCommand({
      TableName:                 TABLES.USERS,
      Key:                       { userId },
      UpdateExpression:          'SET updatedAt = :now DELETE subscribedCommunities :comm',
      ExpressionAttributeValues: {
        ':now':  now,
        ':comm': new Set([communityId]),
      },
      ConditionExpression:       'attribute_exists(userId)',
      ReturnValues:              'ALL_NEW',
    })
  );
  return result.Attributes;
}

/**
 * Delete a user account
 */
async function deleteUser(userId) {
  await docClient.send(
    new DeleteCommand({
      TableName:           TABLES.USERS,
      Key:                 { userId },
      ConditionExpression: 'attribute_exists(userId)',
    })
  );
}

module.exports = {
  createUser,
  getUserById,
  getUserByEmail,
  updateUser,
  recordUserLogin,
  recordCommunityVisit,
  subscribeToCommunity,
  unsubscribeFromCommunity,
  deleteUser,
};
