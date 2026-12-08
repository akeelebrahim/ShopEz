// ===========================================
// Shopping lists, against the real database
// ===========================================
//
// Every screen here reads and writes `shopping_lists`, `shopping_list_items`
// and `shopping_list_members` through src/lib/lists.ts. Nothing on this page
// decides who may do what: the role shown in the header is the one the
// database reports via `current_user_list_role`, and the controls follow it.
// Hiding a button is a courtesy, not the guard — a refused write still throws
// and is shown.
//
// Totals come from the items that exist, not from the list's stored
// `estimated_total`, which nothing maintains. There is deliberately no
// "estimated" figure: no price snapshots exist yet, and a cap a planner typed
// is not a price.

import React, { useState } from 'react';
import { Link, useParams, useNavigate } from 'react-router-dom';
import {
  Plus, Search, Share2, ChevronLeft, Users, Package, CheckCircle2,
  XCircle, Clock, AlertTriangle, ShoppingCart, Trash2, Loader2, Mail
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { Separator } from '@/components/ui/separator';
import { cn, formatBHD, formatRelativeTime } from '@/lib/utils';
import { useAsync } from '@/lib/use-async';
import { useAuth } from '@/contexts/auth-context';
import {
  listVisibleListsWithTotals, listInvitations, respondToInvitation,
  createList, getList, getListRole, listItems, listMembers, membersWithProfiles,
  addItem, removeItem, deleteList, setListStatus, inviteMember, removeMember,
  type ListRole,
} from '@/lib/lists';
import type { ShoppingList, ShoppingListItem, ItemStatus, MemberRole } from '@/types';

/** One line of explanation when something failed, with a way to try again. */
function Failed({ error, onRetry }: { error: string; onRetry: () => void }) {
  return (
    <Card>
      <CardContent className="p-4 flex items-start gap-3">
        <AlertTriangle className="w-5 h-5 text-warning shrink-0 mt-0.5" />
        <div className="flex-1">
          <p className="text-sm font-medium">That did not load</p>
          <p className="text-xs text-muted-foreground mt-0.5 break-words">{error}</p>
        </div>
        <Button variant="outline" size="sm" onClick={onRetry}>Try again</Button>
      </CardContent>
    </Card>
  );
}

function Loading({ label }: { label: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
      <Loader2 className="w-4 h-4 animate-spin" />
      {label}
    </div>
  );
}

function ShoppingListCard({ list, sharedWithMe }: { list: ShoppingList; sharedWithMe: boolean }) {
  const count = list.item_count ?? 0;
  const purchased = list.purchased_count ?? 0;
  const progress = count ? Math.round((purchased / count) * 100) : 0;

  const statusVariant = {
    draft: 'secondary' as const,
    active: 'info' as const,
    shopping: 'success' as const,
    completed: 'default' as const,
    archived: 'skipped' as const,
  };

  return (
    <Link to={`/lists/${list.id}`}>
      <Card className="hover:shadow-md transition-all duration-200 group">
        <CardContent className="p-4">
          <div className="flex items-start justify-between">
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-semibold text-sm truncate group-hover:text-primary-600 transition-colors">
                  {list.name}
                </h3>
                <Badge variant={statusVariant[list.status]}>{list.status}</Badge>
                {sharedWithMe && <Badge variant="secondary">shared with me</Badge>}
              </div>
              {list.description && (
                <p className="text-xs text-muted-foreground mt-0.5 truncate">{list.description}</p>
              )}
            </div>
          </div>

          <div className="mt-3 space-y-2">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>{purchased} of {count} items</span>
              <span>{progress}%</span>
            </div>
            <Progress value={progress} className="h-1.5" />
          </div>

          <div className="flex items-center justify-between mt-3 pt-3 border-t border-border">
            <span className="text-sm font-semibold">
              {(list.actual_total ?? 0) > 0 ? formatBHD(list.actual_total) : <span className="text-muted-foreground font-normal">Nothing bought yet</span>}
            </span>
            <span className="text-xs text-muted-foreground">{formatRelativeTime(list.updated_at)}</span>
          </div>
        </CardContent>
      </Card>
    </Link>
  );
}

/**
 * Invitations addressed to the signed-in user.
 *
 * A pending invitation grants no access to the list, so there is no name to
 * show. The card says so rather than inventing one.
 */
function PendingInvitations({ onChanged }: { onChanged: () => void }) {
  const invites = useAsync(() => listInvitations(), []);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const respond = async (listId: string, accept: boolean) => {
    setBusy(listId);
    setProblem(null);
    try {
      await respondToInvitation(listId, accept);
      invites.reload();
      onChanged();
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  if (invites.loading || invites.error || (invites.data ?? []).length === 0) return null;

  return (
    <Card className="border-primary-200 bg-primary-50/40">
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-semibold flex items-center gap-2">
          <Mail className="w-4 h-4" />
          Invitations ({(invites.data ?? []).length})
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        {problem && <p className="text-xs text-accent">{problem}</p>}
        {(invites.data ?? []).map(invite => (
          <div key={invite.id} className="flex items-center gap-3 p-3 rounded-lg bg-background border border-border">
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium">A list you were invited to</p>
              <p className="text-xs text-muted-foreground">
                As {invite.role} • {formatRelativeTime(invite.created_at)}. The list stays hidden until you accept.
              </p>
            </div>
            <Button size="sm" disabled={busy === invite.list_id} onClick={() => respond(invite.list_id, true)}>
              Accept
            </Button>
            <Button variant="outline" size="sm" disabled={busy === invite.list_id} onClick={() => respond(invite.list_id, false)}>
              Decline
            </Button>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

export function ShoppingListsPage() {
  const { user } = useAuth();
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const lists = useAsync(() => listVisibleListsWithTotals(), []);

  const all = lists.data ?? [];
  const filteredLists = all.filter(list => {
    if (searchQuery && !list.name.toLowerCase().includes(searchQuery.toLowerCase())) return false;
    if (statusFilter !== 'all' && list.status !== statusFilter) return false;
    return true;
  });

  return (
    <div className="space-y-4 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold text-balance">My Shopping Lists</h1>
          <p className="text-sm text-muted-foreground">
            {lists.loading ? 'Loading…' : lists.error ? 'Could not load your lists' : `${all.length} ${all.length === 1 ? 'list' : 'lists'} you can see`}
          </p>
        </div>
        <Button asChild>
          <Link to="/lists/new">
            <Plus className="w-4 h-4 mr-2" />
            Create List
          </Link>
        </Button>
      </div>

      <PendingInvitations onChanged={lists.reload} />

      {/* Filters */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1 sm:min-w-[200px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" aria-hidden="true" />
          <Input
            type="search"
            aria-label="Search lists"
            placeholder="Search lists..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="h-11 pl-9 text-base"
          />
        </div>
        <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0 sm:pb-0" role="group" aria-label="Filter by status">
          {['all', 'draft', 'active', 'shopping', 'completed'].map(status => (
            <button
              key={status}
              onClick={() => setStatusFilter(status)}
              aria-pressed={statusFilter === status}
              className={cn(
                'min-h-11 shrink-0 px-4 rounded-full text-sm font-medium transition-colors capitalize',
                statusFilter === status
                  ? 'bg-primary-600 text-white'
                  : 'bg-muted text-muted-foreground hover:bg-muted/80'
              )}
            >
              {status}
            </button>
          ))}
        </div>
      </div>

      {lists.error ? (
        <Failed error={lists.error} onRetry={lists.reload} />
      ) : lists.loading ? (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4" role="status" aria-label="Loading your lists">
          {[0, 1, 2].map(i => (
            <Card key={i}>
              <CardContent className="p-4 space-y-4 animate-pulse">
                <div className="h-4 w-2/3 rounded bg-muted" />
                <div className="h-1.5 w-full rounded bg-muted" />
                <div className="h-4 w-1/3 rounded bg-muted" />
              </CardContent>
            </Card>
          ))}
        </div>
      ) : filteredLists.length > 0 ? (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredLists.map(list => (
            <ShoppingListCard key={list.id} list={list} sharedWithMe={list.owner_id !== user?.id} />
          ))}
        </div>
      ) : (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-16">
            <ShoppingCart className="w-12 h-12 text-muted-foreground/50 mb-4" />
            <h3 className="text-lg font-semibold mb-1">
              {all.length === 0 ? 'No shopping lists' : 'Nothing matches those filters'}
            </h3>
            <p className="text-sm text-muted-foreground">
              {all.length === 0
                ? 'Create your first shopping list to get started.'
                : 'Try a different search or status.'}
            </p>
            {all.length === 0 && (
              <Button className="mt-4" asChild>
                <Link to="/lists/new">
                  <Plus className="w-4 h-4 mr-2" />
                  Create List
                </Link>
              </Button>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

const statusIcon = (status: ItemStatus) => {
  switch (status) {
    case 'purchased': return <CheckCircle2 className="w-4 h-4 text-primary-700" />;
    case 'unavailable': return <XCircle className="w-4 h-4 text-accent" />;
    case 'substituted': return <AlertTriangle className="w-4 h-4 text-warning" />;
    case 'skipped': return <XCircle className="w-4 h-4 text-muted-foreground" />;
    default: return <Clock className="w-4 h-4 text-muted-foreground" />;
  }
};

const statusBadge = (status: ItemStatus) => {
  switch (status) {
    case 'purchased': return <Badge variant="purchased">Purchased</Badge>;
    case 'unavailable': return <Badge variant="unavailable">Unavailable</Badge>;
    case 'substituted': return <Badge variant="substituted">Substituted</Badge>;
    case 'skipped': return <Badge variant="skipped">Skipped</Badge>;
    default: return <Badge variant="pending">Pending</Badge>;
  }
};

/**
 * Sharing. The owner invites by email address; the database resolves it,
 * refuses an account that is not approved, and creates a PENDING membership.
 * Nobody gains access here — they gain it when they accept.
 */
function MembersPanel({
  listId, role, onChanged,
}: { listId: string; role: ListRole; onChanged: () => void }) {
  const members = useAsync(() => listMembers(listId), [listId]);
  const ids = (members.data ?? []).map(m => m.user_id).join(',');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const profiles = useAsync(() => membersWithProfiles(members.data ?? []), [ids]);

  const [email, setEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<Exclude<MemberRole, 'owner'>>('shopper');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);

  const invite = async () => {
    if (!email.trim()) return;
    setBusy(true);
    setProblem(null);
    setSent(null);
    try {
      await inviteMember(listId, email.trim(), inviteRole);
      setSent(`Invited ${email.trim()} as ${inviteRole}. They see the list once they accept.`);
      setEmail('');
      members.reload();
      onChanged();
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (memberId: string) => {
    setProblem(null);
    try {
      await removeMember(memberId);
      members.reload();
      onChanged();
    } catch (e) {
      setProblem((e as Error).message);
    }
  };

  return (
    <Card>
      <CardContent className="p-4">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-semibold flex items-center gap-2">
            <Users className="w-4 h-4" />
            Shared with
          </h3>
          <Badge variant="secondary">you are {role ?? 'not a member'}</Badge>
        </div>

        {members.error ? (
          <p className="text-xs text-accent">{members.error}</p>
        ) : members.loading ? (
          <p className="text-xs text-muted-foreground">Loading…</p>
        ) : (members.data ?? []).length === 0 ? (
          <p className="text-xs text-muted-foreground">Not shared with anyone yet.</p>
        ) : (
          <div className="flex items-center gap-3 flex-wrap">
            {(members.data ?? []).map(member => {
              const who = profiles.data?.get(member.user_id);
              const label = who?.display_name || who?.email || 'A member';
              return (
                <div key={member.id} className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-muted">
                  <div className="w-6 h-6 rounded-full bg-primary-100 flex items-center justify-center text-xs font-medium text-primary-700">
                    {label[0]?.toUpperCase()}
                  </div>
                  <span className="text-xs font-medium">{label}</span>
                  <Badge variant="secondary">{member.role}</Badge>
                  {member.status !== 'accepted' && (
                    <Badge variant="pending">{member.status}</Badge>
                  )}
                  {role === 'owner' && (
                    <button
                      onClick={() => remove(member.id)}
                      className="-mr-2 flex h-11 w-11 items-center justify-center rounded-full text-muted-foreground hover:text-accent"
                      aria-label={`Remove ${label}`}
                    >
                      <XCircle className="w-4 h-4" aria-hidden="true" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {role === 'owner' && (
          <>
            <Separator className="my-4" />
            <div className="space-y-2">
              <label className="text-xs font-medium block">Invite by email</label>
              <div className="flex gap-2 flex-wrap">
                <Input
                  type="email"
                  placeholder="person@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="h-11 flex-1 min-w-[180px] text-base"
                />
                <select
                  value={inviteRole}
                  aria-label="Role for the invited person"
                  onChange={(e) => setInviteRole(e.target.value as Exclude<MemberRole, 'owner'>)}
                  className="h-11 rounded-md border border-input bg-background px-3 text-base"
                >
                  <option value="shopper">Shopper — records what they bought</option>
                  <option value="planner">Planner — can change the list</option>
                </select>
                <Button className="h-11" onClick={invite} disabled={busy || !email.trim()}>
                  <Share2 className="w-4 h-4 mr-1.5" />
                  {busy ? 'Inviting…' : 'Invite'}
                </Button>
              </div>
              {problem && <p className="text-xs text-accent">{problem}</p>}
              {sent && <p className="text-xs text-primary-700">{sent}</p>}
            </div>
          </>
        )}
        {role !== 'owner' && problem && <p className="text-xs text-accent mt-2">{problem}</p>}
      </CardContent>
    </Card>
  );
}

/** Adds a free-text item. The catalogue is not wired up yet, so there is no
 *  product to pick: the name is the item. */
function AddItemRow({ listId, onAdded }: { listId: string; onAdded: () => void }) {
  const [name, setName] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [unit, setUnit] = useState('pcs');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const add = async () => {
    const qty = Number(quantity);
    if (!name.trim() || !Number.isFinite(qty) || qty <= 0) return;
    setBusy(true);
    setProblem(null);
    try {
      await addItem({ listId, customName: name.trim(), quantity: qty, unit: unit.trim() || 'pcs' });
      setName('');
      setQuantity('1');
      onAdded();
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardContent className="p-4 space-y-2">
        <label className="text-xs font-medium block">Add an item</label>
        <div className="flex gap-2 flex-wrap">
          <Input
            placeholder="e.g., Basmati rice"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="h-11 flex-1 min-w-[180px] text-base"
            aria-label="Item name"
          />
          <Input
            type="number"
            min="0"
            step="any"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            className="h-11 w-24 text-base"
            aria-label="Quantity"
          />
          <Input
            value={unit}
            onChange={(e) => setUnit(e.target.value)}
            className="h-11 w-24 text-base"
            aria-label="Unit"
          />
          <Button className="h-11" onClick={add} disabled={busy || !name.trim()}>
            <Plus className="w-4 h-4 mr-1.5" />
            {busy ? 'Adding…' : 'Add'}
          </Button>
        </div>
        {problem && <p className="text-xs text-accent">{problem}</p>}
      </CardContent>
    </Card>
  );
}

export function ShoppingListDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const listId = id ?? '';

  const list = useAsync(() => (listId ? getList(listId) : Promise.resolve(null)), [listId]);
  const role = useAsync<ListRole>(() => (listId ? getListRole(listId) : Promise.resolve(null)), [listId]);
  const items = useAsync(() => (listId ? listItems(listId) : Promise.resolve([])), [listId]);
  const [problem, setProblem] = useState<string | null>(null);

  if (list.loading || role.loading) return <Loading label="Loading the list" />;

  if (list.error) {
    return (
      <div className="space-y-4">
        <Failed error={list.error} onRetry={list.reload} />
        <Button variant="outline" onClick={() => navigate('/lists')}>Back to Lists</Button>
      </div>
    );
  }

  // A list the caller may not see comes back as null, exactly like one that
  // does not exist. The screen does not distinguish them, and neither does the
  // database — that is the point of the policy.
  if (!list.data) {
    return (
      <div className="flex flex-col items-center justify-center py-16">
        <h3 className="text-lg font-semibold">List not found</h3>
        <p className="text-sm text-muted-foreground mt-1">
          It may have been deleted, or it may not be shared with you.
        </p>
        <Button variant="outline" className="mt-4" onClick={() => navigate('/lists')}>
          Back to Lists
        </Button>
      </div>
    );
  }

  const theList = list.data;
  const myRole: ListRole = role.data ?? null;
  const canPlan = myRole === 'owner' || myRole === 'planner';
  const rows = items.data ?? [];
  const count = rows.length;
  const purchased = rows.filter(i => i.status === 'purchased' || i.status === 'substituted').length;
  const spent = rows.reduce(
    (sum, i) => sum + (i.actual_price ?? 0) * (i.purchased_quantity ?? i.quantity),
    0
  );
  const progress = count ? Math.round((purchased / count) * 100) : 0;

  const groupedItems = rows.reduce((acc, item) => {
    const category = item.product?.category?.name || 'Items';
    if (!acc[category]) acc[category] = [];
    acc[category].push(item);
    return acc;
  }, {} as Record<string, ShoppingListItem[]>);

  const reloadAll = () => {
    items.reload();
    list.reload();
  };

  const drop = async (itemId: string) => {
    setProblem(null);
    try {
      await removeItem(itemId);
      reloadAll();
    } catch (e) {
      setProblem((e as Error).message);
    }
  };

  const changeStatus = async (status: ShoppingList['status']) => {
    setProblem(null);
    try {
      await setListStatus(theList.id, status);
      list.reload();
    } catch (e) {
      setProblem((e as Error).message);
    }
  };

  const destroy = async () => {
    setProblem(null);
    try {
      await deleteList(theList.id);
      navigate('/lists');
    } catch (e) {
      setProblem((e as Error).message);
    }
  };

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header */}
      <div className="flex items-start gap-3">
        <Button variant="ghost" size="icon" className="h-11 w-11" aria-label="Back to Lists" onClick={() => navigate('/lists')}>
          <ChevronLeft className="w-5 h-5" />
        </Button>
        <div className="flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-2xl font-bold">{theList.name}</h1>
            <Badge variant={theList.status === 'shopping' ? 'success' : theList.status === 'completed' ? 'default' : 'info'}>
              {theList.status}
            </Badge>
          </div>
          {theList.description && (
            <p className="text-sm text-muted-foreground mt-1">{theList.description}</p>
          )}
        </div>
        <div className="flex gap-2 flex-wrap justify-end">
          {myRole === 'owner' && theList.status !== 'completed' && (
            <Button variant="outline" size="sm" onClick={() => changeStatus('completed')}>
              Mark completed
            </Button>
          )}
          {myRole === 'owner' && (
            <Button variant="outline" size="sm" onClick={destroy}>
              <Trash2 className="w-4 h-4 mr-1.5" />
              Delete
            </Button>
          )}
          {(theList.status === 'active' || theList.status === 'draft' || theList.status === 'shopping') && (
            <Button size="sm" asChild>
              <Link to={`/shopper/${theList.id}`}>
                <ShoppingCart className="w-4 h-4 mr-1.5" />
                Start Shopping
              </Link>
            </Button>
          )}
        </div>
      </div>

      {problem && (
        <Card className="border-accent/30 bg-accent/5">
          <CardContent className="p-3 text-sm text-accent">{problem}</CardContent>
        </Card>
      )}

      {/* Progress Summary */}
      <Card>
        <CardContent className="p-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div className="text-center">
              <p className="text-2xl font-bold">{count}</p>
              <p className="text-xs text-muted-foreground">Total Items</p>
            </div>
            <div className="text-center">
              <p className="text-2xl font-bold text-primary-700">{purchased}</p>
              <p className="text-xs text-muted-foreground">Bought</p>
            </div>
            <div className="text-center">
              <p className="text-2xl font-bold text-muted-foreground">{count - purchased}</p>
              <p className="text-xs text-muted-foreground">Remaining</p>
            </div>
            <div className="text-center">
              <p className="text-2xl font-bold text-primary-600">{formatBHD(spent)}</p>
              <p className="text-xs text-muted-foreground">Spent so far</p>
            </div>
          </div>
          <div className="mt-4">
            <div className="flex items-center justify-between text-xs text-muted-foreground mb-1">
              <span>Progress</span>
              <span>{progress}%</span>
            </div>
            <Progress value={progress} className="h-2" />
          </div>
        </CardContent>
      </Card>

      <MembersPanel listId={theList.id} role={myRole} onChanged={reloadAll} />

      {canPlan && <AddItemRow listId={theList.id} onAdded={reloadAll} />}

      {/* Items */}
      {items.error ? (
        <Failed error={items.error} onRetry={items.reload} />
      ) : items.loading && rows.length === 0 ? (
        <Loading label="Loading the items" />
      ) : rows.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12">
            <Package className="w-10 h-10 text-muted-foreground/50 mb-3" />
            <p className="text-sm text-muted-foreground">
              {canPlan ? 'Nothing on this list yet. Add the first item above.' : 'Nothing on this list yet.'}
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {Object.entries(groupedItems).map(([category, categoryItems]) => (
            <Card key={category}>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-semibold flex items-center gap-2">
                  <Package className="w-4 h-4 text-muted-foreground" />
                  {category}
                  <span className="text-xs font-normal text-muted-foreground">
                    ({categoryItems.filter(i => i.status === 'purchased').length}/{categoryItems.length})
                  </span>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {categoryItems.map(item => (
                  <div
                    key={item.id}
                    className={cn(
                      'flex items-center gap-3 p-3 rounded-lg border transition-colors',
                      item.status === 'purchased' ? 'bg-primary-50/50 border-primary-200' :
                      item.status === 'unavailable' ? 'bg-accent/5 border-accent/30' :
                      'border-border hover:bg-muted/50'
                    )}
                  >
                    {statusIcon(item.status)}
                    <div className="w-8 h-8 rounded-lg bg-muted flex items-center justify-center text-sm shrink-0">
                      {item.product?.category?.icon || <Package className="w-4 h-4 text-muted-foreground" aria-hidden="true" />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className={cn(
                        'text-sm font-medium',
                        item.status === 'purchased' && 'line-through text-muted-foreground'
                      )}>
                        {item.product?.name || item.custom_name}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Qty: {item.quantity} {item.unit}
                        {item.notes && ` • ${item.notes}`}
                        {item.replacement_text && ` • replaced with ${item.replacement_text}`}
                      </p>
                    </div>
                    <div className="text-right shrink-0 flex items-center gap-2">
                      <div>
                        {item.actual_price !== null ? (
                          <p className="text-sm font-semibold text-primary-600">{formatBHD(item.actual_price)}</p>
                        ) : item.max_price !== null ? (
                          <p className="text-xs text-muted-foreground">up to {formatBHD(item.max_price)}</p>
                        ) : null}
                        {statusBadge(item.status)}
                      </div>
                      {canPlan && (
                        <button
                          onClick={() => drop(item.id)}
                          className="text-muted-foreground hover:text-accent"
                          aria-label={`Remove ${item.product?.name || item.custom_name || 'item'}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

export function CreateListPage() {
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const handleCreate = async () => {
    if (!name.trim()) return;
    setBusy(true);
    setProblem(null);
    try {
      const created = await createList({ name, description: description.trim() || null });
      navigate(`/lists/${created.id}`);
    } catch (e) {
      setProblem((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="max-w-lg mx-auto space-y-6 animate-fade-in">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="icon" className="h-11 w-11" aria-label="Back to Lists" onClick={() => navigate('/lists')}>
          <ChevronLeft className="w-5 h-5" />
        </Button>
        <h1 className="text-2xl font-bold">Create Shopping List</h1>
      </div>

      <Card>
        <CardContent className="p-6 space-y-4">
          <div>
            <label className="text-sm font-medium mb-1.5 block">List Name *</label>
            <Input
              placeholder="e.g., Weekly Groceries"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div>
            <label className="text-sm font-medium mb-1.5 block">Description</label>
            <textarea
              placeholder="Optional notes about this list..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm min-h-[80px] resize-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>
          {problem && <p className="text-sm text-accent">{problem}</p>}
          <Separator />
          <div className="flex gap-2 justify-end">
            <Button variant="outline" onClick={() => navigate('/lists')} disabled={busy}>Cancel</Button>
            <Button onClick={handleCreate} disabled={busy || !name.trim()}>
              <Plus className="w-4 h-4 mr-2" />
              {busy ? 'Creating…' : 'Create List'}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
