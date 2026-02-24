const express = require('express');
const router = express.Router();
const { markMessageSeen, hasUserSeenMessage, getMessageSeenStats, getUserSeenMessagesInCommunity, getAllSeenByUser, getBatchSeenCounts } = require('../models/MessageSeenModel');
const { incrementSeenCount, getMessageById } = require('../models/MessageModel');
const { seenRules } = require('../Config/Validators');
const { COMMUNITY_LIST } = require('../Config/Constants');

// ─────────────────────────────────────────────────────────────────────────────
// MARK A MESSAGE AS SEEN
// Called when a user opens/scrolls to a message in a community.
//
// POST /api/communities/:communityId/messages/:messageId/seen
// Body: { userId }
//
// Response includes:
//   - sentAt       → when the agent originally sent the message
//   - seenAt       → this user's most recent view timestamp
//   - firstSeenAt  → when this user first saw it
//   - viewCount    → how many times this user has viewed it
//   - totalSeenCount → unique users who have seen this message (updated after first view)
//   - isFirstView  → whether this is the user's first time seeing it
// ─────────────────────────────────────────────────────────────────────────────
router.post(
  '/communities/:communityId/messages/:messageId/seen',
  seenRules.markSeen,
  async (req, res) => {
    try {
      const { communityId, messageId } = req.params;
      const { userId } = req.body;

      // Fetch the message to get agent sentAt + context for the seen record
      const message = await getMessageById(communityId, messageId);
      if (!message) {
        return res.status(404).json({ success: false, error: 'Message not found' });
      }

      // Record the seen event — idempotent, handles first vs repeat view internally
      const seenRecord = await markMessageSeen({
        userId,
        communityId,
        messageId,
        agentId:     message.agentId,
        messageType: message.messageType,
        sentAt:      message.sentAt,   // store agent's send time on the seen record for easy querying
      });

      // Atomically increment global seenCount only on the user's very first view
      if (seenRecord.isFirstView) {
        await incrementSeenCount(communityId, messageId);
      }

      return res.status(200).json({
        success: true,
        messageId,
        communityId,
        // Agent side
        agentId:         message.agentId,
        agentName:       message.agentName,
        sentAt:          message.sentAt,
        // User side
        userId,
        seenAt:          seenRecord.seenAt,
        firstSeenAt:     seenRecord.firstSeenAt,
        viewCount:       seenRecord.viewCount || 1,
        isFirstView:     seenRecord.isFirstView,
        // Updated global count (approximate — seenCount on message was just incremented if isFirstView)
        totalSeenCount:  seenRecord.isFirstView
                           ? (message.seenCount || 0) + 1
                           : message.seenCount,
      });
    } catch (err) {
      console.error('[POST seen]', err);
      return res.status(500).json({ success: false, error: err.message });
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// CHECK IF A USER HAS SEEN A MESSAGE
// GET /api/communities/:communityId/messages/:messageId/seen/check?userId=xxx
// ─────────────────────────────────────────────────────────────────────────────
router.get(
  '/communities/:communityId/messages/:messageId/seen/check',
  async (req, res) => {
    try {
      const { communityId, messageId } = req.params;
      const { userId } = req.query;

      if (!userId) {
        return res.status(400).json({ success: false, error: 'userId query param is required' });
      }

      const record = await hasUserSeenMessage(userId, communityId, messageId);

      return res.json({
        success: true,
        hasSeen: !!record,
        ...(record && {
          seenAt:      record.seenAt,
          firstSeenAt: record.firstSeenAt,
          viewCount:   record.viewCount || 1,
        }),
      });
    } catch (err) {
      console.error('[GET seen/check]', err);
      return res.status(500).json({ success: false, error: err.message });
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// MESSAGE SEEN STATS — for the RA panel admin/agent view
//
// GET /api/communities/:communityId/messages/:messageId/seen/stats
//
// Returns:
//   - sentAt          → when the agent sent the message
//   - totalSeenCount  → unique users who have seen it
//   - viewers[]       → list of { userId, firstSeenAt, seenAt, viewCount }
//   - firstSeenAt     → when the FIRST user ever saw this message
//   - lastSeenAt      → most recent view across all users
// ─────────────────────────────────────────────────────────────────────────────
router.get(
  '/communities/:communityId/messages/:messageId/seen/stats',
  seenRules.getMessageStats,
  async (req, res) => {
    try {
      const { communityId, messageId } = req.params;
      const limit = parseInt(req.query.limit) || 100;

      // Fetch message (for sentAt) and seen stats in parallel
      const [message, stats] = await Promise.all([
        getMessageById(communityId, messageId),
        getMessageSeenStats(messageId, limit),
      ]);

      if (!message) {
        return res.status(404).json({ success: false, error: 'Message not found' });
      }

      // Derive first and last seen timestamps from viewer list
      const viewers = stats.viewers || [];
      const firstSeenAt = viewers.length
        ? viewers.reduce((min, v) => (v.firstSeenAt < min ? v.firstSeenAt : min), viewers[0].firstSeenAt)
        : null;
      const lastSeenAt = viewers.length
        ? viewers.reduce((max, v) => (v.seenAt > max ? v.seenAt : max), viewers[0].seenAt)
        : null;

      return res.json({
        success: true,
        messageId,
        communityId,
        // Agent info
        agentId:        message.agentId,
        agentName:      message.agentName,
        messageType:    message.messageType,
        sentAt:         message.sentAt,       // when agent sent it
        // Seen summary
        totalSeenCount: message.seenCount || 0,
        firstSeenAt,                          // first user to see it
        lastSeenAt,                           // most recent view
        // Per-user breakdown
        viewers: viewers.map((v) => ({
          userId:      v.userId,
          firstSeenAt: v.firstSeenAt,
          seenAt:      v.seenAt,             // last time they viewed it
          viewCount:   v.viewCount || 1,
        })),
      });
    } catch (err) {
      console.error('[GET seen/stats]', err);
      return res.status(500).json({ success: false, error: err.message });
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// USER SEEN HISTORY IN A COMMUNITY
// GET /api/users/:userId/seen/:communityId?limit=50&lastKey=...
//
// Returns all messages the user has seen in a community with their seen timestamps.
// Useful for determining read/unread state when user enters a community.
// ─────────────────────────────────────────────────────────────────────────────
router.get('/users/:userId/seen/:communityId', seenRules.getUserSeen, async (req, res) => {
  try {
    const { userId, communityId } = req.params;

    if (!COMMUNITY_LIST.includes(communityId)) {
      return res.status(400).json({
        success: false,
        error: `communityId must be one of: ${COMMUNITY_LIST.join(', ')}`,
      });
    }

    let parsedLastKey = null;
    if (req.query.lastKey) {
      try { parsedLastKey = JSON.parse(decodeURIComponent(req.query.lastKey)); }
      catch { return res.status(400).json({ success: false, error: 'Invalid lastKey' }); }
    }

    const result = await getUserSeenMessagesInCommunity({
      userId,
      communityId,
      limit: parseInt(req.query.limit) || 50,
      lastKey: parsedLastKey,
    });

    return res.json({
      success: true,
      userId,
      communityId,
      seenMessages: result.seenMessages.map((r) => ({
        messageId:   r.messageId,
        agentId:     r.agentId,
        messageType: r.messageType,
        sentAt:      r.sentAt,        // when agent sent it (denormalised onto seen record)
        firstSeenAt: r.firstSeenAt,   // when user first saw it
        seenAt:      r.seenAt,        // last time user saw it
        viewCount:   r.viewCount || 1,
      })),
      count: result.count,
      nextPageCursor: result.lastKey
        ? encodeURIComponent(JSON.stringify(result.lastKey))
        : null,
    });
  } catch (err) {
    console.error('[GET users seen community]', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// USER SEEN HISTORY — ALL COMMUNITIES
// GET /api/users/:userId/seen?communityId=nifty&limit=50
// ─────────────────────────────────────────────────────────────────────────────
router.get('/users/:userId/seen', async (req, res) => {
  try {
    const { userId } = req.params;
    const { communityId } = req.query;

    let parsedLastKey = null;
    if (req.query.lastKey) {
      try { parsedLastKey = JSON.parse(decodeURIComponent(req.query.lastKey)); }
      catch { return res.status(400).json({ success: false, error: 'Invalid lastKey' }); }
    }

    const result = await getAllSeenByUser({
      userId,
      communityId,
      limit: parseInt(req.query.limit) || 50,
      lastKey: parsedLastKey,
    });

    return res.json({
      success: true,
      userId,
      seenMessages: result.seenMessages.map((r) => ({
        messageId:   r.messageId,
        communityId: r.communityId,
        agentId:     r.agentId,
        messageType: r.messageType,
        sentAt:      r.sentAt,
        firstSeenAt: r.firstSeenAt,
        seenAt:      r.seenAt,
        viewCount:   r.viewCount || 1,
      })),
      count: result.count,
      nextPageCursor: result.lastKey
        ? encodeURIComponent(JSON.stringify(result.lastKey))
        : null,
    });
  } catch (err) {
    console.error('[GET users seen all]', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// BATCH SEEN COUNTS
// POST /api/seen/batch-counts
// Body: { messageIds: ["MSG#abc", "MSG#def"] }
//
// Returns seen count per messageId — useful for rendering a feed.
// ─────────────────────────────────────────────────────────────────────────────
router.post('/seen/batch-counts', async (req, res) => {
  try {
    const { messageIds } = req.body;

    if (!Array.isArray(messageIds) || messageIds.length === 0) {
      return res.status(400).json({ success: false, error: 'messageIds array is required' });
    }
    if (messageIds.length > 50) {
      return res.status(400).json({ success: false, error: 'Maximum 50 messageIds per batch' });
    }

    const counts = await getBatchSeenCounts(messageIds);
    return res.json({ success: true, seenCounts: counts });
  } catch (err) {
    console.error('[POST batch-counts]', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
