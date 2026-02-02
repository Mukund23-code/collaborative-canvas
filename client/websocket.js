/**
 * WebSocketClient Class
 * 
 * Manages WebSocket communication with the server including:
 * - Connection management and reconnection logic
 * - Sending/receiving drawing operations
 * - User cursor tracking
 * - Undo/redo synchronization
 * 
 * Uses Socket.io for reliable WebSocket communication
 */
class WebSocketClient {
  /**
   * Initialize WebSocket client
   * @param {DrawingCanvas} canvas - Canvas instance for drawing
   * @param {HTMLCanvasElement} cursorCanvas - Separate canvas for user cursors
   */
  constructor(canvas, cursorCanvas) {
    this.canvas = canvas;                   // Main drawing canvas
    this.cursorCanvas = cursorCanvas;       // Overlay canvas for cursors
    this.socket = null;                     // Socket.io instance
    this.userId = null;                     // This user's unique ID
    this.userColor = null;                  // This user's assigned color
    this.cursors = new Map();               // Map of userId -> cursor position
    this.throttleTimer = null;              // Timer for throttling cursor updates
    this.reconnectAttempts = 0;             // Current reconnection attempt count
    this.maxReconnectAttempts = 5;          // Maximum reconnection attempts
    
    // Initialize connection and cursor canvas
    this.connect();
    this.setupCursorCanvas();
  }

  /**
   * Establish WebSocket connection and set up event handlers
   */
  connect() {
    // Create Socket.io connection with reconnection settings
    const SOCKET_URL =
  window.location.hostname === "localhost"
    ? "http://localhost:3000"
    : "https://collaborative-canvas-8fl1.onrender.com";

this.socket = io(SOCKET_URL, {
  reconnection: true,
  reconnectionDelay: 1000,
  reconnectionDelayMax: 5000,
  reconnectionAttempts: this.maxReconnectAttempts
});
    /**
     * CONNECTION EVENTS
     */
    
    // Successfully connected to server
    this.socket.on('connect', () => {
      console.log('Connected to server');
      this.reconnectAttempts = 0;
      this.updateStatus('Connected', 'connected');
    });

    // Disconnected from server
    this.socket.on('disconnect', (reason) => {
      console.log('Disconnected from server:', reason);
      this.updateStatus('Disconnected - Reconnecting...', 'disconnected');
    });

    // Attempting to reconnect
    this.socket.on('reconnect_attempt', (attemptNumber) => {
      this.reconnectAttempts = attemptNumber;
      this.updateStatus(
        `Reconnecting... (${attemptNumber}/${this.maxReconnectAttempts})`,
        'disconnected'
      );
    });

    // All reconnection attempts failed
    this.socket.on('reconnect_failed', () => {
      this.updateStatus('Connection failed. Please refresh the page.', 'disconnected');
    });

    // Successfully reconnected
    this.socket.on('reconnect', (attemptNumber) => {
      console.log('Reconnected after', attemptNumber, 'attempts');
      this.updateStatus('Reconnected!', 'connected');
      
      // Return to normal status after 2 seconds
      setTimeout(() => {
        this.updateStatus('Connected', 'connected');
      }, 2000);
    });

    // Connection error occurred
    this.socket.on('connect_error', (error) => {
      console.error('Connection error:', error);
      this.updateStatus('Connection error', 'disconnected');
    });

    /**
     * APPLICATION EVENTS
     */
    
    // Initial data when connecting to server
    this.socket.on('init', (data) => {
      console.log('Initialized:', data);
      
      // Store user info
      this.userId = data.userId;
      this.userColor = data.color;
      
      // Clear canvas and load all operations from server
      this.canvas.operations = [];
      this.canvas.clear();
      
      // Add all operations to local array
      data.operations.forEach(op => {
        this.canvas.operations.push(op);
      });
      
      // Redraw all non-undone operations
      this.canvas.redrawAll();
      
      // Update user list in UI
      this.updateUsersList(data.users);
    });

    // New drawing operation received from server
    this.socket.on('draw', (operation) => {
      try {
        console.log('Received draw operation:', operation.id, 'from:', operation.userId);
        
        // Add to operations array
        this.canvas.operations.push(operation);
        
        // Draw it if not undone
        if (!operation.undone) {
          this.canvas.drawOperation(operation);
        }
      } catch (error) {
        console.error('Error drawing operation:', error);
      }
    });

    // Other user's cursor position
    this.socket.on('cursor-move', (data) => {
      // Store cursor position
      this.cursors.set(data.userId, {
        x: data.x,
        y: data.y,
        color: data.color || '#000000'
      });
      
      // Redraw all cursors
      this.drawCursors();
    });

    // User disconnected, remove their cursor
    this.socket.on('cursor-remove', (data) => {
      this.cursors.delete(data.userId);
      this.drawCursors();
    });

    // Updated list of connected users
    this.socket.on('users-update', (users) => {
      this.updateUsersList(users);
    });

    // Undo operation received
    this.socket.on('undo', (data) => {
      console.log('Received undo event for operation:', data.operationId);
      
      // Find the operation in local array
      const op = this.canvas.operations.find(o => o.id === data.operationId);
      if (op) {
        console.log('Found operation, marking as undone');
        op.undone = true;
        // Redraw canvas without undone operations
        this.canvas.redrawAll();
      } else {
        console.warn('Operation not found:', data.operationId);
        console.log('Available operations:', this.canvas.operations.map(o => o.id));
      }
    });

    // Redo operation received
    this.socket.on('redo', (data) => {
      console.log('Received redo event for operation:', data.operationId);
      
      // Find the operation in local array
      const op = this.canvas.operations.find(o => o.id === data.operationId);
      if (op) {
        console.log('Found operation, marking as active');
        op.undone = false;
        // Redraw canvas with restored operation
        this.canvas.redrawAll();
      } else {
        console.warn('Operation not found:', data.operationId);
      }
    });

    // Clear canvas command received
    this.socket.on('clear', () => {
      this.canvas.operations = [];
      this.canvas.clear();
    });
  }

  /**
   * Set up the cursor overlay canvas
   */
  setupCursorCanvas() {
    const container = this.cursorCanvas.parentElement;
    this.cursorCanvas.width = container.clientWidth;
    this.cursorCanvas.height = container.clientHeight;
    this.cursorCtx = this.cursorCanvas.getContext('2d');
    
    // Handle window resize
    window.addEventListener('resize', () => {
      this.cursorCanvas.width = container.clientWidth;
      this.cursorCanvas.height = container.clientHeight;
      this.drawCursors();
    });
  }

  /**
   * Draw all other users' cursors on the overlay canvas
   */
  drawCursors() {
    // Clear cursor canvas
    this.cursorCtx.clearRect(0, 0, this.cursorCanvas.width, this.cursorCanvas.height);
    
    // Draw each cursor
    this.cursors.forEach((cursor, userId) => {
      // Draw cursor circle
      this.cursorCtx.beginPath();
      this.cursorCtx.arc(cursor.x, cursor.y, 5, 0, Math.PI * 2);
      this.cursorCtx.fillStyle = cursor.color;
      this.cursorCtx.fill();
      
      // Draw white outline
      this.cursorCtx.strokeStyle = '#FFFFFF';
      this.cursorCtx.lineWidth = 2;
      this.cursorCtx.stroke();
      
      // Draw user ID label
      this.cursorCtx.fillStyle = '#333';
      this.cursorCtx.font = '10px sans-serif';
      this.cursorCtx.fillText(userId.substring(0, 6), cursor.x + 8, cursor.y - 8);
    });
  }

  /**
   * Send drawing data to server
   * @param {Object} data - Stroke data (points, color, width, tool)
   */
  emitDraw(data) {
    if (this.socket.connected) {
      console.log('Sending draw to server');
      this.socket.emit('draw', data);
    } else {
      console.warn('Cannot send draw - socket disconnected');
    }
  }

  /**
   * Send cursor position to server (throttled to 30fps)
   * @param {{x: number, y: number}} pos - Cursor position
   */
  emitCursorMove(pos) {
    if (!this.socket.connected) return;
    
    // Throttle to ~30fps (33ms intervals)
    if (!this.throttleTimer) {
      this.throttleTimer = setTimeout(() => {
        this.socket.emit('cursor-move', {
          x: pos.x,
          y: pos.y,
          color: this.userColor
        });
        this.throttleTimer = null;
      }, 33);
    }
  }

  /**
   * Request undo from server
   */
  emitUndo() {
    if (this.socket.connected) {
      console.log('Sending undo request');
      this.socket.emit('undo');
    }
  }

  /**
   * Request redo from server
   */
  emitRedo() {
    if (this.socket.connected) {
      console.log('Sending redo request');
      this.socket.emit('redo');
    }
  }

  /**
   * Request clear canvas from server (with confirmation)
   */
  emitClear() {
    if (!this.socket.connected) {
      alert('Not connected to server');
      return;
    }
    
    // Confirm before clearing everyone's canvas
    if (confirm('Clear the entire canvas for everyone?')) {
      this.socket.emit('clear');
    }
  }

  /**
   * Update the users list in the UI
   * @param {Array<{id: string, color: string}>} users - Array of connected users
   */
  updateUsersList(users) {
    const usersList = document.getElementById('users-list');
    const userCount = document.getElementById('user-count');
    
    // Update count
    userCount.textContent = users.length;
    
    // Update list
    usersList.innerHTML = users.map(user => `
      <div class="user-item">
        <div class="user-color" style="background-color: ${user.color}"></div>
        <span>${user.id === this.userId ? 'You' : user.id.substring(0, 8)}</span>
      </div>
    `).join('');
  }

  /**
   * Update connection status indicator
   * @param {string} message - Status message
   * @param {string} className - CSS class ('connected' or 'disconnected')
   */
  updateStatus(message, className) {
    const status = document.getElementById('status');
    status.textContent = message;
    status.className = `status ${className}`;
  }
}