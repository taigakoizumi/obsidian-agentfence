import type { DiffLine } from "../types";

export interface DiffResult {
  addedLines: number;
  removedLines: number;
  hasChanges: boolean;
  preview: DiffLine[];
}

const MAX_LCS_LINES = 800;

/**
 * Computes a concise line-based diff between two strings.
 * Uses LCS for typical notes and falls back to a fast line-by-line scan for very large files.
 */
export function computeLineDiff(
  before: string,
  after: string,
  contextLines = 2,
  maxPreviewLines = 120
): DiffResult {
  if (before === after) {
    return {
      addedLines: 0,
      removedLines: 0,
      hasChanges: false,
      preview: [],
    };
  }

  const oldLines = before.length === 0 ? [] : before.split(/\r?\n/);
  const newLines = after.length === 0 ? [] : after.split(/\r?\n/);

  const rawDiff =
    oldLines.length <= MAX_LCS_LINES && newLines.length <= MAX_LCS_LINES
      ? computeLcsDiff(oldLines, newLines)
      : computeFallbackDiff(oldLines, newLines);

  let addedLines = 0;
  let removedLines = 0;
  for (const line of rawDiff) {
    if (line.type === "added") addedLines++;
    else if (line.type === "removed") removedLines++;
  }

  const preview = compactDiffContext(rawDiff, contextLines, maxPreviewLines);

  return {
    addedLines,
    removedLines,
    hasChanges: addedLines > 0 || removedLines > 0,
    preview,
  };
}

function computeLcsDiff(oldLines: string[], newLines: string[]): DiffLine[] {
  const m = oldLines.length;
  const n = newLines.length;

  // Build DP table using flat Int32Array for low memory overhead
  const width = n + 1;
  const dp = new Int32Array((m + 1) * width);

  for (let i = m - 1; i >= 0; i--) {
    const rowOffset = i * width;
    const nextRowOffset = (i + 1) * width;
    for (let j = n - 1; j >= 0; j--) {
      if (oldLines[i] === newLines[j]) {
        dp[rowOffset + j] = dp[nextRowOffset + j + 1] + 1;
      } else {
        const down = dp[nextRowOffset + j];
        const right = dp[rowOffset + j + 1];
        dp[rowOffset + j] = down >= right ? down : right;
      }
    }
  }

  const result: DiffLine[] = [];
  let i = 0;
  let j = 0;

  while (i < m && j < n) {
    if (oldLines[i] === newLines[j]) {
      result.push({
        type: "context",
        text: oldLines[i],
        oldLineNumber: i + 1,
        newLineNumber: j + 1,
      });
      i++;
      j++;
    } else if (dp[(i + 1) * width + j] >= dp[i * width + j + 1]) {
      result.push({
        type: "removed",
        text: oldLines[i],
        oldLineNumber: i + 1,
      });
      i++;
    } else {
      result.push({
        type: "added",
        text: newLines[j],
        newLineNumber: j + 1,
      });
      j++;
    }
  }

  while (i < m) {
    result.push({
      type: "removed",
      text: oldLines[i],
      oldLineNumber: i + 1,
    });
    i++;
  }

  while (j < n) {
    result.push({
      type: "added",
      text: newLines[j],
      newLineNumber: j + 1,
    });
    j++;
  }

  return result;
}

function computeFallbackDiff(oldLines: string[], newLines: string[]): DiffLine[] {
  const result: DiffLine[] = [];
  const maxLen = Math.max(oldLines.length, newLines.length);

  for (let i = 0; i < maxLen; i++) {
    const oldText = oldLines[i];
    const newText = newLines[i];
    if (oldText === newText && oldText !== undefined) {
      result.push({
        type: "context",
        text: oldText,
        oldLineNumber: i + 1,
        newLineNumber: i + 1,
      });
    } else {
      if (oldText !== undefined) {
        result.push({
          type: "removed",
          text: oldText,
          oldLineNumber: i + 1,
        });
      }
      if (newText !== undefined) {
        result.push({
          type: "added",
          text: newText,
          newLineNumber: i + 1,
        });
      }
    }
  }

  return result;
}

function compactDiffContext(
  lines: DiffLine[],
  contextLines: number,
  maxPreviewLines: number
): DiffLine[] {
  const keep = new Array<boolean>(lines.length).fill(false);

  for (let i = 0; i < lines.length; i++) {
    if (lines[i].type !== "context") {
      const start = Math.max(0, i - contextLines);
      const end = Math.min(lines.length - 1, i + contextLines);
      for (let k = start; k <= end; k++) {
        keep[k] = true;
      }
    }
  }

  const output: DiffLine[] = [];
  let previousKept = true;

  for (let i = 0; i < lines.length; i++) {
    if (keep[i]) {
      if (!previousKept && output.length > 0) {
        output.push({ type: "context", text: "..." });
      }
      output.push(lines[i]);
      previousKept = true;
      if (output.length >= maxPreviewLines) {
        break;
      }
    } else {
      previousKept = false;
    }
  }

  return output;
}
