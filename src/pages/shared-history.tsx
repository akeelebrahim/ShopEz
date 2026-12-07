// Shared-with-me and history, both read from the database.
//
// "Shared with me" is every visible list the caller does not own, which is
// exactly what accepted membership gives them, plus the invitations they have
// not answered. A pending invitation grants no access to the list, so there is
// no name or item count to show for one — the card says so instead of
// inventing them.

import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Users, CheckCircle2, Clock, ArrowRight, UserPlus, Loader2, AlertTriangle } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { formatBHD, formatRelativeTime } from '@/lib/utils';
import { useAsync } from '@/lib/use-async';
import { useAuth } from '@/contexts/auth-context';
import {
  listVisibleListsWithTotals, listInvitations, respondToInvitation, myAcceptedRoles,
} from '@/lib/lists';

function Failed({ error, onRetry }: { error: string; onRetry: () => void }) {
  return (
    <Card>
      <CardContent className="p-4 flex items-start gap-3">
        <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
        <div className="flex-1">
          <p className="text-sm font-medium">That did not load</p>
          <p className="text-xs text-muted-foreground mt-0.5 break-words">{error}</p>
        </div>
        <Button variant="outline" size="sm" onClick={onRetry}>Try again</Button>
      </CardContent>
    </Card>
  );
}

export function SharedWithMePage() {
  const { user } = useAuth();
  const lists = useAsync(() => listVisibleListsWithTotals(), []);
  const invites = useAsync(() => listInvitations(), []);
  const roles = useAsync(() => myAcceptedRoles(), []);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const shared = (lists.data ?? []).filter(l => l.owner_id !== user?.id);
  const pending = invites.data ?? [];

  const respond = async (listId: string, accept: boolean) => {
    setBusy(listId);
    setProblem(null);
    try {
      await respondToInvitation(listId, accept);
      invites.reload();
      lists.reload();
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-6 animate-fade-in">
      <div>
        <h1 className="text-2xl font-bold">Shared With Me</h1>
        <p className="text-sm text-muted-foreground">Shopping lists other people shared with you</p>
      </div>

      {problem && <p className="text-sm text-red-600">{problem}</p>}

      {invites.error && <Failed error={invites.error} onRetry={invites.reload} />}

      {pending.length > 0 && (
        <div>
          <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider mb-3">
            Pending Invitations
          </h2>
          <div className="space-y-3">
            {pending.map(invite => (
              <Card key={invite.id} className="border-amber-200 bg-amber-50/30">
                <CardContent className="p-4">
                  <div className="flex items-start gap-3">
                    <div className="p-2 rounded-full bg-amber-100">
                      <UserPlus className="w-5 h-5 text-amber-600" />
                    </div>
                    <div className="flex-1">
                      <h3 className="font-semibold">A list you were invited to</h3>
                      <p className="text-sm text-muted-foreground">
                        As {invite.role} • invited {formatRelativeTime(invite.created_at)}
                      </p>
                      <p className="text-xs text-muted-foreground mt-1">
                        You will see the list, its items and who else is on it once you accept.
                      </p>
                      <div className="flex gap-2 mt-3">
                        <Button size="sm" disabled={busy === invite.list_id} onClick={() => respond(invite.list_id, true)}>
                          Accept
                        </Button>
                        <Button size="sm" variant="outline" disabled={busy === invite.list_id} onClick={() => respond(invite.list_id, false)}>
                          Decline
                        </Button>
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      )}

      <div>
        <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider mb-3">
          Active Lists
        </h2>
        {lists.error ? (
          <Failed error={lists.error} onRetry={lists.reload} />
        ) : lists.loading && shared.length === 0 ? (
          <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
            <Loader2 className="w-4 h-4 animate-spin" />
            Loading
          </div>
        ) : shared.length > 0 ? (
          <div className="space-y-3">
            {shared.map(list => {
              const count = list.item_count ?? 0;
              const purchased = list.purchased_count ?? 0;
              const progress = count ? Math.round((purchased / count) * 100) : 0;
              return (
                <Link key={list.id} to={`/shopper/${list.id}`}>
                  <Card className="hover:shadow-md transition-all">
                    <CardContent className="p-4">
                      <div className="flex items-center gap-3">
                        <div className="p-2 rounded-full bg-primary-100">
                          <Users className="w-5 h-5 text-primary-600" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="font-semibold text-sm">{list.name}</h3>
                            <Badge variant="success">{list.status}</Badge>
                            {roles.data?.get(list.id) && (
                              <Badge variant="secondary" className="text-[10px]">
                                {roles.data.get(list.id)}
                              </Badge>
                            )}
                          </div>
                          <p className="text-xs text-muted-foreground">
                            {purchased}/{count} items
                          </p>
                          <div className="mt-2">
                            <Progress value={progress} className="h-1.5" />
                          </div>
                        </div>
                        <ArrowRight className="w-4 h-4 text-muted-foreground shrink-0" />
                      </div>
                    </CardContent>
                  </Card>
                </Link>
              );
            })}
          </div>
        ) : (
          <Card>
            <CardContent className="flex flex-col items-center justify-center py-12">
              <Users className="w-10 h-10 text-muted-foreground/50 mb-3" />
              <p className="text-sm text-muted-foreground">No shared lists yet</p>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}

export function HistoryPage() {
  const lists = useAsync(() => listVisibleListsWithTotals(), []);
  const done = (lists.data ?? []).filter(l => l.status === 'completed' || l.status === 'archived');

  return (
    <div className="space-y-6 animate-fade-in">
      <div>
        <h1 className="text-2xl font-bold">Shopping History</h1>
        <p className="text-sm text-muted-foreground">Your completed and archived shopping lists</p>
      </div>

      {lists.error ? (
        <Failed error={lists.error} onRetry={lists.reload} />
      ) : lists.loading && done.length === 0 ? (
        <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
          <Loader2 className="w-4 h-4 animate-spin" />
          Loading your history
        </div>
      ) : done.length > 0 ? (
        <div className="space-y-3">
          {done.map(list => (
            <Link key={list.id} to={`/lists/${list.id}`}>
              <Card className="hover:shadow-md transition-all">
                <CardContent className="p-4 flex items-center gap-4">
                  <div className="p-2 rounded-full bg-green-100">
                    <CheckCircle2 className="w-5 h-5 text-green-600" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <h3 className="font-semibold text-sm">{list.name}</h3>
                    <p className="text-xs text-muted-foreground">
                      {list.item_count ?? 0} items • {list.completed_at
                        ? `completed ${formatRelativeTime(list.completed_at)}`
                        : list.archived_at
                          ? `archived ${formatRelativeTime(list.archived_at)}`
                          : 'no date recorded'}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-sm font-semibold text-primary-600">{formatBHD(list.actual_total ?? 0)}</p>
                    <p className="text-xs text-muted-foreground">actually spent</p>
                  </div>
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      ) : (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-16">
            <Clock className="w-10 h-10 text-muted-foreground/50 mb-3" />
            <p className="text-sm text-muted-foreground">No shopping history yet</p>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
