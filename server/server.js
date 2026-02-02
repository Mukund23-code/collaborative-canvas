/**
 * Collaborative Canvas Server
 * 
 * Real-time drawing server using Express and Socket.io
 * 
 * Features:
 * - WebSocket-based real-time communication
 * - Global operation history (undo/redo across all users)
 * - Rate limiting to prevent spam
 * - User management and color assignment
 * - Data validation for security
 * 
 * Architecture:
 * - Server is single source of truth
 * - All operations stored in memory
 * - Broadcasts to all connected clients
 */

const express = require('express');
const app = express();
const http = require('http').createServer(app);
const io = require("socket.io")(http, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"]
  }
});
const path = require('path');

// Serve static files from client directory
app.use(express.static(path.join(__dirname, '../client')));

/**
 * CONFIGURATION
 */
const MAX_OPERATIONS = 1000;              // Maximum operations to store
const MAX_USERS = 50;                     // Maximum concurrent users
const RATE_LIMIT_WINDOW = 1000;           // Rate limit window (1 second)
const MAX_EVENTS_PER_WINDOW = 100;        // Max events per window per user
const MAX_POINTS_PER_STROKE = 10000;      // Max points in a single stroke

/**
 * STATE MANAGEMENT
 */
const users = new Map();                  // Connected users: userId -> user object
const operations = [];                    // All drawing operations
let operationIdCounter = 0;               // Incremental operation ID
const rateLimits = new Map();             // Rate limiting: userId -> limit data

/**
 * Get random color for new user
 * @returns {string} Hex color string
 */
function getRandomColor() {
  const colors = [
    '#FF6B6B', '#4ECDC4', '#45B7D1', '#FFA07A', 
    '#98D8C8', '#F7DC6F', '#BB8FCE', '#85C1E2',
    '#F8B500', '#E74C3C', '#3498DB', '#2ECC71',
    '#9B59B6', '#1ABC9C', '#E67E22', '#95A5A6'
  ];
  return colors[Math.floor(Math.random() * colors.length)];
}

/**
 * Check if user is within rate limit
 * @param {string} userId - User ID to check
 * @returns {boolean} True if within limit
 */
function checkRateLimit(userId) {
  const now = Date.now();
  
  // First event from this user
  if (!rateLimits.has(userId)) {
    rateLimits.set(userId, { 
      count: 1, 
      resetTime: now + RATE_LIMIT_WINDOW 
    });
    return true;
  }
  
  const limit = rateLimits.get(userId);
  
  // Reset window if expired
  if (now > limit.resetTime) {
    limit.count = 1;
    limit.resetTime = now + RATE_LIMIT_WINDOW;
    return true;
  }
  
  // Check if over limit
  if (limit.count >= MAX_EVENTS_PER_WINDOW) {
    return false;
  }
  
  // Increment count
  limit.count++;
  return true;
}

/**
 * Validate drawing data from client
 * @param {Object} data - Drawing data to validate
 * @returns {boolean} True if valid
 */
function validateDrawData(data) {
  // Check data exists
  if (!data) return false;
  
  // Validate points array
  if (!data.points || !Array.isArray(data.points)) return false;
  if (data.points.length === 0) return false;
  if (data.points.length > MAX_POINTS_PER_STROKE) return false;
  
  // Validate each point
  for (const point of data.points) {
    // Check point has x and y
    if (typeof point.x !== 'number' || typeof point.y !== 'number') return false;
    
    // Check for NaN
    if (isNaN(point.x) || isNaN(point.y)) return false;
    
    // Bounds check (reasonable canvas size)
    if (point.x < 0 || point.y < 0 || point.x > 10000 || point.y > 10000) {
      return false;
    }
  }
  
  // Validate width if present
  if (data.width && (typeof data.width !== 'number' || data.width < 1 || data.width > 100)) {
    return false;
  }
  
  // Validate color if present
  if (data.color && typeof data.color !== 'string') return false;
  
  // Validate tool if present
  if (data.tool && !['brush', 'eraser'].includes(data.tool)) return false;
  
  return true;
}

/**
 * Clean up old rate limit entries (run periodically)
 */
setInterval(() => {
  const now = Date.now();
  for (const [userId, limit] of rateLimits.entries()) {
    // Remove if older than 1 minute
    if (now > limit.resetTime + 60000) {
      rateLimits.delete(userId);
    }
  }
}, 60000); // Run every minute

/**
 * SOCKET.IO CONNECTION HANDLER
 */
io.on('connection', (socket) => {
  console.log('User connected:', socket.id);
  
  try {
    /**
     * CHECK SERVER CAPACITY
     */
    if (users.size >= MAX_USERS) {
      console.log('Server full, rejecting connection:', socket.id);
      socket.emit('error', { message: 'Server is full. Please try again later.' });
      socket.disconnect();
      return;
    }
    
    /**
     * INITIALIZE USER
     */
    const userColor = getRandomColor();
    users.set(socket.id, {
      id: socket.id,
      color: userColor,
      connectedAt: Date.now()
    });

    // Send initial state to new user
    socket.emit('init', {
      userId: socket.id,
      color: userColor,
      operations: operations,              // All existing operations
      users: Array.from(users.values())    // All connected users
    });

    // Notify all users about new user
    io.emit('users-update', Array.from(users.values()));

    /**
     * HANDLE DRAWING EVENTS
     */
    socket.on('draw', (data) => {
      try {
        // Check rate limit
        if (!checkRateLimit(socket.id)) {
          console.warn('Rate limit exceeded for user:', socket.id);
          socket.emit('error', { message: 'Rate limit exceeded. Please slow down.' });
          return;
        }
        
        // Validate drawing data
        if (!validateDrawData(data)) {
          console.error('Invalid draw data from:', socket.id);
          socket.emit('error', { message: 'Invalid drawing data' });
          return;
        }
        
        // Create operation object
        const operation = {
          id: operationIdCounter++,         // Unique ID
          userId: socket.id,                // Who drew it
          type: 'stroke',                   // Operation type
          data: data,                       // Drawing data
          timestamp: Date.now(),            // When it was created
          undone: false                     // Undo state
        };
        
        // Add to operations array
        operations.push(operation);
        
        // Enforce operation limit
        if (operations.length > MAX_OPERATIONS) {
          const removed = operations.shift();
          operationIdCounter = operations[0].id; // Reset counter to first operation
          console.log('Removed old operation:', removed.id);
        }
        
        // CRITICAL: Broadcast to ALL users (including sender)
        // This ensures sender has operation ID for undo/redo
        io.emit('draw', operation);
      } catch (error) {
        console.error('Error handling draw event:', error);
        socket.emit('error', { message: 'Error processing draw' });
      }
    });

    /**
     * HANDLE CURSOR MOVEMENT
     */
    socket.on('cursor-move', (data) => {
      try {
        // Check rate limit
        if (!checkRateLimit(socket.id)) return;
        
        // Validate cursor data
        if (!data || typeof data.x !== 'number' || typeof data.y !== 'number') {
          return;
        }
        
        // Broadcast to other users only (not sender)
        socket.broadcast.emit('cursor-move', {
          userId: socket.id,
          x: data.x,
          y: data.y,
          color: data.color || '#000000'
        });
      } catch (error) {
        console.error('Error handling cursor-move:', error);
      }
    });

    /**
     * HANDLE UNDO
     */
    socket.on('undo', () => {
      try {
        let found = false;
        
        // Find last non-undone operation (iterate backwards)
        for (let i = operations.length - 1; i >= 0; i--) {
          if (!operations[i].undone) {
            // Mark as undone
            operations[i].undone = true;
            
            // Broadcast to ALL users
            io.emit('undo', { operationId: operations[i].id });
            console.log('Undo operation:', operations[i].id);
            found = true;
            break;
          }
        }
        
        if (!found) {
          console.log('Nothing to undo');
        }
      } catch (error) {
        console.error('Error handling undo:', error);
        socket.emit('error', { message: 'Error processing undo' });
      }
    });

    /**
     * HANDLE REDO
     */
    socket.on('redo', () => {
      try {
        let found = false;
        
        // Find last undone operation (iterate backwards)
        for (let i = operations.length - 1; i >= 0; i--) {
          if (operations[i].undone) {
            // Mark as not undone
            operations[i].undone = false;
            
            // Broadcast to ALL users
            io.emit('redo', { operationId: operations[i].id });
            console.log('Redo operation:', operations[i].id);
            found = true;
            break;
          }
        }
        
        if (!found) {
          console.log('Nothing to redo');
        }
      } catch (error) {
        console.error('Error handling redo:', error);
        socket.emit('error', { message: 'Error processing redo' });
      }
    });

    /**
     * HANDLE CLEAR CANVAS
     */
    socket.on('clear', () => {
      try {
        // Clear all operations
        operations.length = 0;
        operationIdCounter = 0;
        
        // Broadcast to all users
        io.emit('clear');
        console.log('Canvas cleared by:', socket.id);
      } catch (error) {
        console.error('Error handling clear:', error);
        socket.emit('error', { message: 'Error clearing canvas' });
      }
    });

    /**
     * HANDLE PING (for latency measurement)
     */
    socket.on('ping', (data, callback) => {
      try {
        if (callback) callback();
      } catch (error) {
        console.error('Error handling ping:', error);
      }
    });

    /**
     * HANDLE DISCONNECT
     */
    socket.on('disconnect', (reason) => {
      try {
        console.log('User disconnected:', socket.id, 'Reason:', reason);
        
        // Remove user
        users.delete(socket.id);
        rateLimits.delete(socket.id);
        
        // Notify all users
        io.emit('users-update', Array.from(users.values()));
        io.emit('cursor-remove', { userId: socket.id });
      } catch (error) {
        console.error('Error handling disconnect:', error);
      }
    });

    /**
     * HANDLE SOCKET ERRORS
     */
    socket.on('error', (error) => {
      console.error('Socket error for', socket.id, ':', error);
    });
    
  } catch (error) {
    console.error('Error in connection handler:', error);
    socket.disconnect();
  }
});

/**
 * HTTP ENDPOINTS
 */

// Server stats endpoint
app.get('/stats', (req, res) => {
  try {
    res.json({
      connectedUsers: users.size,
      totalOperations: operations.length,
      undoneOperations: operations.filter(op => op.undone).length,
      serverUptime: process.uptime(),
      memoryUsage: process.memoryUsage()
    });
  } catch (error) {
    console.error('Error getting stats:', error);
    res.status(500).json({ error: 'Error getting stats' });
  }
});

// Health check endpoint
app.get('/health', (req, res) => {
  try {
    res.json({ status: 'ok', timestamp: Date.now() });
  } catch (error) {
    console.error('Error in health check:', error);
    res.status(500).json({ status: 'error' });
  }
});

/**
 * ERROR HANDLERS
 */

// Express error handler
app.use((err, req, res, next) => {
  console.error('Express error:', err);
  res.status(500).json({ error: 'Internal server error' });
});

// Uncaught exception handler
process.on('uncaughtException', (error) => {
  console.error('Uncaught Exception:', error);
});

// Unhandled rejection handler
process.on('unhandledRejection', (reason, promise) => {
  console.error('Unhandled Rejection at:', promise, 'reason:', reason);
});

/**
 * START SERVER
 */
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
}).on('error', (error) => {
  console.error('Server error:', error);
  process.exit(1);
});

/**
 * GRACEFUL SHUTDOWN HANDLERS
 */

// Handle SIGTERM (e.g., Heroku shutdown)
process.on('SIGTERM', () => {
  console.log('SIGTERM signal received: closing HTTP server');
  http.close(() => {
    console.log('HTTP server closed');
    process.exit(0);
  });
});

// Handle SIGINT (Ctrl+C)
process.on('SIGINT', () => {
  console.log('SIGINT signal received: closing HTTP server');
  http.close(() => {
    console.log('HTTP server closed');
    process.exit(0);
  });
});