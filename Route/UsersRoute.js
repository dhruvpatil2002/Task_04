const express = require('express');
const router  = express.Router();
const { body, param, query, validationResult } = require('express-validator');
const {
  createUser,
  getUserById,
  getUserByEmail,
  updateUser,
  recordUserLogin,
  recordCommunityVisit,
  subscribeToCommunity,
  unsubscribeFromCommunity,
  deleteUser,
} = require('../models/UserModel');
const {
  getUserSeenMessagesInCommunity,
  getAllSeenByUser,
} = require('../models/MessageSeenModel');
const { COMMUNITY_LIST } = require('../config/constants');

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

// ─── USER CRUD ────────────────────────────────────────────────────────────────

/**
 * POST /api/users
 * Register a new user
 * Body: { name, email, phone?, subscribedCommunities? }
 */
router.post(
  '/',
  [
    body('name').notEmpty().withMessage('name is required'),
    body('email').isEmail().withMessage('valid email is required'),
    body('phone').optional().isString(),
    body('subscribedCommunities').optional().isArray(),
    body('subscribedCommunities.*').optional().isIn(COMMUNITY_LIST),
    validate,
  ],
  async (req, res) => {
    try {
      const user = await createUser(req.body);
      return res.status(201).json({ success: true, user });
    } catch (err) {
      if (err.message.includes('already exists')) {
        return res.status(409).json({ success: false, error: err.message });
      }
      console.error('[POST /users]', err);
      return res.status(500).json({ success: false, error: err.message });
    }
  }
);

/**
 * GET /api/users/:userId
 * Get user profile
 */
router.get('/:userId', async (req, res) => {
  try {
    const user = await getUserById(req.params.userId);
    if (!user) {
      return res.status(404).json({ success: false, error: 'User not found' });
    }
    return res.json({ success: true, user });
  } catch (err) {
    console.error('[GET /users/:userId]', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * PATCH /api/users/:userId
 * Update user profile
 * Body: { name?, phone?, isActive?, subscribedCommunities? }
 */
router.patch(
  '/:userId',
  [
    param('userId').notEmpty(),
    body('name').optional().isString().isLength({ min: 1 }),
    body('phone').optional().isString(),
    body('isActive').optional().isBoolean(),
    body('subscribedCommunities').optional().isArray(),
    body('subscribedCommunities.*').optional().isIn(COMMUNITY_LIST),
    validate,
  ],
  async (req, res) => {
    try {
      const updated = await updateUser(req.params.userId, req.body);
      return res.json({ success: true, user: updated });
    } catch (err) {
      if (err.name === 'ConditionalCheckFailedException') {
        return res.status(404).json({ success: false, error: 'User not found' });
      }
      console.error('[PATCH /users/:userId]', err);
      return res.status(500).json({ success: false, error: err.message });
    }
  }
);

/**
 * DELETE /api/users/:userId
 */
router.delete('/:userId', async (req, res) => {
  try {
    await deleteUser(req.params.userId);
    return res.json({ success: true, message: 'User deleted' });
  } catch (err) {
    if (err.name === 'ConditionalCheckFailedException') {
      return res.status(404).json({ success: false, error: 'User not found' });
    }
    console.error('[DELETE /users/:userId]', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

// ─── LOGIN & COMMUNITY VISIT ──────────────────────────────────────────────────

/**
 * POST /api/users/:userId/login
 * Record a user login. Call this when user authenticates.
 * Body: { communityId? }  — optional community they land on after login
 *
 * Records: lastLoginAt, increments loginCount, sets lastSeenCommunity
 */
router.post(
  '/:userId/login',
  [
    param('userId').notEmpty(),
    body('communityId').optional().isIn(COMMUNITY_LIST)
      .withMessage(`communityId must be one of: ${COMMUNITY_LIST.join(', ')}`),
    validate,
  ],
  async (req, res) => {
    try {
      const user = await getUserById(req.params.userId);
      if (!user) {
        return res.status(404).json({ success: false, error: 'User not found' });
      }

      const loginRecord = await recordUserLogin(req.params.userId, req.body.communityId || null);

      return res.json({
        success: true,
        userId:       loginRecord.userId,
        lastLoginAt:  loginRecord.lastLoginAt,
        communityId:  loginRecord.communityId,
        message:      'Login recorded successfully',
      });
    } catch (err) {
      console.error('[POST /users/:userId/login]', err);
      return res.status(500).json({ success: false, error: err.message });
    }
  }
);

/**
 * POST /api/users/:userId/visit/:communityId
 * Record that a user has navigated into a community.
 * Call this whenever the user opens a community tab (not just on login).
 *
 * This is separate from login so you can track community-switching within a session.
 */
router.post(
  '/:userId/visit/:communityId',
  [
    param('userId').notEmpty(),
    param('communityId').isIn(COMMUNITY_LIST)
      .withMessage(`communityId must be one of: ${COMMUNITY_LIST.join(', ')}`),
    validate,
  ],
  async (req, res) => {
    try {
      const user = await getUserById(req.params.userId);
      if (!user) {
        return res.status(404).json({ success: false, error: 'User not found' });
      }

      const visit = await recordCommunityVisit(req.params.userId, req.params.communityId);

      return res.json({ success: true, ...visit });
    } catch (err) {
      console.error('[POST /users/:userId/visit/:communityId]', err);
      return res.status(500).json({ success: false, error: err.message });
    }
  }
);

// ─── COMMUNITY SUBSCRIPTIONS ──────────────────────────────────────────────────

/**
 * POST /api/users/:userId/subscribe/:communityId
 * Subscribe user to a community
 */
router.post(
  '/:userId/subscribe/:communityId',
  [
    param('userId').notEmpty(),
    param('communityId').isIn(COMMUNITY_LIST),
    validate,
  ],
  async (req, res) => {
    try {
      const updated = await subscribeToCommunity(req.params.userId, req.params.communityId);
      return res.json({ success: true, user: updated });
    } catch (err) {
      if (err.name === 'ConditionalCheckFailedException') {
        return res.status(404).json({ success: false, error: 'User not found' });
      }
      console.error('[POST subscribe]', err);
      return res.status(500).json({ success: false, error: err.message });
    }
  }
);

/**
 * DELETE /api/users/:userId/subscribe/:communityId
 * Unsubscribe user from a community
 */
router.delete(
  '/:userId/subscribe/:communityId',
  [
    param('userId').notEmpty(),
    param('communityId').isIn(COMMUNITY_LIST),
    validate,
  ],
  async (req, res) => {
    try {
      const updated = await unsubscribeFromCommunity(req.params.userId, req.params.communityId);
      return res.json({ success: true, user: updated });
    } catch (err) {
      if (err.name === 'ConditionalCheckFailedException') {
        return res.status(404).json({ success: false, error: 'User not found' });
      }
      console.error('[DELETE subscribe]', err);
      return res.status(500).json({ success: false, error: err.message });
    }
  }
);

// ─── USER SEEN HISTORY ────────────────────────────────────────────────────────

/**
 * GET /api/users/:userId/seen/:communityId
 * Get all messages a user has seen in a specific community
 * Query: ?limit=50&lastKey=...
 */
router.get(
  '/:userId/seen/:communityId',
  [
    param('userId').notEmpty(),
    param('communityId').isIn(COMMUNITY_LIST),
    query('limit').optional().isInt({ min: 1, max: 100 }).toInt(),
    validate,
  ],
  async (req, res) => {
    try {
      let parsedLastKey = null;
      if (req.query.lastKey) {
        try { parsedLastKey = JSON.parse(decodeURIComponent(req.query.lastKey)); }
        catch { return res.status(400).json({ success: false, error: 'Invalid lastKey' }); }
      }

      const result = await getUserSeenMessagesInCommunity({
        userId:      req.params.userId,
        communityId: req.params.communityId,
        limit:       req.query.limit || 50,
        lastKey:     parsedLastKey,
      });

      return res.json({
        success:     true,
        userId:      req.params.userId,
        communityId: req.params.communityId,
        seenMessages: result.seenMessages.map((r) => ({
          messageId:   r.messageId,
          agentId:     r.agentId,
          messageType: r.messageType,
          sentAt:      r.sentAt,
          firstSeenAt: r.firstSeenAt,
          seenAt:      r.seenAt,
          viewCount:   r.viewCount || 1,
        })),
        count:          result.count,
        nextPageCursor: result.lastKey
          ? encodeURIComponent(JSON.stringify(result.lastKey))
          : null,
      });
    } catch (err) {
      console.error('[GET /users/:userId/seen/:communityId]', err);
      return res.status(500).json({ success: false, error: err.message });
    }
  }
);

/**
 * GET /api/users/:userId/seen
 * Get all messages a user has seen across all communities
 * Query: ?communityId=nifty&limit=50&lastKey=...
 */
router.get('/:userId/seen', async (req, res) => {
  try {
    let parsedLastKey = null;
    if (req.query.lastKey) {
      try { parsedLastKey = JSON.parse(decodeURIComponent(req.query.lastKey)); }
      catch { return res.status(400).json({ success: false, error: 'Invalid lastKey' }); }
    }

    const result = await getAllSeenByUser({
      userId:      req.params.userId,
      communityId: req.query.communityId,
      limit:       parseInt(req.query.limit) || 50,
      lastKey:     parsedLastKey,
    });

    return res.json({
      success: true,
      userId:  req.params.userId,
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
      count:          result.count,
      nextPageCursor: result.lastKey
        ? encodeURIComponent(JSON.stringify(result.lastKey))
        : null,
    });
  } catch (err) {
    console.error('[GET /users/:userId/seen]', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
