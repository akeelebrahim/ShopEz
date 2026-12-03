import React from 'react';
import { Bell, CheckCircle2, ListChecks, AlertCircle, Tag } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { cn, formatRelativeTime } from '@/lib/utils';
import { mockNotifications } from '@/lib/mock-data';

const iconMap = {
  item_purchased: CheckCircle2,
  list_completed: ListChecks,
  list_assigned: ListChecks,
  list_accepted: CheckCircle2,
  list_rejected: AlertCircle,
  item_unavailable: AlertCircle,
  price_drop: Tag,
  system: Bell,
};

const colorMap = {
  item_purchased: 'bg-green-100 text-green-600',
  list_completed: 'bg-blue-100 text-blue-600',
  list_assigned: 'bg-purple-100 text-purple-600',
  list_accepted: 'bg-green-100 text-green-600',
  list_rejected: 'bg-red-100 text-red-600',
  item_unavailable: 'bg-red-100 text-red-600',
  price_drop: 'bg-amber-100 text-amber-600',
  system: 'bg-slate-100 text-slate-600',
};

export function NotificationsPage() {
  const unreadCount = mockNotifications.filter(n => !n.is_read).length;

  return (
    <div className="space-y-4 animate-fade-in">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Notifications</h1>
          <p className="text-sm text-muted-foreground">
            {unreadCount} unread notification{unreadCount !== 1 ? 's' : ''}
          </p>
        </div>
        {unreadCount > 0 && (
          <Button variant="outline" size="sm">
            Mark all as read
          </Button>
        )}
      </div>

      <div className="space-y-2">
        {mockNotifications.map(notif => {
          const Icon = iconMap[notif.type] || Bell;
          const colorClass = colorMap[notif.type] || colorMap.system;
          return (
            <Card
              key={notif.id}
              className={cn(
                'cursor-pointer hover:shadow-sm transition-all',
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
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
