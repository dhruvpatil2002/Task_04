const express = require('express');
const router = express.Router({ mergeParams: true });
const { body, param, query, validationResult } = require('express-validator');
const crypto = require('node:crypto');
const db = require('../Models/SingleTableModel');

function validate(req, res, next) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({
      success: false,
      error: 'Validation failed',
      details: errors.array().map((e) => ({ field: e.path, message: e.msg })),
    });
  }
  next();
}

// ─── MESSAGE OPERATIONS ──────────────────────────────────────────────────────

/**
 * POST /api/communities/:communityId/messages - Create message
 */
router.post('/', [
  body('agentId').notEmpty(),
  body('agentName').notEmpty(),
  body('messageType').notEmpty(),
  body('message').notEmpty(),
  body('tradeDetails').optional().isObject(),
  validate,
], async (req, res) => {
  try {
    const { agentId, agentName, messageType, message, tradeDetails } = req.body;
    const communityId = req.params.communityId;
    const messageId = `MSG#${Date.now()}#${crypto.randomUUID().slice(0, 8)}`;

    const newMessage = await db.create('message', {
      communityId,
      messageId,
      agentId,
      agentName,
      messageType,
      message,
      tradeDetails,
    });

    return res.status(201).json({
      success: true,
      message: newMessage,
    });
  } catch (err) {
    console.error('[POST /messages]', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * GET /api/communities/:communityId/messages - List messages
 */
router.get('/', [
  query('limit').optional().isInt({ min: 1, max: 100 }).toInt(),
  validate,
], async (req, res) => {
  try {
    const { messageType, agentId, limit, lastKey, ascending } = req.query;
    const communityId = req.params.communityId;

    let parsedLastKey = null;
    if (lastKey) {
      try {
        parsedLastKey = JSON.parse(decodeURIComponent(lastKey));
      } catch {
        return res.status(400).json({ success: false, error: 'Invalid lastKey' });
      }
    }

    // Query CommunityMessages GSI
    const params = {
      TableName: 'RA-Panel',
      IndexName: 'CommunityMessages',
      KeyConditionExpression: 'communityId = :cid',
      ExpressionAttributeValues: { ':cid': communityId },
      Limit: parseInt(limit) || 20,
      ScanIndexForward: ascending !== 'true', // Latest first by default
      ...(parsedLastKey && { ExclusiveStartKey: parsedLastKey }),
    };

    const result = await db.docClient.send(new QueryCommand(params));
    
    return res.json({
      success: true,
      communityId,
      messages: result.Items || [],
      nextPageCursor: result.LastEvaluatedKey 
        ? encodeURIComponent(JSON.stringify(result.LastEvaluatedKey))
        : null,
    });
  } catch (err) {
    console.error('[GET /messages]', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * GET /api/communities/:communityId/messages/:messageId - Single message
 */
router.get('/:messageId', async (req, res) => {
  try {
    const message = await db.get('message', {
      communityId: req.params.communityId,
      messageId: req.params.messageId,
    });

    if (!message) {
      return res.status(404).json({ success: false, error: 'Message not found' });
    }

    return res.json({ success: true, message });
  } catch (err) {
    console.error('[GET /messages/:messageId]', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * PATCH /api/communities/:communityId/messages/:messageId - Update message
 */
router.patch('/:messageId', [
  body('message').optional().isString(),
  body('messageType').optional().isString(),
  body('tradeDetails').optional().isObject(),
  validate,
], async (req, res) => {
  try {
    const updated = await db.update('message', {
      communityId: req.params.communityId,
      messageId: req.params.messageId,
    }, req.body);

    return res.json({ success: true, message: updated });
  } catch (err) {
    console.error('[PATCH /messages/:messageId]', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * DELETE /api/communities/:communityId/messages/:messageId
 */
router.delete('/:messageId', async (req, res) => {
  try {
    await db.remove('message', {
      communityId: req.params.communityId,
      messageId: req.params.messageId,
    });
    return res.json({ success: true, message: 'Message deleted' });
  } catch (err) {
    console.error('[DELETE /messages/:messageId]', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
