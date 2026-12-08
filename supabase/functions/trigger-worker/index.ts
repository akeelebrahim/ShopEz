// ===========================================
// Starts the scrape worker on demand
// ===========================================
//
// The worker is a GitHub Actions workflow (.github/workflows/scrape.yml). A
// browser cannot start it: that needs a GitHub token, and a token in the
// frontend bundle would be public. So the admin page calls this function, and
// the function holds the token.
//
// What it checks before spending a workflow run:
//  1. The caller is a signed-in, approved administrator. The check is the
//     database's own `current_user_is_approved_admin`, run AS the caller, so
//     this function decides nothing about who may do what.
//  2. A job is actually waiting. A click that queued nothing starts nothing.
//
// The workflow's concurrency group means several clicks collapse into one
// queued run, and the worker drains the whole queue, so no click is lost.
//
// Secrets (Supabase dashboard > Edge Functions > Secrets):
//   GITHUB_DISPATCH_TOKEN  fine-grained token for the repository, with
//                          "Actions: Read and write" and nothing else
//   GITHUB_REPO            owner/name, e.g. akeelebrahim/ShopEz
//   GITHUB_REF             branch to run, defaults to main
// SUPABASE_URL and SUPABASE_ANON_KEY are provided by Supabase.

import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function reply(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return reply(405, { error: 'Use POST' });

  const authorization = req.headers.get('Authorization');
  if (!authorization) return reply(401, { error: 'Sign in first' });

  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authorization } },
  });

  const { data: isAdmin, error: adminError } = await supabase.rpc('current_user_is_approved_admin');
  if (adminError) return reply(401, { error: 'Could not verify the session' });
  if (isAdmin !== true) return reply(403, { error: 'Only an approved administrator may start the worker' });

  const { count, error: queueError } = await supabase
    .from('scraping_jobs')
    .select('id', { count: 'exact', head: true })
    .eq('status', 'pending');
  if (queueError) return reply(500, { error: 'Could not read the queue' });
  if (!count) return reply(200, { dispatched: false, reason: 'No job is waiting' });

  const token = Deno.env.get('GITHUB_DISPATCH_TOKEN');
  const repo = Deno.env.get('GITHUB_REPO');
  if (!token || !repo) {
    return reply(503, { error: 'The worker trigger is not configured (GITHUB_DISPATCH_TOKEN, GITHUB_REPO)' });
  }

  const response = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/scrape.yml/dispatches`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': 'application/json',
      'User-Agent': 'shopez-trigger-worker',
    },
    body: JSON.stringify({ ref: Deno.env.get('GITHUB_REF') ?? 'main' }),
  });

  if (response.status !== 204) {
    console.error(`GitHub dispatch failed: ${response.status}`);
    return reply(502, { error: `GitHub refused the request (${response.status})` });
  }
  return reply(200, { dispatched: true });
});
