/**
 * DrawingCanvas Class
 * 
 * Handles all canvas drawing operations including:
 * - Mouse and touch event handling
 * - Path rendering with smooth curves
 * - Operation management (undo/redo)
 * - Canvas resizing
 * 
 * Built using native HTML5 Canvas API without external libraries
 */
class DrawingCanvas {
  /**
   * Initialize the drawing canvas
   * @param {string} canvasId - ID of the canvas HTML element
   */
  constructor(canvasId) {
    // Get canvas element from DOM
    this.canvas = document.getElementById(canvasId);
    if (!this.canvas) {
      throw new Error('Canvas element not found');
    }
    
    // Get 2D rendering context
    this.ctx = this.canvas.getContext('2d');
    if (!this.ctx) {
      throw new Error('Could not get canvas 2D context');
    }
    
    // Drawing state
    this.isDrawing = false;           // Whether user is currently drawing
    this.currentPath = [];            // Points in the current stroke being drawn
    this.tool = 'brush';              // Current tool: 'brush' or 'eraser'
    this.color = '#000000';           // Current brush color
    this.lineWidth = 5;               // Current stroke width
    this.operations = [];             // All drawing operations (for undo/redo)
    this.maxOperations = 1000;        // Maximum operations to keep in memory
    
    // Initialize canvas and event listeners
    this.setupCanvas();
    this.setupEventListeners();
  }

  /**
   * Set up canvas dimensions and rendering properties
   */
  setupCanvas() {
    try {
      const container = this.canvas.parentElement;
      if (!container) {
        console.error('Canvas container not found');
        return;
      }
      
      // Set canvas size to fill container
      this.canvas.width = container.clientWidth || 800;
      this.canvas.height = container.clientHeight || 600;
      
      // Configure line rendering properties for smooth drawing
      this.ctx.lineCap = 'round';     // Rounded line ends
      this.ctx.lineJoin = 'round';    // Rounded line joins
    } catch (error) {
      console.error('Error setting up canvas:', error);
    }
  }

  /**
   * Attach event listeners for mouse, touch, and window resize
   */
  setupEventListeners() {
    try {
      // Mouse events for desktop
      this.canvas.addEventListener('mousedown', this.startDrawing.bind(this));
      this.canvas.addEventListener('mousemove', this.draw.bind(this));
      this.canvas.addEventListener('mouseup', this.stopDrawing.bind(this));
      this.canvas.addEventListener('mouseout', this.stopDrawing.bind(this));
      
      // Touch events for mobile/tablet
      this.canvas.addEventListener('touchstart', this.handleTouch.bind(this));
      this.canvas.addEventListener('touchmove', this.handleTouch.bind(this));
      this.canvas.addEventListener('touchend', this.stopDrawing.bind(this));
      
      // Window resize to maintain canvas content
      window.addEventListener('resize', this.handleResize.bind(this));
    } catch (error) {
      console.error('Error setting up event listeners:', error);
    }
  }

  /**
   * Convert touch events to mouse events for unified handling
   * @param {TouchEvent} e - Touch event
   */
  handleTouch(e) {
    e.preventDefault(); // Prevent scrolling while drawing
    
    if (!e.touches || e.touches.length === 0) return;
    
    try {
      const touch = e.touches[0];
      
      // Create equivalent mouse event
      const mouseEvent = new MouseEvent(
        e.type === 'touchstart' ? 'mousedown' : 'mousemove',
        {
          clientX: touch.clientX,
          clientY: touch.clientY
        }
      );
      
      // Dispatch as mouse event
      this.canvas.dispatchEvent(mouseEvent);
    } catch (error) {
      console.error('Error handling touch:', error);
    }
  }

  /**
   * Handle window resize while preserving canvas content
   */
  handleResize() {
    try {
      const container = this.canvas.parentElement;
      if (!container) return;
      
      // Create temporary canvas to save current content
      const tempCanvas = document.createElement('canvas');
      tempCanvas.width = this.canvas.width;
      tempCanvas.height = this.canvas.height;
      const tempCtx = tempCanvas.getContext('2d');
      
      if (tempCtx) {
        // Copy current canvas to temporary canvas
        tempCtx.drawImage(this.canvas, 0, 0);
        
        // Resize main canvas
        this.canvas.width = container.clientWidth || 800;
        this.canvas.height = container.clientHeight || 600;
        
        // Restore content from temporary canvas
        this.ctx.drawImage(tempCanvas, 0, 0);
      }
    } catch (error) {
      console.error('Error handling resize:', error);
    }
  }

  /**
   * Get mouse position relative to canvas
   * @param {MouseEvent} e - Mouse event
   * @returns {{x: number, y: number}} - Canvas coordinates
   */
  getMousePos(e) {
    try {
      const rect = this.canvas.getBoundingClientRect();
      
      // Clamp coordinates to canvas bounds
      return {
        x: Math.max(0, Math.min(e.clientX - rect.left, this.canvas.width)),
        y: Math.max(0, Math.min(e.clientY - rect.top, this.canvas.height))
      };
    } catch (error) {
      console.error('Error getting mouse position:', error);
      return { x: 0, y: 0 };
    }
  }

  /**
   * Start drawing when mouse is pressed
   * @param {MouseEvent} e - Mouse event
   */
  startDrawing(e) {
    try {
      this.isDrawing = true;
      const pos = this.getMousePos(e);
      this.currentPath = [pos];
      
      // Draw a dot immediately for instant feedback
      this.ctx.beginPath();
      this.ctx.arc(pos.x, pos.y, this.lineWidth / 2, 0, Math.PI * 2);
      this.ctx.fillStyle = this.tool === 'eraser' ? '#FFFFFF' : this.color;
      this.ctx.fill();
    } catch (error) {
      console.error('Error starting drawing:', error);
      this.isDrawing = false;
    }
  }

  /**
   * Continue drawing as mouse moves
   * @param {MouseEvent} e - Mouse event
   */
  draw(e) {
    if (!this.isDrawing) return;
    
    try {
      const pos = this.getMousePos(e);
      
      // Prevent excessively long paths (memory protection)
      if (this.currentPath.length > 10000) {
        console.warn('Path too long, stopping');
        this.stopDrawing(e);
        return;
      }
      
      // Add point to current path
      this.currentPath.push(pos);
      
      // Draw locally for immediate visual feedback
      this.drawPath(this.currentPath, this.color, this.lineWidth, this.tool === 'eraser');
      
      // Emit cursor position to other users
      if (window.ws) {
        window.ws.emitCursorMove(pos);
      }
    } catch (error) {
      console.error('Error drawing:', error);
    }
  }

  /**
   * Stop drawing when mouse is released
   * @param {MouseEvent} e - Mouse event
   */
  stopDrawing(e) {
    if (!this.isDrawing) return;
    
    try {
      this.isDrawing = false;
      
      // Only send if we have points
      if (this.currentPath.length > 0) {
        // Package stroke data
        const strokeData = {
          points: this.currentPath,
          color: this.color,
          width: this.lineWidth,
          tool: this.tool
        };
        
        console.log('Stopping drawing, sending to server');
        
        // Send complete stroke to server
        if (window.ws) {
          window.ws.emitDraw(strokeData);
        }
        
        // Clear current path
        this.currentPath = [];
      }
    } catch (error) {
      console.error('Error stopping drawing:', error);
      this.isDrawing = false;
      this.currentPath = [];
    }
  }

  /**
   * Draw a path on the canvas using quadratic curves for smoothness
   * @param {Array<{x: number, y: number}>} points - Array of points in the path
   * @param {string} color - Stroke color
   * @param {number} width - Stroke width
   * @param {boolean} isEraser - Whether this is an eraser stroke
   */
  drawPath(points, color, width, isEraser = false) {
    if (!points || points.length < 1) return;
    
    try {
      // Set drawing style
      this.ctx.strokeStyle = isEraser ? '#FFFFFF' : color;
      this.ctx.lineWidth = Math.max(1, Math.min(width, 100)); // Clamp width
      
      // Use destination-out for erasing (removes pixels)
      this.ctx.globalCompositeOperation = isEraser ? 'destination-out' : 'source-over';
      
      // Begin path
      this.ctx.beginPath();
      this.ctx.moveTo(points[0].x, points[0].y);
      
      // Draw smooth curves through points using quadratic bezier curves
      for (let i = 1; i < points.length - 1; i++) {
        // Calculate midpoint between current and next point
        const xc = (points[i].x + points[i + 1].x) / 2;
        const yc = (points[i].y + points[i + 1].y) / 2;
        
        // Draw curve from current point to midpoint
        this.ctx.quadraticCurveTo(points[i].x, points[i].y, xc, yc);
      }
      
      // Draw final segment to last point
      if (points.length > 1) {
        const lastPoint = points[points.length - 1];
        this.ctx.lineTo(lastPoint.x, lastPoint.y);
      }
      
      // Render the path
      this.ctx.stroke();
      
      // Reset composite operation
      this.ctx.globalCompositeOperation = 'source-over';
    } catch (error) {
      console.error('Error drawing path:', error);
    }
  }

  /**
   * Draw a single operation (from operations array)
   * @param {Object} operation - Operation object with drawing data
   */
  drawOperation(operation) {
    try {
      if (!operation || !operation.data) {
        console.warn('Invalid operation:', operation);
        return;
      }
      
      const { points, color, width, tool } = operation.data;
      
      if (!points || !Array.isArray(points)) {
        console.warn('Invalid points in operation');
        return;
      }
      
      // Draw the operation
      this.drawPath(points, color, width, tool === 'eraser');
    } catch (error) {
      console.error('Error drawing operation:', error);
    }
  }

  /**
   * Redraw all non-undone operations
   * Used after undo/redo to refresh canvas state
   */
  redrawAll() {
    try {
      // Clear canvas
      this.clear();
      
      // Redraw all active operations
      let drawnCount = 0;
      this.operations.forEach(op => {
        if (!op.undone) {
          this.drawOperation(op);
          drawnCount++;
        }
      });
      
      console.log(`Redrawn ${drawnCount} operations out of ${this.operations.length} total`);
    } catch (error) {
      console.error('Error redrawing canvas:', error);
    }
  }

  /**
   * Clear the entire canvas
   */
  clear() {
    try {
      this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    } catch (error) {
      console.error('Error clearing canvas:', error);
    }
  }

  /**
   * Set the current drawing tool
   * @param {string} tool - 'brush' or 'eraser'
   */
  setTool(tool) {
    if (tool === 'brush' || tool === 'eraser') {
      this.tool = tool;
    } else {
      console.warn('Invalid tool:', tool);
    }
  }

  /**
   * Set the current brush color
   * @param {string} color - Hex color string (e.g., '#FF0000')
   */
  setColor(color) {
    // Validate hex color format
    if (typeof color === 'string' && color.match(/^#[0-9A-Fa-f]{6}$/)) {
      this.color = color;
    } else {
      console.warn('Invalid color:', color);
    }
  }

  /**
   * Set the current stroke width
   * @param {number} width - Width in pixels (1-100)
   */
  setLineWidth(width) {
    const parsedWidth = parseInt(width);
    if (!isNaN(parsedWidth) && parsedWidth >= 1 && parsedWidth <= 100) {
      this.lineWidth = parsedWidth;
    } else {
      console.warn('Invalid line width:', width);
    }
  }
}