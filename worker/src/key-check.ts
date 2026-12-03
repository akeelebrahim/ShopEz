// ===========================================
// What kind of Supabase key is this?
// ===========================================
//
// The anon key and the service-role key look identical to a person: both are
// long strings starting "eyJ". Pasting the anon key into the service-role
// secret is an easy mistake, and its only symptom is a database refusal that
// reads like a bug in the database ("Only the server may reclaim jobs").
//
// A Supabase JWT key carries its role in its payload, which is only
// base64-encoded, not secret. So the worker can read its own key's role and
// say so before it calls anything.
//
// This NEVER returns or logs the key. It reports the role, the project ref
// the key was issued for (public: it is the subdomain of the project URL),
// and nothing else. The signature is not verified: the worker is only asking
// what the key claims to be, and the database is the one that decides.

export type KeyKind =
  | { kind: 'service_role'; projectRef: string | null }
  | { kind: 'anon'; projectRef: string | null }
  | { kind: 'other-role'; role: string; projectRef: string | null }
  /** The newer sb_secret_ / sb_publishable_ format: opaque, not a JWT. */
  | { kind: 'opaque-secret' }
  | { kind: 'opaque-publishable' }
  | { kind: 'unrecognised' };

function decodePayload(token: string): Record<string, unknown> | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const json = Buffer.from(parts[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
    const value: unknown = JSON.parse(json);
    return value !== null && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export function describeKey(key: string): KeyKind {
  const trimmed = key.trim();
  if (trimmed.startsWith('sb_secret_')) return { kind: 'opaque-secret' };
  if (trimmed.startsWith('sb_publishable_')) return { kind: 'opaque-publishable' };

  const payload = decodePayload(trimmed);
  if (!payload || typeof payload.role !== 'string') return { kind: 'unrecognised' };

  const projectRef = typeof payload.ref === 'string' ? payload.ref : null;
  if (payload.role === 'service_role') return { kind: 'service_role', projectRef };
  if (payload.role === 'anon') return { kind: 'anon', projectRef };
  return { kind: 'other-role', role: payload.role, projectRef };
}

/** The project ref in a Supabase URL: https://<ref>.supabase.co */
export function projectRefFromUrl(url: string): string | null {
  try {
    const host = new URL(url).hostname;
    const match = /^([a-z0-9]+)\.supabase\.(co|in|net)$/i.exec(host);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

export interface KeyVerdict {
  /** A line safe to log: names the role, never the key. */
  summary: string;
  /** Set when the worker cannot possibly work with this key. */
  fatal: string | null;
}

/**
 * Judges the key against the URL it will be used with. A `fatal` verdict means
 * every call would be refused, so the worker should stop with that message
 * rather than start and fail on its first query.
 */
export function judgeKey(key: string, url: string): KeyVerdict {
  const described = describeKey(key);
  const urlRef = projectRefFromUrl(url);

  switch (described.kind) {
    case 'service_role': {
      if (described.projectRef && urlRef && described.projectRef !== urlRef) {
        return {
          summary: `key role service_role, issued for project ${described.projectRef}`,
          fatal:
            `SUPABASE_SERVICE_ROLE_KEY was issued for project "${described.projectRef}" ` +
            `but SUPABASE_URL points at project "${urlRef}". They must be the same project.`,
        };
      }
      return { summary: `key role service_role${described.projectRef ? `, project ${described.projectRef}` : ''}`, fatal: null };
    }
    case 'anon':
      return {
        summary: 'key role anon',
        fatal:
          'SUPABASE_SERVICE_ROLE_KEY holds the ANON key. It looks the same as the service-role key ' +
          '(both start "eyJ") but it is the public one, and the database will refuse every worker call. ' +
          'In Supabase, Project Settings > API Keys > Legacy API keys, copy the key labelled service_role.',
      };
    case 'other-role':
      return {
        summary: `key role ${described.role}`,
        fatal: `SUPABASE_SERVICE_ROLE_KEY carries the role "${described.role}", not service_role.`,
      };
    case 'opaque-secret':
      return {
        summary: 'key is the newer sb_secret_ format',
        // Not fatal: the database may accept it. Said plainly so a refusal
        // that follows is not a mystery.
        fatal: null,
      };
    case 'opaque-publishable':
      return {
        summary: 'key is the newer sb_publishable_ format',
        fatal:
          'SUPABASE_SERVICE_ROLE_KEY holds a PUBLISHABLE key. It is the public key and cannot act as the server.',
      };
    case 'unrecognised':
      return {
        summary: 'key format not recognised',
        fatal:
          'SUPABASE_SERVICE_ROLE_KEY is not a Supabase key this worker can read. It may be truncated, ' +
          'or have a stray space, quote or line break from copying. Paste it again as one unbroken line.',
      };
  }
}
