// Manual check with a real agent client. Uses the Claude Code account on this machine.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { freePort } from '../lib/postgres.ts';
import { issueDemo } from './fixture.ts';
import { Handoff } from './handoff.ts';
import { startServer } from './server.ts';

const h = new Handoff();
const srv = await startServer(h, await freePort());
const task = issueDemo(h);
const dir = mkdtempSync(join(tmpdir(), 'qms-spike-agent-'));
const config = join(dir, 'mcp.json');
writeFileSync(config, JSON.stringify({ mcpServers: { qms: { type: 'http', url: srv.url, headers: { Authorization: `Bearer ${task.token}` } } } }), { mode: 0o600 });
const noProxy = [process.env.NO_PROXY ?? process.env.no_proxy, '127.0.0.1'].filter(Boolean).join(',');
const child = spawn('claude', ['-p', 'Complete the task assigned to you in the qms MCP server: read the task, read its context, then submit one proposal. Then stop.',
  '--mcp-config', config, '--strict-mcp-config', '--tools', '', '--allowedTools', 'mcp__qms__get_task,mcp__qms__get_context,mcp__qms__submit_proposal', '--max-turns', '12', '--output-format', 'json'],
  { cwd: dir, stdio: ['ignore', 'inherit', 'inherit'], env: { ...process.env, NO_PROXY: noProxy, no_proxy: noProxy } });
await new Promise((r) => child.on('exit', r));
await srv.close();
rmSync(dir, { recursive: true, force: true }); // It contains the task token.
const t = h.tasks.get(task.id)!;
console.log(JSON.stringify({ log: t.log, proposals: t.proposals }, null, 2));
process.exit(t.proposals.length === 1 ? 0 : 1);
