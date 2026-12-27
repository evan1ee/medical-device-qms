import type { AddressInfo } from 'node:net';
import { CreateBucketCommand } from '@aws-sdk/client-s3';
import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, inject, test } from 'vitest';
import { firstSetup } from '@qms/access';
import { S3FileStore } from '@qms/kernel';
import { startObjectStore, testDatabase, testScanner } from '@qms/testing';
import { createApp, Services } from '../src/index.ts';

// Needs Versity S3 Gateway; CI always runs this. Set VERSITYGW to its path.
describe.skipIf(!process.env.VERSITYGW && !process.env.CI)('evidence files over HTTP and S3', () => {
  let db: Awaited<ReturnType<typeof testDatabase>>, app: INestApplication, base: string, token: string, storage: Awaited<ReturnType<typeof startObjectStore>>;
  beforeAll(async () => {
    [db, storage] = await Promise.all([testDatabase(inject('postgresUrl')), startObjectStore()]);
    await storage.s3.send(new CreateBucketCommand({ Bucket: 'evidence' }));
    const services = new Services(db.app, new S3FileStore(storage.s3, 'evidence'), testScanner());
    await firstSetup(services.uow, services.approvers, { appointmentRecord: 'APPOINTMENT-1', testInstallation: true, users: [
      { username: 'eng', fullName: 'Eva Engineer', temporaryPassword: 'temporary-password', systemAdministrator: true, workRoles: ['contributor' as const, 'tester' as const], functions: [{ approvalFunction: 'engineering', capacity: 'approver' }, { approvalFunction: 'risk', capacity: 'approver' }] },
      { username: 'qual', fullName: 'Quinn Quality', temporaryPassword: 'temporary-password', workRoles: ['contributor' as const, 'tester' as const], functions: [{ approvalFunction: 'quality', capacity: 'approver' }] },
    ] });
    app = await createApp(services, false);
    await app.listen(0, '127.0.0.1');
    base = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}/`;
    const json = (path: string, body: unknown) => fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    await json('change-password', { username: 'eng', currentPassword: 'temporary-password', newPassword: 'eng-own-password' });
    token = ((await (await json('sign-in', { username: 'eng', password: 'eng-own-password' })).json()) as { token: string }).token;
  });
  afterAll(async () => { await app?.close(); await db?.close(); await storage?.stop(); });

  const upload = (bytes: Uint8Array<ArrayBuffer>, fields: Record<string, string>) => {
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) form.append(k, v);
    form.append('file', new Blob([bytes], { type: 'text/html' }), 'ignored.html');
    return fetch(`${base}evidence-files`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: form });
  };
  const details = { name: 'Prüfbericht (1).html', description: 'Test report', origin: 'Laboratory' };

  test('a file comes back unchanged and is always a download', async () => {
    const r = await upload(new TextEncoder().encode('<script>1</script>'), details);
    expect(r.status).toBe(201);
    const { id } = (await r.json()) as { id: string };
    const back = await fetch(`${base}evidence-files/${id}/content`, { headers: { authorization: `Bearer ${token}` } });
    expect(await back.text()).toBe('<script>1</script>');
    expect(back.headers.get('content-type')).toContain('application/octet-stream');
    expect(back.headers.get('x-content-type-options')).toBe('nosniff');
    expect(back.headers.get('content-disposition')).toBe("attachment; filename*=UTF-8''Pr%C3%BCfbericht%20%281%29.html");
    expect((await fetch(`${base}evidence-files/${id}/content`)).status).toBe(401);
  });
  test('files that are too large or without an origin are refused', async () => {
    expect((await upload(new Uint8Array(25 * 1024 * 1024 + 1), details)).status).toBe(413);
    expect((await upload(new Uint8Array(25 * 1024 * 1024 + 1), { ...details, kind: 'cad' })).status).toBe(201);
    expect((await upload(new Uint8Array(100 * 1024 * 1024 + 1), { ...details, kind: 'cad' })).status).toBe(413);
    expect((await upload(new Uint8Array(1), { name: 'a', description: 'b' })).status).toBe(400);
  });
});
