const express = require('express');
const router = express.Router({ mergeParams: true });
const {
  createMessage,
  getMessageById,
  getMessagesByCommunity,
  updateMessage,
  deleteMessage,
} = require('../models/MessageModel');
const { incrementMessageCount } = require('../models/CommunityModel');
const { messageRules } = require('../Config/Validators');

// ─────────────────────────────────────────────────────────────────────────────
// AGENT ROUTES — posting & managing messages
// ─────────────────────────────────────────────────────────────────────────────

/**
 * POST /api/communities/:communityId/messages
 * Agent posts a new trade message to a community
 *
 * Body: { agentId, agentName, messageType, message, tradeDetails? }
 * tradeDetails: { stock, entryPrice, targetPrice, stopLoss, quantity, action }
 */
router.post('/', messageRules.create, async (req, res) => {
  try {
    const { agentId, agentName, messageType, message, tradeDetails } = req.body;

    const newMessage = await createMessage({
      communityId: req.params.communityId,
      agentId,
      agentName,
      messageType,
      message,
      tradeDetails,
    });

    // Keep community totalMessages counter in sync
    await incrementMessageCount(req.params.communityId);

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
 * GET /api/communities/:communityId/messages
 * Get all messages for a community (with optional filters and pagination)
 *
 * Query: ?messageType=trade&agentId=xxx&limit=20&lastKey=...&ascending=false
 */
router.get('/', messageRules.listByCommunity, async (req, res) => {
  try {
    const { messageType, agentId, limit, lastKey, ascending } = req.query;

    let parsedLastKey = null;
    if (lastKey) {
      try {
        parsedLastKey = JSON.parse(decodeURIComponent(lastKey));
      } catch {
        return res.status(400).json({ success: false, error: 'Invalid lastKey parameter' });
      }
    }

    const result = await getMessagesByCommunity({
      communityId: req.params.communityId,
      messageType,
      agentId,
      limit: limit || 20,
      lastKey: parsedLastKey,
      ascending: ascending === 'true',
    });

    return res.json({
      success: true,
      communityId: req.params.communityId,
      ...result,
      // Encode lastKey for safe URL transmission
      nextPageCursor: result.lastKey
        ? encodeURIComponent(JSON.stringify(result.lastKey))
        : null,
    });
  } catch (err) {
    console.error('[GET /messages]', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * GET /api/communities/:communityId/messages/:messageId
 * Get a single message by ID
 */
router.get('/:messageId', async (req, res) => {
  try {
    const message = await getMessageById(
      req.params.communityId,
      req.params.messageId
    );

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
 * PATCH /api/communities/:communityId/messages/:messageId
 * Agent updates their message
 *
 * Body: { message?, messageType?, tradeDetails? }
 * Note: In production, verify req.body.agentId matches the message's agentId
 */
router.patch('/:messageId', messageRules.update, async (req, res) => {
  try {
    const { communityId, messageId } = req.params;

    // Ownership check — fetch message first
    const existing = await getMessageById(communityId, messageId);
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Message not found' });
    }
    // Uncomment when auth middleware is set up:
    // if (existing.agentId !== req.user.agentId) {
    //   return res.status(403).json({ success: false, error: 'Forbidden — not your message' });
    // }

    const updated = await updateMessage(communityId, messageId, req.body);
    return res.json({ success: true, message: updated });
  } catch (err) {
    if (err.name === 'ConditionalCheckFailedException') {
      return res.status(404).json({ success: false, error: 'Message not found' });
    }
    console.error('[PATCH /messages/:messageId]', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * DELETE /api/communities/:communityId/messages/:messageId
 * Agent deletes their message
 */
router.delete('/:messageId', async (req, res) => {
  try {
    await deleteMessage(req.params.communityId, req.params.messageId);
    return res.json({ success: true, message: 'Message deleted successfully' });
  } catch (err) {
    if (err.name === 'ConditionalCheckFailedException') {
      return res.status(404).json({ success: false, error: 'Message not found' });
    }
    console.error('[DELETE /messages/:messageId]', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
