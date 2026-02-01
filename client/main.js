/**
 * Main Application Entry Point
 * 
 * Initializes the collaborative drawing canvas application:
 * - Creates canvas and WebSocket instances
 * - Sets up UI controls and event handlers
 * - Configures keyboard shortcuts
 */

// Global instances
let canvas;  // DrawingCanvas instance
let ws;      // WebSocketClient instance

/**
 * Initialize application when DOM is ready
 */
document.addEventListener('DOMContentLoaded', () => {
  // Create drawing canvas instance
  canvas = new DrawingCanvas('canvas');
  
  // Create WebSocket client for real-time communication
  const cursorCanvas = document.getElementById('cursor-canvas');
  ws = new WebSocketClient(canvas, cursorCanvas);
  
  // Make WebSocket client globally accessible
  window.ws = ws;
  
  // Set up toolbar controls and event handlers
  setupToolbar();
});

/**
 * Set up toolbar controls and event handlers
 */
function setupToolbar() {
  // Get toolbar elements
  const brushBtn = document.getElementById('brush-btn');
  const eraserBtn = document.getElementById('eraser-btn');
  
  /**
   * TOOL SELECTION
   */
  
  // Brush tool button
  brushBtn.addEventListener('click', () => {
    canvas.setTool('brush');
    brushBtn.classList.add('active');
    eraserBtn.classList.remove('active');
  });
  
  // Eraser tool button
  eraserBtn.addEventListener('click', () => {
    canvas.setTool('eraser');
    eraserBtn.classList.add('active');
    brushBtn.classList.remove('active');
  });
  
  /**
   * COLOR PICKER
   */
  
  const colorPicker = document.getElementById('color-picker');
  colorPicker.addEventListener('input', (e) => {
    canvas.setColor(e.target.value);
  });
  
  /**
   * SIZE SLIDER
   */
  
  const sizeSlider = document.getElementById('size-slider');
  const sizeValue = document.getElementById('size-value');
  
  sizeSlider.addEventListener('input', (e) => {
    const size = e.target.value;
    canvas.setLineWidth(parseInt(size));
    sizeValue.textContent = size;
  });
  
  /**
   * ACTION BUTTONS
   */
  
  // Undo button
  document.getElementById('undo-btn').addEventListener('click', () => {
    ws.emitUndo();
  });
  
  // Redo button
  document.getElementById('redo-btn').addEventListener('click', () => {
    ws.emitRedo();
  });
  
  // Clear canvas button
  document.getElementById('clear-btn').addEventListener('click', () => {
    ws.emitClear();
  });
  
  /**
   * KEYBOARD SHORTCUTS
   */
  
  document.addEventListener('keydown', (e) => {
    // Ctrl+Z - Undo
    if (e.ctrlKey && e.key === 'z' && !e.shiftKey) {
      e.preventDefault();  // Prevent browser undo
      ws.emitUndo();
    }
    
    // Ctrl+Shift+Z - Redo
    if (e.ctrlKey && e.shiftKey && e.key === 'Z') {
      e.preventDefault();
      ws.emitRedo();
    }
    
    // Ctrl+Y - Redo (alternative)
    if (e.ctrlKey && e.key === 'y') {
      e.preventDefault();
      ws.emitRedo();
    }
  });
}