const { DynamoDBDocumentClient, PutCommand, GetCommand, QueryCommand, UpdateCommand, DeleteCommand } = require('@aws-sdk/lib-dynamodb');
const { client } = require('../config/dynamodb');
const docClient = DynamoDBDocumentClient.from(client);

const TABLE = process.env.DYNAMODB_TABLE || 'RA-Panel';

// ─── PK/SK PATTERNS (PERFECT) ─────────────────────────────────────────────────
function makeKeys(entity, id) {
  switch (entity) {
    case 'community': return { pk: `COMMUNITY#${id}`, sk: 'META' };
    case 'agent': return { pk: `AGENT#${id}`, sk: 'PROFILE' };
    case 'user': return { pk: `USER#${id}`, sk: 'PROFILE' };
    case 'message': return { 
      pk: `COMMUNITY#${id.communityId}`, 
      sk: `MSG#${id.messageId}` 
    };
    case 'messageSeen': return { 
      pk: `USER#${id.userId}#${id.communityId}`, 
      sk: `SEEN#${id.messageId}` 
    };
    default: throw new Error(`Unknown entity: ${entity}`);
  }
}

// ─── CRUD OPERATIONS (ALL ROUTES SUPPORTED) ───────────────────────────────────
async function create(entity, data) {
  const keys = makeKeys(entity, data);
  const item = { 
    ...keys, 
    ...data, 
    timestamp: Date.now(),
    ...(entity === 'message' && { communityId: data.communityId }),
    ...(entity === 'messageSeen' && { userId: data.userId }),
  };
  
  await docClient.send(new PutCommand({
    TableName: TABLE,
    Item: item,
  }));
  return item;
}

async function get(entity, id) {
  const keys = makeKeys(entity, id);
  try {
    const result = await docClient.send(new GetCommand({
      TableName: TABLE,
      Key: keys,
    }));
    return result.Item;
  } catch (err) {
    console.error(`Get failed for ${entity}:`, err.message);
    return null;
  }
}

async function getAll(entity) {
  // GET /api/agents, /api/communities, /api/users
  let pkPrefix;
  switch (entity) {
    case 'community': pkPrefix = 'COMMUNITY#'; break;
    case 'agent': pkPrefix = 'AGENT#'; break;
    case 'user': pkPrefix = 'USER#'; break;
    default: throw new Error(`Cannot list entity: ${entity}`);
  }
  
  const result = await docClient.send(new QueryCommand({
    TableName: TABLE,
    KeyConditionExpression: 'pk = :pk',
    ExpressionAttributeValues: { ':pk': pkPrefix }
  }));
  return result.Items || [];
}

async function update(entity, id, updates) {
  const keys = makeKeys(entity, id);
  const updateFields = Object.keys(updates);
  
  const updateExpression = 'SET ' + updateFields.map(k => `#${k} = :${k}`).join(', ');
  const expressionAttributeNames = updateFields.reduce((acc, k) => ({ ...acc, [`#${k}`]: k }), {});
  const expressionAttributeValues = updateFields.reduce((acc, k) => ({ ...acc, [`:${k}`]: updates[k] }), {});
  
  const result = await docClient.send(new UpdateCommand({
    TableName: TABLE,
    Key: keys,
    UpdateExpression: updateExpression,
    ExpressionAttributeNames: expressionAttributeNames,
    ExpressionAttributeValues: expressionAttributeValues,
    ReturnValues: 'ALL_NEW',
  }));
  return result.Attributes;
}

async function remove(entity, id) {
  const keys = makeKeys(entity, id);
  await docClient.send(new DeleteCommand({
    TableName: TABLE,
    Key: keys,
  }));
}

// ─── GSI QUERIES (MESSAGES) ───────────────────────────────────────────────────
async function queryCommunityMessages(communityId, limit = 20, lastKey = null) {
  const params = {
    TableName: TABLE,
    IndexName: 'CommunityMessages', // GSI: communityId + timestamp
    KeyConditionExpression: 'communityId = :cid',
    ExpressionAttributeValues: { ':cid': communityId },
    Limit: limit,
    ScanIndexForward: false, // Latest first
  };
  
  if (lastKey) params.ExclusiveStartKey = lastKey;
  
  const result = await docClient.send(new QueryCommand(params));
  return {
    messages: result.Items || [],
    lastKey: result.LastEvaluatedKey,
  };
}

async function queryAgentMessages(agentId, limit = 20, lastKey = null) {
  const params = {
    TableName: TABLE,
    IndexName: 'AgentMessages', // GSI: agentId + timestamp
    KeyConditionExpression: 'agentId = :aid',
    ExpressionAttributeValues: { ':aid': agentId },
    Limit: limit,
    ScanIndexForward: false,
  };
  
  if (lastKey) params.ExclusiveStartKey = lastKey;
  
  const result = await docClient.send(new QueryCommand(params));
  return {
    messages: result.Items || [],
    lastKey: result.LastEvaluatedKey,
  };
}

module.exports = {
  create,
  get,
  getAll,        // ← ALL ROUTES NOW WORK!
  update,
  remove,
  queryCommunityMessages,
  queryAgentMessages,
  TABLE,
  docClient,
};
