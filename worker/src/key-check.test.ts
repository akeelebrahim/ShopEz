import { describe, expect, it } from 'vitest';
import { describeKey, judgeKey, projectRefFromUrl } from './key-check.ts';

/** A JWT-shaped string with a chosen payload. Fabricated: not a real key. */
function fakeJwt(payload: Record<string, unknown>): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(payload)}.not-a-real-signature`;
}

const URL_A = 'https://abcdefghij.supabase.co';

describe('describeKey', () => {
  it('reads a service-role key', () => {
    expect(describeKey(fakeJwt({ role: 'service_role', ref: 'abcdefghij' }))).toEqual({
      kind: 'service_role',
      projectRef: 'abcdefghij',
    });
  });

  it('tells the anon key apart, though both start "eyJ"', () => {
    const anon = fakeJwt({ role: 'anon', ref: 'abcdefghij' });
    const service = fakeJwt({ role: 'service_role', ref: 'abcdefghij' });
    expect(anon.startsWith('eyJ')).toBe(true);
    expect(service.startsWith('eyJ')).toBe(true);
    expect(describeKey(anon).kind).toBe('anon');
    expect(describeKey(service).kind).toBe('service_role');
  });

  it('recognises the newer opaque formats without trying to decode them', () => {
    expect(describeKey('sb_secret_whatever').kind).toBe('opaque-secret');
    expect(describeKey('sb_publishable_whatever').kind).toBe('opaque-publishable');
  });

  it('does not throw on garbage, a truncated key, or a stray newline', () => {
    expect(describeKey('').kind).toBe('unrecognised');
    expect(describeKey('eyJhbGciOi').kind).toBe('unrecognised');
    expect(describeKey('a.b.c').kind).toBe('unrecognised');
    expect(describeKey(`${fakeJwt({ role: 'service_role' })}\n`).kind).toBe('service_role');
  });

  it('never echoes the key', () => {
    const key = fakeJwt({ role: 'service_role', ref: 'abcdefghij' });
    expect(JSON.stringify(describeKey(key))).not.toContain(key.split('.')[2]);
  });
});

describe('judgeKey', () => {
  it('accepts a service-role key for the matching project', () => {
    const v = judgeKey(fakeJwt({ role: 'service_role', ref: 'abcdefghij' }), URL_A);
    expect(v.fatal).toBeNull();
    expect(v.summary).toContain('service_role');
  });

  it('stops with a clear message when the anon key was pasted', () => {
    const v = judgeKey(fakeJwt({ role: 'anon', ref: 'abcdefghij' }), URL_A);
    expect(v.fatal).toMatch(/ANON key/);
    expect(v.fatal).toMatch(/service_role/);
  });

  it('stops when the key belongs to a different project than the URL', () => {
    const v = judgeKey(fakeJwt({ role: 'service_role', ref: 'zzzzzzzzzz' }), URL_A);
    expect(v.fatal).toMatch(/same project/);
  });

  it('stops on a publishable key and on an unreadable one', () => {
    expect(judgeKey('sb_publishable_x', URL_A).fatal).toMatch(/PUBLISHABLE/);
    expect(judgeKey('garbage', URL_A).fatal).toMatch(/not a Supabase key/);
  });

  it('lets the newer secret format through, since the database decides', () => {
    expect(judgeKey('sb_secret_x', URL_A).fatal).toBeNull();
  });

  it('does not reject a key with no project ref', () => {
    expect(judgeKey(fakeJwt({ role: 'service_role' }), URL_A).fatal).toBeNull();
  });
});

describe('projectRefFromUrl', () => {
  it('reads the ref from a project URL and nothing else', () => {
    expect(projectRefFromUrl(URL_A)).toBe('abcdefghij');
    expect(projectRefFromUrl('https://example.com')).toBeNull();
    expect(projectRefFromUrl('not a url')).toBeNull();
  });
});
