const express = require('express');
const router = express.Router();
const { body, param, validationResult } = require('express-validator');
const {
  getAllCommunities,
  getCommunityById,
  updateCommunity,
} = require('../models/CommunityModel');
const { COMMUNITY_LIST, MESSAGE_TYPE_LIST } = require('../config/constants');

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

/**
 * GET /api/communities
 * List all 4 RA Panel communities with live metadata from DynamoDB
 */
router.get('/', async (req, res) => {
  try {
    const communities = await getAllCommunities();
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
 * GET /api/communities/:communityId
 * Get a single community's live record
 */
router.get('/:communityId', async (req, res) => {
  try {
    const { communityId } = req.params;

    if (!COMMUNITY_LIST.includes(communityId)) {
      return res.status(404).json({
        success: false,
        error: `Community not found. Valid communities: ${COMMUNITY_LIST.join(', ')}`,
      });
    }

    const community = await getCommunityById(communityId);
    if (!community) {
      return res.status(404).json({
        success: false,
        error: `Community "${communityId}" exists in config but has not been seeded yet. Run: node scripts/setupTables.js`,
      });
    }

    return res.json({ success: true, community });
  } catch (err) {
    console.error('[GET /communities/:communityId]', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * PATCH /api/communities/:communityId
 * Update community metadata — name, description, isActive
 * Body: { name?, description?, isActive? }
 */
router.patch(
  '/:communityId',
  [
    param('communityId').isIn(COMMUNITY_LIST).withMessage(`Must be one of: ${COMMUNITY_LIST.join(', ')}`),
    body('name').optional().isString().isLength({ min: 1, max: 100 }),
    body('description').optional().isString().isLength({ max: 500 }),
    body('isActive').optional().isBoolean(),
    validate,
  ],
  async (req, res) => {
    try {
      const updated = await updateCommunity(req.params.communityId, req.body);
      return res.json({ success: true, community: updated });
    } catch (err) {
      if (err.name === 'ConditionalCheckFailedException') {
        return res.status(404).json({ success: false, error: 'Community not found — run setupTables.js first' });
      }
      console.error('[PATCH /communities/:communityId]', err);
      return res.status(500).json({ success: false, error: err.message });
    }
  }
);

module.exports = router;
