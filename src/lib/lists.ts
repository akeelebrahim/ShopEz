// ===========================================
// Shopping lists, against the real database
// ===========================================
//
// Every call here runs as the signed-in user under the policies in migration
// 005. Nothing in this file decides who may do what — the database does, and
// a refusal arrives as an error or as an empty result.
//
// That split matters more here than anywhere else in the app, because the
// rules are not simple:
//
//  * A PENDING invitation grants nothing. Someone invited to a list cannot
//    read it until they accept, and `listInvitations` is how they see that
//    they were invited at all.
//  * Revoking takes effect on the next query, not at the next sign-in, so
//    this file never caches a membership decision.
//  * A shopper may record what they bought and nothing else. `updateItemPlan`
//    and `recordPurchase` are separate functions for that reason: the first
//    is refused for a shopper by a database trigger.
//
// One consequence worth stating plainly: an UPDATE or DELETE that RLS refuses
// does not raise. It matches no rows and returns quietly. So a write that
// must be confirmed asks for the row back and treats "nothing returned" as a
// refusal, rather than reporting success.

import { supabase } from './supabase/client';
import type {
  ShoppingList,
  ShoppingListItem,
  ShoppingListMember,
  MemberRole,
} from '@/types';

export class ListError extends Error {}

function fail(what: string, error: { message: string } | null): void {
  if (error) throw new ListError(`${what}: ${error.message}`);
}

/** Columns of a list, named explicitly so a schema change surfaces here. */
const LIST_COLUMNS =
  'id, owner_id, name, description, status, estimated_total, actual_total, is_template, archived_at, completed_at, created_at, updated_at';

const ITEM_COLUMNS =
  'id, list_id, product_id, variant_id, custom_name, quantity, unit, preferred_source_id, preferred_brand, max_price, notes, sort_order, category_sort, status, purchased_quantity, actual_price, replacement_text, shopper_notes, created_at, updated_at';

const MEMBER_COLUMNS = 'id, list_id, user_id, role, assigned_by, status, accepted_at, created_at';

export type ListRole = 'owner' | 'planner' | 'shopper' | null;

/**
 * Lists the caller can see: their own, plus ones they have accepted.
 *
 * There is no "shared with me" filter in the query, because the database
 * already decides visibility. Ownership is told apart afterwards by
 * comparing owner_id, which the caller knows about themselves.
 */
export async function listVisibleLists(): Promise<ShoppingList[]> {
  const { data, error } = await supabase
    .from('shopping_lists')
    .select(LIST_COLUMNS)
    .order('created_at', { ascending: false });
  fail('Could not load your lists', error);
  return (data ?? []) as unknown as ShoppingList[];
}

export async function getList(listId: string): Promise<ShoppingList | null> {
  const { data, error } = await supabase
    .from('shopping_lists')
    .select(LIST_COLUMNS)
    .eq('id', listId)
    .maybeSingle();
  fail('Could not load the list', error);
  return (data as unknown as ShoppingList) ?? null;
}

/**
 * The caller's role on a list, from the database rather than guessed in the
 * client. A screen that decides this itself will eventually disagree with
 * the policies, and the UI is not where authorization lives.
 */
export async function getListRole(listId: string): Promise<ListRole> {
  const { data, error } = await supabase.rpc('current_user_list_role', { p_list: listId });
  fail('Could not check your access to the list', error);
  return (data as ListRole) ?? null;
}

export async function listItems(listId: string): Promise<ShoppingListItem[]> {
  const { data, error } = await supabase
    .from('shopping_list_items')
    .select(ITEM_COLUMNS)
    .eq('list_id', listId)
    .order('sort_order')
    .order('created_at');
  fail('Could not load the items', error);
  return (data ?? []) as unknown as ShoppingListItem[];
}

export async function listMembers(listId: string): Promise<ShoppingListMember[]> {
  const { data, error } = await supabase
    .from('shopping_list_members')
    .select(MEMBER_COLUMNS)
    .eq('list_id', listId)
    .order('created_at');
  fail('Could not load who this list is shared with', error);
  return (data ?? []) as unknown as ShoppingListMember[];
}

/**
 * Invitations addressed to the caller that are still pending.
 *
 * This reads the membership table, not the lists table: a pending invitation
 * deliberately grants no access to the list itself, so the list's name is
 * not available until it is accepted. The screen says "a list you were
 * invited to" rather than inventing a name.
 */
export async function listInvitations(): Promise<ShoppingListMember[]> {
  const { data: session } = await supabase.auth.getUser();
  const userId = session.user?.id;
  if (!userId) return [];

  const { data, error } = await supabase
    .from('shopping_list_members')
    .select(MEMBER_COLUMNS)
    .eq('user_id', userId)
    .eq('status', 'pending')
    .order('created_at', { ascending: false });
  fail('Could not load your invitations', error);
  return (data ?? []) as unknown as ShoppingListMember[];
}

export interface NewList {
  name: string;
  description?: string | null;
}

export async function createList(input: NewList): Promise<ShoppingList> {
  const { data: session } = await supabase.auth.getUser();
  const userId = session.user?.id;
  if (!userId) throw new ListError('You are not signed in');

  const { data, error } = await supabase
    .from('shopping_lists')
    // owner_id is sent explicitly because the policy requires it to equal
    // the caller; there is no default that would do it.
    .insert({ owner_id: userId, name: input.name.trim(), description: input.description ?? null })
    .select(LIST_COLUMNS)
    .single();
  fail('Could not create the list', error);
  return data as unknown as ShoppingList;
}

export async function renameList(listId: string, name: string, description?: string | null): Promise<void> {
  const { data, error } = await supabase
    .from('shopping_lists')
    .update({ name: name.trim(), description: description ?? null, updated_at: new Date().toISOString() })
    .eq('id', listId)
    .select('id');
  fail('Could not save the list', error);
  // A refused UPDATE returns no rows rather than an error, so an empty
  // result is the refusal and must not be reported as success.
  if ((data ?? []).length === 0) throw new ListError('Only the list owner can rename this list');
}

export async function setListStatus(listId: string, status: ShoppingList['status']): Promise<void> {
  const patch: Record<string, unknown> = { status, updated_at: new Date().toISOString() };
  if (status === 'completed') patch.completed_at = new Date().toISOString();
  if (status === 'archived') patch.archived_at = new Date().toISOString();

  const { data, error } = await supabase
    .from('shopping_lists')
    .update(patch)
    .eq('id', listId)
    .select('id');
  fail('Could not update the list', error);
  if ((data ?? []).length === 0) throw new ListError('Only the list owner can change this list');
}

export async function deleteList(listId: string): Promise<void> {
  const { data, error } = await supabase
    .from('shopping_lists')
    .delete()
    .eq('id', listId)
    .select('id');
  fail('Could not delete the list', error);
  if ((data ?? []).length === 0) throw new ListError('Only the list owner can delete this list');
}

export interface NewItem {
  listId: string;
  customName?: string | null;
  productId?: string | null;
  quantity: number;
  unit: string;
  notes?: string | null;
  maxPrice?: number | null;
  preferredBrand?: string | null;
}

export async function addItem(input: NewItem): Promise<ShoppingListItem> {
  const { data, error } = await supabase
    .from('shopping_list_items')
    .insert({
      list_id: input.listId,
      custom_name: input.customName ?? null,
      product_id: input.productId ?? null,
      quantity: input.quantity,
      unit: input.unit,
      notes: input.notes ?? null,
      max_price: input.maxPrice ?? null,
      preferred_brand: input.preferredBrand ?? null,
    })
    .select(ITEM_COLUMNS)
    .single();
  fail('Could not add the item', error);
  return data as unknown as ShoppingListItem;
}

/**
 * Changes what is ON the list: the plan.
 *
 * Refused for a shopper by the protect_list_item_plan_fields trigger, which
 * raises rather than silently ignoring the change, so the error below is the
 * database's own words.
 */
export async function updateItemPlan(
  itemId: string,
  changes: Partial<
    Pick<
      ShoppingListItem,
      'custom_name' | 'quantity' | 'unit' | 'notes' | 'max_price' | 'preferred_brand' | 'sort_order'
    >
  >
): Promise<void> {
  const { data, error } = await supabase
    .from('shopping_list_items')
    .update({ ...changes, updated_at: new Date().toISOString() })
    .eq('id', itemId)
    .select('id');
  fail('Could not save the item', error);
  if ((data ?? []).length === 0) throw new ListError('You do not have access to this item');
}

/**
 * Records what happened in the shop. This is the shopper's one write.
 *
 * Deliberately separate from updateItemPlan: the two are different
 * permissions, and a single "update item" helper would invite a screen to
 * send a plan change through the shopper's path and be refused in a way
 * nobody expected.
 */
export async function recordPurchase(
  itemId: string,
  outcome: {
    status: ShoppingListItem['status'];
    purchasedQuantity?: number | null;
    actualPrice?: number | null;
    replacementText?: string | null;
    shopperNotes?: string | null;
  }
): Promise<void> {
  const { data, error } = await supabase
    .from('shopping_list_items')
    .update({
      status: outcome.status,
      purchased_quantity: outcome.purchasedQuantity ?? null,
      actual_price: outcome.actualPrice ?? null,
      replacement_text: outcome.replacementText ?? null,
      shopper_notes: outcome.shopperNotes ?? null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', itemId)
    .select('id');
  fail('Could not record that', error);
  if ((data ?? []).length === 0) throw new ListError('You no longer have access to this list');
}

export async function removeItem(itemId: string): Promise<void> {
  const { data, error } = await supabase
    .from('shopping_list_items')
    .delete()
    .eq('id', itemId)
    .select('id');
  fail('Could not remove the item', error);
  if ((data ?? []).length === 0) {
    throw new ListError('Only the list owner or a planner can remove an item');
  }
}

/**
 * Invites someone by email. The database resolves the address, refuses an
 * unapproved account, and notifies them.
 */
export async function inviteMember(
  listId: string,
  email: string,
  role: Exclude<MemberRole, 'owner'>
): Promise<ShoppingListMember> {
  const { data, error } = await supabase.rpc('invite_list_member', {
    p_list: listId,
    p_email: email,
    p_role: role,
  });
  fail('Could not send the invitation', error);
  return data as unknown as ShoppingListMember;
}

export async function respondToInvitation(listId: string, accept: boolean): Promise<void> {
  const { error } = await supabase.rpc('respond_to_list_invitation', {
    p_list: listId,
    p_accept: accept,
  });
  fail(accept ? 'Could not accept the invitation' : 'Could not decline the invitation', error);
}

/**
 * Removes someone from a list, or leaves it.
 *
 * Both are the same statement: the policy allows the owner to remove anyone
 * and allows a member to remove themselves. The caller does not need to know
 * which case applies.
 */
export async function removeMember(memberId: string): Promise<void> {
  const { data, error } = await supabase
    .from('shopping_list_members')
    .delete()
    .eq('id', memberId)
    .select('id');
  fail('Could not change who this list is shared with', error);
  if ((data ?? []).length === 0) {
    throw new ListError('Only the list owner can remove another member');
  }
}

/** Profiles of the people on a list, for showing names instead of ids. */
export async function membersWithProfiles(
  members: ShoppingListMember[]
): Promise<Map<string, { id: string; display_name: string; email: string; avatar_url: string | null }>> {
  const ids = [...new Set(members.map((m) => m.user_id))];
  if (ids.length === 0) return new Map();

  const { data, error } = await supabase
    .from('profiles')
    .select('id, display_name, email, avatar_url')
    .in('id', ids);
  // A name that cannot be read is not worth failing a screen over: the
  // profiles policies may hide a peer, and the membership is still valid.
  if (error) return new Map();

  const out = new Map<string, { id: string; display_name: string; email: string; avatar_url: string | null }>();
  for (const row of (data ?? []) as unknown as {
    id: string;
    display_name: string;
    email: string;
    avatar_url: string | null;
  }[]) {
    out.set(row.id, row);
  }
  return out;
}

/**
 * Per-list counts and the amount actually spent.
 *
 * These are computed here rather than read from `shopping_lists.estimated_total`
 * and `actual_total`, which no trigger maintains and which are therefore still
 * 0 on every row. Nothing shows an estimate: there are no price snapshots yet,
 * and a cap the planner typed is not a price.
 *
 * One query covers every visible list, so a page of lists is two round trips
 * rather than one per list.
 */
export interface ListTotals {
  itemCount: number;
  purchasedCount: number;
  /** Sum of what the shopper recorded paying, in dinars. */
  actualTotal: number;
}

export async function listTotals(listIds: string[]): Promise<Map<string, ListTotals>> {
  const out = new Map<string, ListTotals>();
  if (listIds.length === 0) return out;

  const { data, error } = await supabase
    .from('shopping_list_items')
    .select('list_id, status, quantity, purchased_quantity, actual_price')
    .in('list_id', listIds);
  fail('Could not count the items', error);

  for (const id of listIds) out.set(id, { itemCount: 0, purchasedCount: 0, actualTotal: 0 });

  for (const row of (data ?? []) as unknown as {
    list_id: string;
    status: ShoppingListItem['status'];
    quantity: number;
    purchased_quantity: number | null;
    actual_price: number | null;
  }[]) {
    const totals = out.get(row.list_id);
    if (!totals) continue;
    totals.itemCount += 1;
    if (row.status === 'purchased' || row.status === 'substituted') totals.purchasedCount += 1;
    if (row.actual_price !== null) {
      totals.actualTotal += row.actual_price * (row.purchased_quantity ?? row.quantity);
    }
  }
  return out;
}

/** Lists the caller can see, each with its counts already attached. */
export async function listVisibleListsWithTotals(): Promise<ShoppingList[]> {
  const lists = await listVisibleLists();
  const totals = await listTotals(lists.map((l) => l.id));
  return lists.map((list) => {
    const t = totals.get(list.id);
    return {
      ...list,
      item_count: t?.itemCount ?? 0,
      purchased_count: t?.purchasedCount ?? 0,
      actual_total: t?.actualTotal ?? 0,
    };
  });
}

/**
 * The caller's own accepted memberships, keyed by list.
 *
 * One query for every list, rather than reading each list's member table in
 * turn. It answers "what am I on this list?" for a page of lists.
 */
export async function myAcceptedRoles(): Promise<Map<string, MemberRole>> {
  const { data: session } = await supabase.auth.getUser();
  const userId = session.user?.id;
  if (!userId) return new Map();

  const { data, error } = await supabase
    .from('shopping_list_members')
    .select('list_id, role')
    .eq('user_id', userId)
    .eq('status', 'accepted');
  fail('Could not check your access', error);

  const out = new Map<string, MemberRole>();
  for (const row of (data ?? []) as unknown as { list_id: string; role: MemberRole }[]) {
    out.set(row.list_id, row.role);
  }
  return out;
}

/**
 * Lists the caller may add items to: ones they own, and ones they have
 * accepted as a planner. A shopper is deliberately excluded — a shopper
 * records what they bought and does not change the plan — and the database
 * would refuse the insert anyway.
 */
export async function plannableLists(): Promise<ShoppingList[]> {
  const [lists, roles] = await Promise.all([listVisibleLists(), myAcceptedRoles()]);
  const { data: session } = await supabase.auth.getUser();
  const userId = session.user?.id;
  return lists.filter((l) => l.owner_id === userId || roles.get(l.id) === 'planner');
}
