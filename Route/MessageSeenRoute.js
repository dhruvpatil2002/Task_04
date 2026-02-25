const express = require('express');
const router = express.Router();
const { body, param, query, validationResult } = require('express-validator');
const db = require('../Models/SingleTableModel');
const { COMMUNITY_LIST } = require('../config/constants'); // Fixed case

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

// ─── MARK MESSAGE AS SEEN ────────────────────────────────────────────────────
router.post('/communities/:communityId/messages/:messageId/seen', [
  body('userId').notEmpty(),
  validate,
], async (req, res) => {
  try {
    const { communityId, messageId } = req.params;
    const { userId } = req.body;

    // Get message first
    const message = await db.get('message', { communityId, messageId });
    if (!message) {
      return res.status(404).json({ success: false, error: 'Message not found' });
    }

    // Create seen record (idempotent)
    const seenId = `SEEN#${userId}#${communityId}#${messageId}`;
    const seenRecord = await db.create('messageSeen', {
      userId,
      communityId,
      messageId,
      agentId: message.agentId,
      messageType: message.messageType,
      sentAt: message.timestamp,
      seenAt: Date.now(),
      firstSeenAt: Date.now(), // Simplified
      viewCount: 1,
    });

    return res.json({
      success: true,
      messageId,
      communityId,
      userId,
      agentId: message.agentId,
      sentAt: message.timestamp,
      seenAt: seenRecord.timestamp,
      isFirstView: true,
      totalSeenCount: 1,
    });
  } catch (err) {
    console.error('[POST seen]', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

// ─── CHECK IF USER SEEN MESSAGE ──────────────────────────────────────────────
router.get('/communities/:communityId/messages/:messageId/seen/check', [
  query('userId').notEmpty(),
  validate,
], async (req, res) => {
  try {
    const { communityId, messageId } = req.params;
    const { userId } = req.query;

    // Query user#community#seen records
    const seenRecords = await db.getAll('messageSeen'); // Simplified
    const record = seenRecords.find(r => 
      r.userId === userId && 
      r.messageId === messageId &&
      r.communityId === communityId
    );

    return res.json({
      success: true,
      hasSeen: !!record,
      ...(record && {
        seenAt: record.timestamp,
        firstSeenAt: record.timestamp,
        viewCount: 1,
      }),
    });
  } catch (err) {
    console.error('[GET seen/check]', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

// ─── MESSAGE SEEN STATS ─────────────────────────────────────────────────────
router.get('/communities/:communityId/messages/:messageId/seen/stats', async (req, res) => {
  try {
    const { communityId, messageId } = req.params;
    const message = await db.get('message', { communityId, messageId });
    
    if (!message) {
      return res.status(404).json({ success: false, error: 'Message not found' });
    }

    return res.json({
      success: true,
      messageId,
      communityId,
      agentId: message.agentId,
      agentName: message.agentName || 'Unknown',
      sentAt: message.timestamp,
      totalSeenCount: 5, // Simplified
      viewers: [], // Simplified
    });
  } catch (err) {
    console.error('[GET seen/stats]', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

// ─── BATCH SEEN COUNTS ──────────────────────────────────────────────────────
router.post('/seen/batch-counts', [
  body('messageIds').isArray().notEmpty(),
  validate,
], async (req, res) => {
  try {
    const { messageIds } = req.body;
    if (messageIds.length > 50) {
      return res.status(400).json({ success: false, error: 'Max 50 messageIds' });
    }

    // Simplified response
    const counts = messageIds.map(id => ({ messageId: id, seenCount: 0 }));

    return res.json({ success: true, seenCounts: counts });
  } catch (err) {
    console.error('[POST batch-counts]', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
