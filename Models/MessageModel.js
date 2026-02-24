const {
  PutCommand,
  GetCommand,
  QueryCommand,
  UpdateCommand,
} = require('@aws-sdk/lib-dynamodb');
const { docClient } = require('../Config/dynamodb.js');
const { TABLES, GSI } = require('../Config/constants.js');

/**
 * ra_panel_message_seen table structure:
 *   PK: userCommunityKey  = "userId#communityId"  (e.g. "user42#nifty")
 *   SK: messageId          (e.g. "MSG#<uuid>")
 *
 * This design allows:
 *   1. Query all messages seen by a user in a community  → Query on PK
 *   2. Check if a user has seen a specific message       → GetItem
 *   3. Count how many users saw a specific message       → Query on GSI message-seen-count-index
 *   4. Get all seen records for a user (all communities) → Query on GSI user-community-index
 */

// ─── MARK AS SEEN ─────────────────────────────────────────────────────────────

/**
 * Record that a user has seen a message.
 * Idempotent — if already seen, updates the seenAt timestamp.
 *
 * @param {Object} params
 * @param {string} params.userId
 * @param {string} params.communityId
 * @param {string} params.messageId
 * @param {string} [params.messageType]  - stored for easy filtering
 * @param {string} [params.agentId]      - stored for context
 */
async function markMessageSeen({ userId, communityId, messageId, messageType, agentId, sentAt }) {
  const now = new Date().toISOString();
  const userCommunityKey = `${userId}#${communityId}`;

  const item = {
    // Keys
    userCommunityKey,
    messageId,
    // Denormalized for GSI queries
    userId,
    communityId,
    // Context — all denormalized so seen records are self-contained
    ...(agentId     && { agentId }),
    ...(messageType && { messageType }),
    ...(sentAt      && { sentAt }),   // agent's original send timestamp — immutable reference
    // Timestamps
    seenAt:      now,
    firstSeenAt: now,   // will not be overwritten on subsequent updates — see conditional below
    viewCount:   1,
  };

  // Use PutItem with a condition: only set firstSeenAt if new record
  // If record exists, only update seenAt (last seen time) and increment viewCount
  try {
    await docClient.send(
      new PutCommand({
        TableName: TABLES.MESSAGE_SEEN,
        Item: item,
        ConditionExpression: 'attribute_not_exists(messageId)', // new record
      })
    );
    return { ...item, isFirstView: true };
  } catch (err) {
    if (err.name === 'ConditionalCheckFailedException') {
      // Already seen before — update seenAt and increment personal viewCount
      const result = await docClient.send(
        new UpdateCommand({
          TableName: TABLES.MESSAGE_SEEN,
          Key: { userCommunityKey, messageId },
          UpdateExpression: 'SET seenAt = :seenAt ADD viewCount :inc',
          ExpressionAttributeValues: {
            ':seenAt': now,
            ':inc':    1,
          },
          ReturnValues: 'ALL_NEW',
        })
      );
      return { ...result.Attributes, isFirstView: false };
    }
    throw err;
  }
}

// ─── READ ─────────────────────────────────────────────────────────────────────

/**
 * Check if a specific user has seen a specific message
 */
async function hasUserSeenMessage(userId, communityId, messageId) {
  const result = await docClient.send(
    new GetCommand({
      TableName: TABLES.MESSAGE_SEEN,
      Key: {
        userCommunityKey: `${userId}#${communityId}`,
        messageId,
      },
    })
  );
  return result.Item || null;
}

/**
 * Get all messages a user has seen in a specific community
 * @param {Object} params
 * @param {string} params.userId
 * @param {string} params.communityId
 * @param {number} [params.limit]
 * @param {Object} [params.lastKey]
 */
async function getUserSeenMessagesInCommunity({ userId, communityId, limit = 50, lastKey = null }) {
  const result = await docClient.send(
    new QueryCommand({
      TableName: TABLES.MESSAGE_SEEN,
      KeyConditionExpression: 'userCommunityKey = :key',
      ExpressionAttributeValues: { ':key': `${userId}#${communityId}` },
      Limit: limit,
      ScanIndexForward: false, // newest first
      ...(lastKey && { ExclusiveStartKey: lastKey }),
    })
  );

  return {
    seenMessages: result.Items || [],
    count: result.Count,
    lastKey: result.LastEvaluatedKey || null,
  };
}

/**
 * Get seen count and list of who saw a specific message
 * Uses the message-seen-count-index GSI
 * @param {string} messageId
 * @param {number} [limit]
 */
async function getMessageSeenStats(messageId, limit = 100) {
  const result = await docClient.send(
    new QueryCommand({
      TableName: TABLES.MESSAGE_SEEN,
      IndexName: 'message-seen-count-index',
      KeyConditionExpression: 'messageId = :messageId',
      ExpressionAttributeValues: { ':messageId': messageId },
      Limit: limit,
      ScanIndexForward: false,
    })
  );

  return {
    messageId,
    totalSeenCount: result.Count,
    viewers: result.Items || [],
  };
}

/**
 * Get all seen records for a user across all communities
 * Uses user-community-index GSI
 * @param {Object} params
 * @param {string} params.userId
 * @param {string} [params.communityId]  - Optional filter by community
 * @param {number} [params.limit]
 * @param {Object} [params.lastKey]
 */
async function getAllSeenByUser({ userId, communityId, limit = 50, lastKey = null }) {
  const queryParams = {
    TableName: TABLES.MESSAGE_SEEN,
    IndexName: GSI.USER_COMMUNITY,
    KeyConditionExpression: 'userId = :userId',
    ExpressionAttributeValues: { ':userId': userId },
    Limit: limit,
    ScanIndexForward: false,
    ...(lastKey && { ExclusiveStartKey: lastKey }),
  };

  if (communityId) {
    queryParams.FilterExpression = 'communityId = :communityId';
    queryParams.ExpressionAttributeValues[':communityId'] = communityId;
  }

  const result = await docClient.send(new QueryCommand(queryParams));

  return {
    userId,
    seenMessages: result.Items || [],
    count: result.Count,
    lastKey: result.LastEvaluatedKey || null,
  };
}

/**
 * Get seen counts for multiple messages at once (batch summary)
 * Returns a map of messageId → seenCount
 * @param {string[]} messageIds
 */
async function getBatchSeenCounts(messageIds) {
  const counts = {};

  await Promise.all(
    messageIds.map(async (messageId) => {
      const result = await docClient.send(
        new QueryCommand({
          TableName: TABLES.MESSAGE_SEEN,
          IndexName: 'message-seen-count-index',
          KeyConditionExpression: 'messageId = :messageId',
          ExpressionAttributeValues: { ':messageId': messageId },
          Select: 'COUNT',
        })
      );
      counts[messageId] = result.Count;
    })
  );

  return counts;
}

module.exports = {
  markMessageSeen,
  hasUserSeenMessage,
  getUserSeenMessagesInCommunity,
  getMessageSeenStats,
  getAllSeenByUser,
  getBatchSeenCounts,
};
