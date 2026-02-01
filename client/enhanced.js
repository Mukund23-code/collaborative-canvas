const express = require('express');
const app = express();
const http = require('http').createServer(app);
const io = require('socket.io')(http);
const path = require('path');

// Serve static files
app.use(express.static(path.join(__dirname, '../client')));

// Configuration
const MAX_OPERATIONS = 1000; // Limit operation history
const MAX_USERS = 50; // Limit concurrent users
const RATE_LIMIT_WINDOW = 1000; // 1 second
const MAX_EVENTS_PER_WINDOW = 100; // Max events per second per user

// Store connected users and drawing state
const users = new Map();
const operations = [];
let operationIdCounter = 0;

// Rate limiting map
const rateLimits = new Map();

// Assign random color to user
function getRandomColor() {
  const colors = [
    '#FF6B6B', '#4ECDC4', '#45B7D1', '#FFA07A', 
    '#98D8C8', '#F7DC6F', '#BB8FCE', '#85C1E2',
    '#F8B500', '#E74C3C', '#3498DB', '#2ECC71',
    '#9B59B6', '#1ABC9C', '#E67E22', '#95A5A6'
  ];
  return colors[Math.floor(Math.random() * colors.length)];
}

// Rate limiting function
function checkRateLimit(userId) {
  const now = Date.now();
  
  if (!rateLimits.has(userId)) {
    rateLimits.set(userId, { count: 1, resetTime: now + RATE_LIMIT_WINDOW });
    return true;
  }
  
  const limit = rateLimits.get(userId);
  
  if (now > limit.resetTime) {
    limit.count = 1;
    limit.resetTime = now + RATE_LIMIT_WINDOW;
    return true;
  }
  
  if (limit.count >= MAX_EVENTS_PER_WINDOW) {
    return false;
  }
  
  limit.count++;
  return true;
}

// Cleanup old rate limit entries
setInterval(() => {
  const now = Date.now();
  for (const [userId, limit] of rateLimits.entries()) {
    if (now > limit.resetTime + 60000) { // Clean up after 1 minute
      rateLimits.delete(userId);
    }
  }
}, 60000);

io.on('connection', (socket) => {
  console.log('User connected:', socket.id);
  
  // Check if server is full
  if (users.size >= MAX_USERS) {
    socket.emit('error', { message: 'Server is full. Please try again later.' });
    socket.disconnect();
    return;
  }
  
  // Assign user color and add to users map
  const userColor = getRandomColor();
  users.set(socket.id, {
    id: socket.id,
    color: userColor,
    connectedAt: Date.now()
  });

  // Send current state to new user
  socket.emit('init', {
    userId: socket.id,
    color: userColor,
    operations: operations,
    users: Array.from(users.values())
  });

  // Broadcast updated user list to everyone
  io.emit('users-update', Array.from(users.values()));

  // Handle drawing events
  socket.on('draw', (data) => {
    if (!checkRateLimit(socket.id)) {
      console.warn('Rate limit exceeded for user:', socket.id);
      return;
    }
    
    // Validate drawing data
    if (!data || !data.points || !Array.isArray(data.points)) {
      console.error('Invalid draw data from:', socket.id);
      return;
    }
    
    // Create operation
    const operation = {
      id: operationIdCounter++,
      userId: socket.id,
      type: 'stroke',
      data: data,
      timestamp: Date.now(),
      undone: false
    };
    
    operations.push(operation);
    
    // Limit operation history
    if (operations.length > MAX_OPERATIONS) {
      const removed = operations.shift();
      console.log('Removed old operation:', removed.id);
    }
    
    // Broadcast to all OTHER users
    socket.broadcast.emit('draw', operation);
  });

  // Handle cursor movement
  socket.on('cursor-move', (data) => {
    if (!checkRateLimit(socket.id)) {
      return;
    }
    
    socket.broadcast.emit('cursor-move', {
      userId: socket.id,
      ...data
    });
  });

  // Handle undo
  socket.on('undo', () => {
    // Find last non-undone operation
    for (let i = operations.length - 1; i >= 0; i--) {
      if (!operations[i].undone) {
        operations[i].undone = true;
        io.emit('undo', { operationId: operations[i].id });
        console.log('Undo operation:', operations[i].id);
        break;
      }
    }
  });

  // Handle redo
  socket.on('redo', () => {
    // Find first undone operation from the end
    for (let i = operations.length - 1; i >= 0; i--) {
      if (operations[i].undone) {
        operations[i].undone = false;
        io.emit('redo', { operationId: operations[i].id });
        console.log('Redo operation:', operations[i].id);
        break;
      }
    }
  });

  // Handle clear canvas
  socket.on('clear', () => {
    operations.length = 0;
    operationIdCounter = 0;
    io.emit('clear');
    console.log('Canvas cleared by:', socket.id);
  });

  // Handle ping for latency measurement
  socket.on('ping', (data, callback) => {
    if (callback) callback();
  });

  // Handle disconnect
  socket.on('disconnect', () => {
    console.log('User disconnected:', socket.id);
    users.delete(socket.id);
    rateLimits.delete(socket.id);
    io.emit('users-update', Array.from(users.values()));
    io.emit('cursor-remove', { userId: socket.id });
  });

  // Handle errors
  socket.on('error', (error) => {
    console.error('Socket error for', socket.id, ':', error);
  });
});

// Server stats endpoint
app.get('/stats', (req, res) => {
  res.json({
    connectedUsers: users.size,
    totalOperations: operations.length,
    undoneOperations: operations.filter(op => op.undone).length,
    serverUptime: process.uptime(),
    memoryUsage: process.memoryUsage()
  });
});

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: Date.now() });
});

// Error handling
app.use((err, req, res, next) => {
  console.error('Express error:', err);
  res.status(500).json({ error: 'Internal server error' });
});

const PORT = process.env.PORT || 3000;
http.listen(PORT, () => {
  console.log(`
╔════════════════════════════════════════╗
║  Collaborative Canvas Server Running  ║
║  http://localhost:${PORT}                ║
║  Max Users: ${MAX_USERS}                       ║
║  Max Operations: ${MAX_OPERATIONS}               ║
╚════════════════════════════════════════╝
  `);
});

// Graceful shutdown
process.on('SIGTERM', () => {
  console.log('SIGTERM signal received: closing HTTP server');
  http.close(() => {
    console.log('HTTP server closed');
  });
});