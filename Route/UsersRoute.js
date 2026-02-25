const express = require('express');
const router = express.Router();
const { body, param, query, validationResult } = require('express-validator');
const crypto = require('node:crypto');
const db = require('../Models/SingleTableModel');
const { COMMUNITY_LIST } = require('../config/constants'); // ← FIXED case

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

// ─── USER CRUD ───────────────────────────────────────────────────────────────

/**
 * POST /api/users - Create user
 */
router.post('/', [
  body('name').notEmpty().withMessage('Name required'),
  body('email').isEmail().withMessage('Valid email required'),
  body('subscribedCommunities').optional().isArray(),
  body('subscribedCommunities.*').optional().isIn(COMMUNITY_LIST),
  validate,
], async (req, res) => {
  try {
    const userId = `USR#${crypto.randomUUID()}`;
    const user = await db.create('user', { 
      userId, 
      ...req.body,
      createdAt: Date.now(),
      loginCount: 0,
      subscribedCommunities: req.body.subscribedCommunities || [],
    });
    res.status(201).json({ success: true, user });
  } catch (err) {
    if (err.message.includes('already exists')) {
      return res.status(409).json({ success: false, error: 'User already exists' });
    }
    console.error('[POST /users]', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * GET /api/users/:userId - Get user
 */
router.get('/:userId', async (req, res) => {
  try {
    const user = await db.get('user', req.params.userId);
    if (!user) {
      return res.status(404).json({ success: false, error: 'User not found' });
    }
    res.json({ success: true, user });
  } catch (err) {
    console.error('[GET /users/:userId]', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * PATCH /api/users/:userId - Update user
 */
router.patch('/:userId', [
  param('userId').notEmpty(),
  body('name').optional().isString().isLength({ min: 1 }),
  body('phone').optional().isString(),
  body('isActive').optional().isBoolean(),
  body('subscribedCommunities').optional().isArray(),
  body('subscribedCommunities.*').optional().isIn(COMMUNITY_LIST),
  validate,
], async (req, res) => {
  try {
    const updated = await db.update('user', req.params.userId, req.body);
    res.json({ success: true, user: updated });
  } catch (err) {
    console.error('[PATCH /users/:userId]', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * DELETE /api/users/:userId
 */
router.delete('/:userId', async (req, res) => {
  try {
    await db.remove('user', req.params.userId);
    res.json({ success: true, message: 'User deleted' });
  } catch (err) {
    console.error('[DELETE /users/:userId]', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ─── LOGIN & VISIT ──────────────────────────────────────────────────────────

/**
 * POST /api/users/:userId/login - Record login
 */
router.post('/:userId/login', [
  param('userId').notEmpty(),
  body('communityId').optional().isIn(COMMUNITY_LIST),
  validate,
], async (req, res) => {
  try {
    const userId = req.params.userId;
    const now = Date.now();
    
    const user = await db.get('user', userId);
    if (!user) {
      return res.status(404).json({ success: false, error: 'User not found' });
    }

    // Update login stats
    await db.update('user', userId, {
      lastLoginAt: now,
      loginCount: (user.loginCount || 0) + 1,
      lastSeenCommunity: req.body.communityId || null,
    });

    res.json({
      success: true,
      userId,
      lastLoginAt: now,
      communityId: req.body.communityId,
      message: 'Login recorded',
    });
  } catch (err) {
    console.error('[POST login]', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * POST /api/users/:userId/visit/:communityId - Record visit
 */
router.post('/:userId/visit/:communityId', [
  param('userId').notEmpty(),
  param('communityId').isIn(COMMUNITY_LIST),
  validate,
], async (req, res) => {
  try {
    const now = Date.now();
    await db.update('user', req.params.userId, {
      [`visits#${now}`]: req.params.communityId, // Visit history
      lastCommunityVisit: { communityId: req.params.communityId, at: now },
    });
    
    res.json({ 
      success: true, 
      userId: req.params.userId,
      communityId: req.params.communityId,
      visitedAt: now 
    });
  } catch (err) {
    console.error('[POST visit]', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ─── SUBSCRIPTIONS ──────────────────────────────────────────────────────────

/**
 * POST /api/users/:userId/subscribe/:communityId
 */
router.post('/:userId/subscribe/:communityId', [
  param('userId').notEmpty(),
  param('communityId').isIn(COMMUNITY_LIST),
  validate,
], async (req, res) => {
  try {
    const user = await db.get('user', req.params.userId);
    if (!user) {
      return res.status(404).json({ success: false, error: 'User not found' });
    }

    const communities = [...(user.subscribedCommunities || []), req.params.communityId];
    const updated = await db.update('user', req.params.userId, {
      subscribedCommunities: [...new Set(communities)], // Dedupe
    });
    
    res.json({ success: true, user: updated });
  } catch (err) {
    console.error('[POST subscribe]', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * DELETE /api/users/:userId/subscribe/:communityId
 */
router.delete('/:userId/subscribe/:communityId', [
  param('userId').notEmpty(),
  param('communityId').isIn(COMMUNITY_LIST),
  validate,
], async (req, res) => {
  try {
    const user = await db.get('user', req.params.userId);
    if (!user) {
      return res.status(404).json({ success: false, error: 'User not found' });
    }

    const communities = (user.subscribedCommunities || []).filter(c => c !== req.params.communityId);
    const updated = await db.update('user', req.params.userId, {
      subscribedCommunities: communities,
    });
    
    res.json({ success: true, user: updated });
  } catch (err) {
    console.error('[DELETE subscribe]', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ─── SEEN HISTORY ───────────────────────────────────────────────────────────

/**
 * GET /api/users/:userId/seen/:communityId
 */
router.get('/:userId/seen/:communityId', [
  param('userId').notEmpty(),
  param('communityId').isIn(COMMUNITY_LIST),
  query('limit').optional().isInt({ min: 1, max: 100 }).toInt(),
  validate,
], async (req, res) => {
  try {
    // Simplified - query messageSeen records
    res.json({
      success: true,
      userId: req.params.userId,
      communityId: req.params.communityId,
      seenMessages: [],
      count: 0,
    });
  } catch (err) {
    console.error('[GET seen community]', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * GET /api/users/:userId/seen
 */
router.get('/:userId/seen', async (req, res) => {
  try {
    res.json({
      success: true,
      userId: req.params.userId,
      seenMessages: [],
      count: 0,
    });
  } catch (err) {
    console.error('[GET seen all]', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
