import React from 'react';
import { Link } from 'react-router-dom';
import { Users, CheckCircle2, Clock, ArrowRight, UserPlus } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { formatBHD, formatRelativeTime } from '@/lib/utils';
import { mockShoppingLists, mockUser2 } from '@/lib/mock-data';

export function SharedWithMePage() {
  // Simulate shared lists (lists assigned to current user as shopper)
  const sharedLists = [
    {
      ...mockShoppingLists[0],
      owner: mockUser2,
      myRole: 'shopper' as const,
      myStatus: 'accepted' as const,
    },
  ];

  const pendingInvites = [
    {
      ...mockShoppingLists[1],
      owner: mockUser2,
      myRole: 'shopper' as const,
      myStatus: 'pending' as const,
    },
  ];

  return (
    <div className="space-y-6 animate-fade-in">
      <div>
        <h1 className="text-2xl font-bold">Shared With Me</h1>
        <p className="text-sm text-muted-foreground">Shopping lists assigned to you by others</p>
      </div>

      {/* Pending Invitations */}
      {pendingInvites.length > 0 && (
        <div>
          <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider mb-3">
            Pending Invitations
          </h2>
          <div className="space-y-3">
            {pendingInvites.map(list => (
              <Card key={list.id} className="border-amber-200 bg-amber-50/30">
                <CardContent className="p-4">
                  <div className="flex items-start gap-3">
                    <div className="p-2 rounded-full bg-amber-100">
                      <UserPlus className="w-5 h-5 text-amber-600" />
                    </div>
                    <div className="flex-1">
                      <h3 className="font-semibold">{list.name}</h3>
                      <p className="text-sm text-muted-foreground">
                        Assigned by {list.owner?.display_name} • {list.item_count} items
                      </p>
                      <p className="text-xs text-muted-foreground mt-1">
                        Est. {formatBHD(list.estimated_total)}
                      </p>
                      <div className="flex gap-2 mt-3">
                        <Button size="sm">Accept</Button>
                        <Button size="sm" variant="outline">Decline</Button>
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      )}

      {/* Active Shared Lists */}
      <div>
        <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider mb-3">
          Active Lists
        </h2>
        {sharedLists.length > 0 ? (
          <div className="space-y-3">
            {sharedLists.map(list => {
              const progress = list.item_count ? Math.round((list.purchased_count! / list.item_count) * 100) : 0;
              return (
                <Link key={list.id} to={`/shopper/${list.id}`}>
                  <Card className="hover:shadow-md transition-all">
                    <CardContent className="p-4">
                      <div className="flex items-center gap-3">
                        <div className="p-2 rounded-full bg-primary-100">
                          <Users className="w-5 h-5 text-primary-600" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <h3 className="font-semibold text-sm">{list.name}</h3>
                            <Badge variant="success">{list.status}</Badge>
                          </div>
                          <p className="text-xs text-muted-foreground">
                            by {list.owner?.display_name} • {list.purchased_count}/{list.item_count} items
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
  const completedLists = mockShoppingLists.filter(l => l.status === 'completed' || l.status === 'archived');

  return (
    <div className="space-y-6 animate-fade-in">
      <div>
        <h1 className="text-2xl font-bold">Shopping History</h1>
        <p className="text-sm text-muted-foreground">Your completed and archived shopping lists</p>
      </div>

      {completedLists.length > 0 ? (
        <div className="space-y-3">
          {completedLists.map(list => (
            <Link key={list.id} to={`/lists/${list.id}`}>
              <Card className="hover:shadow-md transition-all">
                <CardContent className="p-4 flex items-center gap-4">
                  <div className="p-2 rounded-full bg-green-100">
                    <CheckCircle2 className="w-5 h-5 text-green-600" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <h3 className="font-semibold text-sm">{list.name}</h3>
                    <p className="text-xs text-muted-foreground">
                      {list.item_count} items • Completed {list.completed_at ? formatRelativeTime(list.completed_at) : 'N/A'}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-sm font-semibold text-primary-600">{formatBHD(list.actual_total)}</p>
                    <p className="text-xs text-muted-foreground">actual spent</p>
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
