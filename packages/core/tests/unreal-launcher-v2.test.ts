// Epic's new launcher keeps installs in installations.jsonl (12 Dec 2026).
import { describe, it, expect } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { launcherV2Engines } from '../src/mcp/unreal-local.js';

describe('launcherV2Engines', () => {
  it('takes the last record per install, engines only, folder still there', () => {
    const root = mkdtempSync(join(tmpdir(), 'eglv2-'));
    try {
      const ue59 = join(root, 'UE_5.9'); mkdirSync(join(ue59, 'Engine'), { recursive: true });
      const ue58 = join(root, 'UE_5.8'); mkdirSync(join(ue58, 'Engine'), { recursive: true });
      const gone = join(root, 'UE_5.4');
      const file = join(root, 'installations.jsonl');
      const lines = [
        { version: 1, writtenAt: '2026-12-12T01:12:07Z', entries: 0 },
        { installationId: 'A', complete: false, dir: ue59, artifactId: 'UE_5.9' },
        { installationId: 'B', complete: true, dir: ue58, artifactId: 'UE_5.8' },
        { installationId: 'C', complete: true, dir: ue58, artifactId: 'QuixelBridge_5.8' },
        { installationId: 'D', complete: true, dir: gone, artifactId: 'UE_5.4' },
        { installationId: 'A', complete: true, dir: ue59, artifactId: 'UE_5.9' },
        { installationId: 'B', complete: false, dir: ue58, artifactId: 'UE_5.8' },
      ];
      writeFileSync(file, '\uFEFF' + lines.map((l) => JSON.stringify(l)).join('\r\n') + '\r\n{"half');
      expect(launcherV2Engines(file)).toEqual(['5.9']);
      expect(launcherV2Engines(join(root, 'missing.jsonl'))).toEqual([]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
