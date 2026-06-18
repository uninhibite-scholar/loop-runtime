// Git worktree isolation. Every unattended code-change attempt runs in its own
// throwaway worktree on a dedicated branch, so a rejected fix never touches the
// user's working tree. Discard on verifier REJECT or human escalation.
//
// Uses git via child_process — no dependency. All methods are no-throw-friendly:
// callers get structured results, not surprise exceptions mid-loop.

import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const exec = promisify(execFile);

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await exec('git', args, { cwd, encoding: 'utf8' });
  return stdout.trim();
}

export interface Worktree {
  /** Absolute path to the isolated working directory. */
  dir: string;
  /** Branch name created for this attempt. */
  branch: string;
}

export interface WorktreeManager {
  isAvailable(): Promise<boolean>;
  create(label: string): Promise<Worktree>;
  discard(wt: Worktree): Promise<void>;
}

/** Real git-backed worktree manager. */
export class GitWorktreeManager implements WorktreeManager {
  private readonly repoRoot: string;
  constructor(repoRoot: string) {
    this.repoRoot = repoRoot;
  }

  async isAvailable(): Promise<boolean> {
    try {
      await git(this.repoRoot, ['rev-parse', '--is-inside-work-tree']);
      return true;
    } catch {
      return false;
    }
  }

  async create(label: string): Promise<Worktree> {
    const safe = label.replace(/[^a-z0-9-]/gi, '-').slice(0, 32);
    const branch = `loop/${safe}-${Date.now().toString(36)}`;
    const base = await mkdtemp(path.join(os.tmpdir(), 'loop-wt-'));
    const dir = path.join(base, 'wt');
    // Branch off HEAD into an isolated checkout.
    await git(this.repoRoot, ['worktree', 'add', '-b', branch, dir, 'HEAD']);
    return { dir, branch };
  }

  async discard(wt: Worktree): Promise<void> {
    // Best-effort cleanup; never throw from teardown.
    try {
      await git(this.repoRoot, ['worktree', 'remove', '--force', wt.dir]);
    } catch {
      try {
        await rm(path.dirname(wt.dir), { recursive: true, force: true });
        await git(this.repoRoot, ['worktree', 'prune']);
      } catch {
        /* give up quietly */
      }
    }
    try {
      await git(this.repoRoot, ['branch', '-D', wt.branch]);
    } catch {
      /* branch may not exist if create failed midway */
    }
  }
}

/** No-op manager for --dry-run and environments without git. */
export class NoopWorktreeManager implements WorktreeManager {
  private readonly cwd: string;
  constructor(cwd: string) {
    this.cwd = cwd;
  }
  async isAvailable(): Promise<boolean> {
    return true;
  }
  async create(label: string): Promise<Worktree> {
    return { dir: this.cwd, branch: `(in-place:${label})` };
  }
  async discard(): Promise<void> {
    /* nothing to clean up */
  }
}
