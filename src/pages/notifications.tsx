// Notifications, read from the database. A user can mark one read, or all of
// them; nothing here can create one, because only the service role may.

import React, { useState } from 'react';
import { Bell, CheckCircle2, ListChecks, AlertCircle, Tag, Loader2, AlertTriangle } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { cn, formatRelativeTime } from '@/lib/utils';
import { useAsync } from '@/lib/use-async';
import { listNotifications, markRead, markAllRead } from '@/lib/notifications';
import type { NotificationType } from '@/types';

const iconMap: Record<NotificationType, typeof Bell> = {
  item_purchased: CheckCircle2,
  list_completed: ListChecks,
  list_assigned: ListChecks,
  list_accepted: CheckCircle2,
  list_rejected: AlertCircle,
  item_unavailable: AlertCircle,
  price_drop: Tag,
  system: Bell,
};

const colorMap: Record<NotificationType, string> = {
  item_purchased: 'bg-primary-100 text-primary-700',
  list_completed: 'bg-primary-100 text-primary-700',
  list_assigned: 'bg-primary-100 text-primary-700',
  list_accepted: 'bg-primary-100 text-primary-700',
  list_rejected: 'bg-accent/10 text-accent',
  item_unavailable: 'bg-accent/10 text-accent',
  price_drop: 'bg-warning/10 text-warning',
  system: 'bg-muted text-muted-foreground',
};

export function NotificationsPage() {
  const notifications = useAsync(() => listNotifications(), []);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const rows = notifications.data ?? [];
  const unreadCount = rows.filter(n => !n.is_read).length;

  const readOne = async (id: string) => {
    setProblem(null);
    try {
      await markRead(id);
      notifications.reload();
    } catch (e) {
      setProblem((e as Error).message);
    }
  };

  const readAll = async () => {
    setBusy(true);
    setProblem(null);
    try {
      await markAllRead();
      notifications.reload();
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4 animate-fade-in">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Notifications</h1>
          <p className="text-sm text-muted-foreground">
            {notifications.loading
              ? 'Loading…'
              : notifications.error
                ? 'Could not load your notifications'
                : `${unreadCount} unread notification${unreadCount !== 1 ? 's' : ''}`}
          </p>
        </div>
        {unreadCount > 0 && (
          <Button variant="outline" size="sm" onClick={readAll} disabled={busy}>
            {busy ? 'Marking…' : 'Mark all as read'}
          </Button>
        )}
      </div>

      {problem && <p className="text-sm text-accent">{problem}</p>}

      {notifications.error ? (
        <Card>
          <CardContent className="p-4 flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-warning shrink-0 mt-0.5" />
            <div className="flex-1">
              <p className="text-sm font-medium">That did not load</p>
              <p className="text-xs text-muted-foreground mt-0.5 break-words">{notifications.error}</p>
            </div>
            <Button variant="outline" size="sm" onClick={notifications.reload}>Try again</Button>
          </CardContent>
        </Card>
      ) : notifications.loading && rows.length === 0 ? (
        <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
          <Loader2 className="w-4 h-4 animate-spin" />
          Loading your notifications
        </div>
      ) : rows.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-16">
            <Bell className="w-10 h-10 text-muted-foreground/50 mb-3" />
            <p className="text-sm text-muted-foreground">Nothing to catch up on.</p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-2">
          {rows.map(notif => {
            const Icon = iconMap[notif.type] ?? Bell;
            const colorClass = colorMap[notif.type] ?? colorMap.system;
            return (
              <Card
                key={notif.id}
                className={cn(
                  'transition-all',
                  !notif.is_read && 'border-l-4 border-l-primary-600'
                )}
              >
                <CardContent className="p-4 flex items-start gap-3">
                  <div className={cn('p-2 rounded-full shrink-0', colorClass)}>
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-semibold">{notif.title}</h3>
                      {!notif.is_read && (
                        <span className="w-2 h-2 rounded-full bg-primary-600 shrink-0" />
                      )}
                    </div>
                    <p className="text-sm text-muted-foreground mt-0.5">{notif.message}</p>
                    <p className="text-xs text-muted-foreground mt-1">
                      {formatRelativeTime(notif.created_at)}
                    </p>
                  </div>
                  {!notif.is_read && (
                    <Button variant="ghost" size="sm" onClick={() => readOne(notif.id)}>
                      Mark read
                    </Button>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
