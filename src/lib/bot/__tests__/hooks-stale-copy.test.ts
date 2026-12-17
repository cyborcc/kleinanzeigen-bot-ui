import { describe, it, expect, afterEach, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import yaml from 'js-yaml';

vi.mock('@/lib/stats/sync-flight', () => ({
  syncKaState: vi.fn(async () => ({ status: 'ok', ads: [] })),
}));
import { onJobCompleted } from '../hooks';
import { jobs } from '../jobs';
import type { Job } from '@/types/bot';

let root = '';

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
  jobs.clear();
  delete process.env.BOT_DIR;
});

function writeCopy(title: string, mtime: Date): string {
  const file = path.join(root, 'downloaded-ads', `ad_7_${title}`, 'ad_7.yaml');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, yaml.dump({ title, id: 7, category: '161/173' }));
  fs.utimesSync(file, mtime, mtime);
  return file;
}

describe('download of one ad after its title changed on Kleinanzeigen', () => {
  it('removes the copy with the old title even though it sorts first', async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'stale-copy-'));
    process.env.BOT_DIR = root;
    const started = new Date(Date.now() - 60_000);
    const old = writeCopy('Alt', new Date(Date.now() - 3_600_000));
    const fresh = writeCopy('Neuer Titel', new Date());
    const job: Job = {
      job_id: 'stale-1', command: 'download --ads=7', status: 'completed', started_at: started.toISOString(),
      finished_at: new Date().toISOString(), exit_code: 0, output: '', user_id: '', workspace: root,
    };
    jobs.set(job.job_id, job);

    await onJobCompleted(job.job_id, job.command, root);

    expect(fs.existsSync(path.dirname(old))).toBe(false);
    expect(fs.existsSync(fresh)).toBe(true);
    expect(job.output).toContain('Veraltete Kopie entfernt');
  });
});
