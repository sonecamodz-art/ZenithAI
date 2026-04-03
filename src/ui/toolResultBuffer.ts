// src/ui/toolResultBuffer.ts
// Circular buffer of full tool results for the /expand command.
// Stores the last N tool results so the user can view suppressed content
// after it has been truncated in the terminal output.

interface StoredResult {
  toolName: string;
  success: boolean;
  fullContent: string;
  timestamp: Date;
}

class ToolResultBuffer {
  private buffer: StoredResult[] = [];
  private readonly maxSize = 10;

  store(toolName: string, success: boolean, content: string): void {
    this.buffer.push({ toolName, success, fullContent: content, timestamp: new Date() });
    if (this.buffer.length > this.maxSize) this.buffer.shift();
  }

  // n=1 → most recent, n=2 → second most recent, etc.
  getByIndex(n: number): StoredResult | undefined {
    return this.buffer[this.buffer.length - n];
  }

  list(): StoredResult[] {
    return [...this.buffer];
  }

  clear(): void {
    this.buffer = [];
  }

  get size(): number {
    return this.buffer.length;
  }
}

// Singleton — shared across queryEngine and index
export const toolResultBuffer = new ToolResultBuffer();
