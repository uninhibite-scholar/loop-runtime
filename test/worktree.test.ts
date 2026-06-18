import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, writeFile, readdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { GitWorktreeManager, NoopWorktreeManager } from '../src/worktree.ts';

const exec = promisify(execFile);

async function tempRepo(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'loop-repo-'));
  await exec('git', ['init', '-q'], { cwd: dir });
  await exec('git', ['config', 'user.email', 't@t.dev'], { cwd: dir });
  await exec('git', ['config', 'user.name', 'test'], { cwd: dir });
  await writeFile(path.join(dir, 'a.txt'), 'hello\n');
  await exec('git', ['add', '-A'], { cwd: dir });
  await exec('git', ['commit', '-q', '-m', 'init'], { cwd: dir });
  return dir;
}

test('GitWorktreeManager creates an isolated checkout and discards it', async () => {
  const repo = await tempRepo();
  const mgr = new GitWorktreeManager(repo);
  assert.equal(await mgr.isAvailable(), true);

  const wt = await mgr.create('daily-triage');
  assert.match(wt.branch, /^loop\/daily-triage-/);
  // worktree dir is a real checkout containing the committed file
  const files = await readdir(wt.dir);
  assert.ok(files.includes('a.txt'));

  // branch is registered
  const { stdout } = await exec('git', ['worktree', 'list'], { cwd: repo });
  assert.ok(stdout.includes(wt.dir));

  await mgr.discard(wt);
  const after = await exec('git', ['worktree', 'list'], { cwd: repo });
  assert.ok(!after.stdout.includes(wt.dir), 'worktree removed after discard');
});

test('isAvailable is false outside a git repo', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'loop-nogit-'));
  const mgr = new GitWorktreeManager(dir);
  assert.equal(await mgr.isAvailable(), false);
});

test('NoopWorktreeManager runs in place', async () => {
  const mgr = new NoopWorktreeManager('/tmp/x');
  const wt = await mgr.create('p');
  assert.equal(wt.dir, '/tmp/x');
  await mgr.discard(wt); // no throw
});
