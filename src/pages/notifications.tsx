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
    <div className="space-y-5 animate-fade-in">
      <header className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-3xl font-semibold tracking-tight">Notifications</h1>
          <p className="mt-1 text-sm text-muted-foreground" aria-live="polite">
            {notifications.loading
              ? 'Loading…'
              : notifications.error
                ? 'Could not load your notifications'
                : unreadCount === 0
                  ? 'You are all caught up'
                  : `${unreadCount} unread notification${unreadCount !== 1 ? 's' : ''}`}
          </p>
        </div>
        {unreadCount > 0 && (
          <Button variant="outline" className="h-11 shrink-0" onClick={readAll} disabled={busy}>
            {busy && <Loader2 className="w-4 h-4 mr-2 animate-spin" aria-hidden="true" />}
            {busy ? 'Marking…' : 'Mark all as read'}
          </Button>
        )}
      </header>

      {problem && <p role="alert" className="text-sm text-accent">{problem}</p>}

      {notifications.error ? (
        <Card>
          <CardContent className="p-4 flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-warning shrink-0 mt-0.5" />
            <div className="flex-1">
              <p className="text-sm font-medium">That did not load</p>
              <p className="text-xs text-muted-foreground mt-0.5 break-words">{notifications.error}</p>
            </div>
            <Button variant="outline" className="h-11" onClick={notifications.reload}>Try again</Button>
          </CardContent>
        </Card>
      ) : notifications.loading && rows.length === 0 ? (
        <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
          <Loader2 className="w-4 h-4 animate-spin" />
          Loading your notifications
        </div>
      ) : rows.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-16 text-center">
            <div className="w-14 h-14 rounded-2xl bg-primary-100 text-primary-700 flex items-center justify-center mb-4">
              <Bell className="w-6 h-6" aria-hidden="true" />
            </div>
            <p className="font-display text-lg font-semibold">Nothing to catch up on</p>
            <p className="mt-1 text-sm text-muted-foreground">Updates about your lists will show up here.</p>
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
                className={cn('transition-colors', !notif.is_read && 'bg-primary-50 border-primary-200')}
              >
                <CardContent className="p-4 flex items-start gap-3">
                  <div className={cn('w-10 h-10 rounded-xl flex items-center justify-center shrink-0', colorClass)}>
                    <Icon className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-semibold">{notif.title}</h3>
                      {!notif.is_read && (
                        <>
                          <span className="w-2 h-2 rounded-full bg-primary-600 shrink-0" aria-hidden="true" />
                          <span className="sr-only">Unread</span>
                        </>
                      )}
                    </div>
                    <p className="text-sm text-muted-foreground mt-0.5">{notif.message}</p>
                    <p className="text-xs text-muted-foreground mt-1">
                      {formatRelativeTime(notif.created_at)}
                    </p>
                  </div>
                  {!notif.is_read && (
                    <Button variant="ghost" className="h-11 -my-2 -mr-2 shrink-0" onClick={() => readOne(notif.id)}>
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
