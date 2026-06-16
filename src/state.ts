// Durable spine: reads/writes STATE.md and appends to loop-run-log.md.
// The loop's memory lives outside any single conversation — this module owns it.

import { appendFile, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { TickResult } from './types.ts';

export interface StateWriter {
  writeState(summary: string): Promise<void>;
  appendRunLog(entry: TickResult): Promise<void>;
}

export class FileStateWriter implements StateWriter {
  private readonly cwd: string;
  private readonly stateFile: string;
  private readonly now: () => Date;
  constructor(cwd: string, stateFile: string, now: () => Date = () => new Date()) {
    this.cwd = cwd;
    this.stateFile = stateFile;
    this.now = now;
  }

  async writeState(summary: string): Promise<void> {
    const ts = this.now().toISOString();
    const body = `# Loop State\n\n- Last run: ${ts}\n\n${summary}\n`;
    await writeFile(path.join(this.cwd, this.stateFile), body, 'utf8');
  }

  async appendRunLog(entry: TickResult): Promise<void> {
    const ts = this.now().toISOString();
    const line =
      `| ${ts} | ${entry.pattern} | ${entry.decision}` +
      `${entry.verdict ? ` (${entry.verdict})` : ''} | ${entry.tokensSpent} | ${entry.notes.join('; ')} |\n`;
    const logPath = path.join(this.cwd, 'loop-run-log.md');
    let header = '';
    try {
      await readFile(logPath, 'utf8');
    } catch {
      header = '# Loop Run Log\n\n| Time | Pattern | Decision | Tokens | Notes |\n|---|---|---|---|---|\n';
    }
    await appendFile(logPath, header + line, 'utf8');
  }
}

/** In-memory writer for tests and --dry-run. */
export class MemoryStateWriter implements StateWriter {
  state = '';
  runLog: TickResult[] = [];
  async writeState(summary: string): Promise<void> {
    this.state = summary;
  }
  async appendRunLog(entry: TickResult): Promise<void> {
    this.runLog.push(entry);
  }
}
