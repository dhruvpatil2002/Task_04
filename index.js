require('dotenv').config();
const express = require('express');

const communitiesRouter = require('./Route/CommunitiesRoute');
const agentsRouter      = require('./Route/AgentRoute');
const usersRouter       = require('./Route/UsersRoute');
const messagesRouter    = require('./Route/MessageRoute');
const seenRouter        = require('./Route/MessageSeenRoute');

const app  = express();
const PORT = process.env.PORT || 7000;

// ─── MIDDLEWARE ───────────────────────────────────────────────────────────────
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use((req, _res, next) => {
  console.log(`[${new Date().toISOString()}] ${req.method} ${req.originalUrl}`);
  next();
});

// ─── ROUTES ───────────────────────────────────────────────────────────────────

app.get('/health', (_req, res) =>
  res.json({ status: 'ok', timestamp: new Date().toISOString() })
);

// ── Communities ───────────────────────────────────────────────────────────────
// GET   /api/communities
// GET   /api/communities/:communityId
// PATCH /api/communities/:communityId
app.use('/api/communities', communitiesRouter);

// ── Agents ────────────────────────────────────────────────────────────────────
// POST   /api/agents                          register agent
// GET    /api/agents                          list all agents
// GET    /api/agents/:agentId                 get agent profile
// PATCH  /api/agents/:agentId                 update agent
// DELETE /api/agents/:agentId                 delete agent
// GET    /api/agents/:agentId/messages        agent message history
app.use('/api/agents', agentsRouter);

// ── Users ─────────────────────────────────────────────────────────────────────
// POST   /api/users                           register user
// GET    /api/users/:userId                   get user profile
// PATCH  /api/users/:userId                   update user
// DELETE /api/users/:userId                   delete user
// POST   /api/users/:userId/login             record login event
// POST   /api/users/:userId/visit/:communityId record community visit
// POST   /api/users/:userId/subscribe/:communityId
// DELETE /api/users/:userId/subscribe/:communityId
// GET    /api/users/:userId/seen/:communityId  seen history in community
// GET    /api/users/:userId/seen              seen history all communities
app.use('/api/users', usersRouter);

// ── Messages ──────────────────────────────────────────────────────────────────
// POST   /api/communities/:communityId/messages
// GET    /api/communities/:communityId/messages
// GET    /api/communities/:communityId/messages/:messageId
// PATCH  /api/communities/:communityId/messages/:messageId
// DELETE /api/communities/:communityId/messages/:messageId
app.use('/api/communities/:communityId/messages', messagesRouter);

// ── Seen (message-level) ──────────────────────────────────────────────────────
// POST /api/communities/:communityId/messages/:messageId/seen
// GET  /api/communities/:communityId/messages/:messageId/seen/check
// GET  /api/communities/:communityId/messages/:messageId/seen/stats
// POST /api/seen/batch-counts
app.use('/api', seenRouter);


// ─── 404 + ERROR HANDLERS ────────────────────────────────────────────────────
app.use((_req, res) =>
  res.status(404).json({ success: false, error: 'Route not found' })
);

app.use((err, _req, res, _next) => {
  console.error('Unhandled error:', err);
  res.status(500).json({ success: false, error: 'Internal server error' });
});

// ─── START ────────────────────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`\n🚀 RA Panel API running on port ${PORT}`);
  console.log(`   Health:  http://localhost:${PORT}/health`);
  console.log(`   Routes:`);
  console.log(`     /api/communities`);
  console.log(`     /api/agents`);
  console.log(`     /api/users`);
  console.log(`     /api/communities/:communityId/messages\n`);
});

module.exports = app;
