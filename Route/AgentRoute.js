const express = require('express');
const router  = express.Router();
const { body, param, query, validationResult } = require('express-validator');
const {
  createAgent,
  getAgentById,
  getAgentByEmail,
  getAllAgents,
  updateAgent,
  deleteAgent,
} = require('../models/AgentModel');
const { getMessagesByAgent } = require('../models/MessageModel');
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

// ─── AGENT CRUD ───────────────────────────────────────────────────────────────

/**
 * POST /api/agents
 * Register a new agent
 * Body: { name, email, phone?, communities? }
 */
router.post(
  '/',
  [
    body('name').notEmpty().withMessage('name is required'),
    body('email').isEmail().withMessage('valid email is required'),
    body('phone').optional().isString(),
    body('communities').optional().isArray(),
    body('communities.*').optional().isIn(COMMUNITY_LIST)
      .withMessage(`Each community must be one of: ${COMMUNITY_LIST.join(', ')}`),
    validate,
  ],
  async (req, res) => {
    try {
      const agent = await createAgent(req.body);
      return res.status(201).json({ success: true, agent });
    } catch (err) {
      if (err.message.includes('already exists')) {
        return res.status(409).json({ success: false, error: err.message });
      }
      console.error('[POST /agents]', err);
      return res.status(500).json({ success: false, error: err.message });
    }
  }
);

/**
 * GET /api/agents
 * List all agents
 */
router.get('/', async (req, res) => {
  try {
    const agents = await getAllAgents();
    return res.json({ success: true, agents, count: agents.length });
  } catch (err) {
    console.error('[GET /agents]', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * GET /api/agents/:agentId
 * Get a single agent profile
 */
router.get('/:agentId', async (req, res) => {
  try {
    const agent = await getAgentById(req.params.agentId);
    if (!agent) {
      return res.status(404).json({ success: false, error: 'Agent not found' });
    }
    return res.json({ success: true, agent });
  } catch (err) {
    console.error('[GET /agents/:agentId]', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * PATCH /api/agents/:agentId
 * Update agent profile
 * Body: { name?, phone?, isActive?, communities? }
 */
router.patch(
  '/:agentId',
  [
    param('agentId').notEmpty(),
    body('name').optional().isString().isLength({ min: 1 }),
    body('phone').optional().isString(),
    body('isActive').optional().isBoolean(),
    body('communities').optional().isArray(),
    body('communities.*').optional().isIn(COMMUNITY_LIST),
    validate,
  ],
  async (req, res) => {
    try {
      const updated = await updateAgent(req.params.agentId, req.body);
      return res.json({ success: true, agent: updated });
    } catch (err) {
      if (err.name === 'ConditionalCheckFailedException') {
        return res.status(404).json({ success: false, error: 'Agent not found' });
      }
      console.error('[PATCH /agents/:agentId]', err);
      return res.status(500).json({ success: false, error: err.message });
    }
  }
);

/**
 * DELETE /api/agents/:agentId
 */
router.delete('/:agentId', async (req, res) => {
  try {
    await deleteAgent(req.params.agentId);
    return res.json({ success: true, message: 'Agent deleted' });
  } catch (err) {
    if (err.name === 'ConditionalCheckFailedException') {
      return res.status(404).json({ success: false, error: 'Agent not found' });
    }
    console.error('[DELETE /agents/:agentId]', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

// ─── AGENT MESSAGE HISTORY ────────────────────────────────────────────────────

/**
 * GET /api/agents/:agentId/messages
 * Get all messages sent by an agent across all or one community
 * Query: ?communityId=nifty&messageType=trade&limit=20&lastKey=...
 */
router.get(
  '/:agentId/messages',
  [
    param('agentId').notEmpty(),
    query('communityId').optional().isIn(COMMUNITY_LIST),
    query('messageType').optional().isIn(MESSAGE_TYPE_LIST),
    query('limit').optional().isInt({ min: 1, max: 100 }).toInt(),
    validate,
  ],
  async (req, res) => {
    try {
      const { communityId, messageType, limit, lastKey } = req.query;

      let parsedLastKey = null;
      if (lastKey) {
        try {
          parsedLastKey = JSON.parse(decodeURIComponent(lastKey));
        } catch {
          return res.status(400).json({ success: false, error: 'Invalid lastKey parameter' });
        }
      }

      // Verify agent exists
      const agent = await getAgentById(req.params.agentId);
      if (!agent) {
        return res.status(404).json({ success: false, error: 'Agent not found' });
      }

      const result = await getMessagesByAgent({
        agentId: req.params.agentId,
        communityId,
        messageType,
        limit:   limit || 20,
        lastKey: parsedLastKey,
      });

      return res.json({
        success: true,
        agent:   { agentId: agent.agentId, name: agent.name },
        ...result,
        nextPageCursor: result.lastKey
          ? encodeURIComponent(JSON.stringify(result.lastKey))
          : null,
      });
    } catch (err) {
      console.error('[GET /agents/:agentId/messages]', err);
      return res.status(500).json({ success: false, error: err.message });
    }
  }
);

module.exports = router;
