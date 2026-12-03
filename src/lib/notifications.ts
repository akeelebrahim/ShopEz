// ===========================================
// Notifications, against the real database
// ===========================================
//
// A user may read their own notifications and mark one read. They may not
// create, delete or rewrite one: migration 006 holds the UPDATE to the
// `is_read` column, so anything else is refused by the database rather than
// by this file. Only the service role writes notifications.

import { supabase } from './supabase/client';
import type { Notification } from '@/types';

export class NotificationError extends Error {}

const COLUMNS = 'id, user_id, type, title, message, data, is_read, created_at';

export async function listNotifications(limit = 50): Promise<Notification[]> {
  const { data, error } = await supabase
    .from('notifications')
    .select(COLUMNS)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw new NotificationError(`Could not load your notifications: ${error.message}`);
  return (data ?? []) as unknown as Notification[];
}

export async function markRead(id: string): Promise<void> {
  const { data, error } = await supabase
    .from('notifications')
    .update({ is_read: true })
    .eq('id', id)
    .select('id');
  if (error) throw new NotificationError(`Could not mark that read: ${error.message}`);
  // A refused UPDATE matches no rows and raises nothing, so an empty result
  // is the refusal.
  if ((data ?? []).length === 0) throw new NotificationError('That notification is not yours');
}

/**
 * Marks every unread notification read.
 *
 * The filter is on `is_read` alone: the policy already limits the statement to
 * the caller's own rows, and adding a user_id here would only duplicate a
 * decision the database has already made.
 */
export async function markAllRead(): Promise<number> {
  const { data, error } = await supabase
    .from('notifications')
    .update({ is_read: true })
    .eq('is_read', false)
    .select('id');
  if (error) throw new NotificationError(`Could not mark them read: ${error.message}`);
  return (data ?? []).length;
}
