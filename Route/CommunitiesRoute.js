const express = require('express');
const router = express.Router();
const { body, param, validationResult } = require('express-validator');
const db = require('../Models/SingleTableModel');
const { COMMUNITY_LIST, MESSAGE_TYPE_LIST } = require('../config/constants'); // ← FIXED case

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

// ─── COMMUNITY OPERATIONS ────────────────────────────────────────────────────

/**
 * GET /api/communities - List all communities
 */
router.get('/', async (req, res) => {
  try {
    // FIXED: Use SingleTableModel method
    const communities = await db.getAll('community');
    return res.json({
      success: true,
      communities,
      messageTypes: MESSAGE_TYPE_LIST,
    });
  } catch (err) {
    console.error('[GET /communities]', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * GET /api/communities/:communityId - Get single community
 */
router.get('/:communityId', async (req, res) => {
  try {
    const { communityId } = req.params;

    if (!COMMUNITY_LIST.includes(communityId)) {
      return res.status(404).json({
        success: false,
        error: `Community not found. Valid: ${COMMUNITY_LIST.join(', ')}`,
      });
    }

    // FIXED: Use SingleTableModel method
    const community = await db.get('community', communityId);
    if (!community) {
      return res.status(404).json({
        success: false,
        error: `Community "${communityId}" not seeded. Run: node scripts/setupTables.js`,
      });
    }

    return res.json({ success: true, community });
  } catch (err) {
    console.error('[GET /communities/:communityId]', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * PATCH /api/communities/:communityId - Update community metadata
 */
router.patch('/:communityId', [
  param('communityId').isIn(COMMUNITY_LIST).withMessage(`Must be one of: ${COMMUNITY_LIST.join(', ')}`),
  body('name').optional().isString().isLength({ min: 1, max: 100 }),
  body('description').optional().isString().isLength({ max: 500 }),
  body('isActive').optional().isBoolean(),
  validate,
], async (req, res) => {
  try {
    // FIXED: Use SingleTableModel method
    const updated = await db.update('community', req.params.communityId, req.body);
    return res.json({ success: true, community: updated });
  } catch (err) {
    console.error('[PATCH /communities/:communityId]', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * POST /api/communities - Create community (ADMIN ONLY)
 */
router.post('/', [
  body('communityId').isIn(COMMUNITY_LIST),
  body('name').notEmpty().isLength({ max: 100 }),
  body('description').notEmpty().isLength({ max: 500 }),
  validate,
], async (req, res) => {
  try {
    const community = await db.create('community', req.body);
    res.status(201).json({ success: true, community });
  } catch (err) {
    res.status(409).json({ success: false, error: 'Community already exists' });
  }
});

module.exports = router;
