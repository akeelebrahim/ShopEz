import React, { useState } from 'react';
import { Link, useParams, useNavigate } from 'react-router-dom';
import {
  Plus, Search, MoreHorizontal, Copy, Share2, Archive,
  Trash2, Play, ChevronLeft, Users, Package, CheckCircle2,
  XCircle, Clock, AlertTriangle, ShoppingCart, Edit3
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { Separator } from '@/components/ui/separator';
import { cn, formatBHD, formatRelativeTime } from '@/lib/utils';
import { mockShoppingLists, mockShoppingListItems, mockListMembers, mockUser2 } from '@/lib/mock-data';
import type { ShoppingList, ShoppingListItem, ItemStatus } from '@/types';

function ShoppingListCard({ list }: { list: ShoppingList }) {
  const progress = list.item_count ? Math.round((list.purchased_count! / list.item_count) * 100) : 0;
  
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
              <div className="flex items-center gap-2">
                <h3 className="font-semibold text-sm truncate group-hover:text-primary-600 transition-colors">
                  {list.name}
                </h3>
                <Badge variant={statusVariant[list.status]}>{list.status}</Badge>
              </div>
              {list.description && (
                <p className="text-xs text-muted-foreground mt-0.5 truncate">{list.description}</p>
              )}
            </div>
          </div>
          
          <div className="mt-3 space-y-2">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>{list.purchased_count} of {list.item_count} items</span>
              <span>{progress}%</span>
            </div>
            <Progress value={progress} className="h-1.5" />
          </div>
          
          <div className="flex items-center justify-between mt-3 pt-3 border-t border-border">
            <span className="text-sm font-semibold">{formatBHD(list.estimated_total)}</span>
            <span className="text-xs text-muted-foreground">{formatRelativeTime(list.updated_at)}</span>
          </div>
        </CardContent>
      </Card>
    </Link>
  );
}

export function ShoppingListsPage() {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');

  const filteredLists = mockShoppingLists.filter(list => {
    if (searchQuery && !list.name.toLowerCase().includes(searchQuery.toLowerCase())) return false;
    if (statusFilter !== 'all' && list.status !== statusFilter) return false;
    return true;
  });

  return (
    <div className="space-y-4 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">My Shopping Lists</h1>
          <p className="text-sm text-muted-foreground">{mockShoppingLists.length} lists total</p>
        </div>
        <Button asChild>
          <Link to="/lists/new">
            <Plus className="w-4 h-4 mr-2" />
            Create List
          </Link>
        </Button>
      </div>

      {/* Filters */}
      <div className="flex gap-2 flex-wrap">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input
            placeholder="Search lists..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-9"
          />
        </div>
        <div className="flex gap-1.5">
          {['all', 'draft', 'active', 'shopping', 'completed'].map(status => (
            <button
              key={status}
              onClick={() => setStatusFilter(status)}
              className={cn(
                'px-3 py-2 rounded-lg text-xs font-medium transition-colors capitalize',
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

      {/* Lists Grid */}
      {filteredLists.length > 0 ? (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredLists.map(list => (
            <ShoppingListCard key={list.id} list={list} />
          ))}
        </div>
      ) : (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-16">
            <ShoppingCart className="w-12 h-12 text-muted-foreground/50 mb-4" />
            <h3 className="text-lg font-semibold mb-1">No shopping lists</h3>
            <p className="text-sm text-muted-foreground">Create your first shopping list to get started.</p>
            <Button className="mt-4" asChild>
              <Link to="/lists/new">
                <Plus className="w-4 h-4 mr-2" />
                Create List
              </Link>
            </Button>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

// Shopping List Detail Page
export function ShoppingListDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const list = mockShoppingLists.find(l => l.id === id);
  const items = mockShoppingListItems.filter(i => i.list_id === id);
  const members = mockListMembers.filter(m => m.list_id === id);

  if (!list) {
    return (
      <div className="flex flex-col items-center justify-center py-16">
        <h3 className="text-lg font-semibold">List not found</h3>
        <Button variant="outline" className="mt-4" onClick={() => navigate('/lists')}>
          Back to Lists
        </Button>
      </div>
    );
  }

  const progress = list.item_count ? Math.round((list.purchased_count! / list.item_count) * 100) : 0;

  const statusIcon = (status: ItemStatus) => {
    switch (status) {
      case 'purchased': return <CheckCircle2 className="w-4 h-4 text-green-600" />;
      case 'unavailable': return <XCircle className="w-4 h-4 text-red-600" />;
      case 'substituted': return <AlertTriangle className="w-4 h-4 text-amber-600" />;
      case 'skipped': return <XCircle className="w-4 h-4 text-slate-400" />;
      default: return <Clock className="w-4 h-4 text-slate-400" />;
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

  // Group items by category
  const groupedItems = items.reduce((acc, item) => {
    const category = item.product?.category?.name || 'Other';
    if (!acc[category]) acc[category] = [];
    acc[category].push(item);
    return acc;
  }, {} as Record<string, ShoppingListItem[]>);

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header */}
      <div className="flex items-start gap-3">
        <Button variant="ghost" size="icon" onClick={() => navigate('/lists')}>
          <ChevronLeft className="w-5 h-5" />
        </Button>
        <div className="flex-1">
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold">{list.name}</h1>
            <Badge variant={list.status === 'shopping' ? 'success' : list.status === 'completed' ? 'default' : 'info'}>
              {list.status}
            </Badge>
          </div>
          {list.description && (
            <p className="text-sm text-muted-foreground mt-1">{list.description}</p>
          )}
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm">
            <Share2 className="w-4 h-4 mr-1.5" />
            Share
          </Button>
          {(list.status === 'active' || list.status === 'draft') && (
            <Button size="sm" asChild>
              <Link to={`/shopper/${list.id}`}>
                <Play className="w-4 h-4 mr-1.5" />
                Start Shopping
              </Link>
            </Button>
          )}
        </div>
      </div>

      {/* Progress Summary */}
      <Card>
        <CardContent className="p-4">
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
            <div className="text-center">
              <p className="text-2xl font-bold">{list.item_count}</p>
              <p className="text-xs text-muted-foreground">Total Items</p>
            </div>
            <div className="text-center">
              <p className="text-2xl font-bold text-green-600">{list.purchased_count}</p>
              <p className="text-xs text-muted-foreground">Purchased</p>
            </div>
            <div className="text-center">
              <p className="text-2xl font-bold text-slate-400">{list.item_count! - list.purchased_count!}</p>
              <p className="text-xs text-muted-foreground">Remaining</p>
            </div>
            <div className="text-center">
              <p className="text-2xl font-bold">{formatBHD(list.estimated_total)}</p>
              <p className="text-xs text-muted-foreground">Estimated</p>
            </div>
            <div className="text-center">
              <p className="text-2xl font-bold text-primary-600">{formatBHD(list.actual_total)}</p>
              <p className="text-xs text-muted-foreground">Actual</p>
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

      {/* Members */}
      <Card>
        <CardContent className="p-4">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold flex items-center gap-2">
              <Users className="w-4 h-4" />
              Members
            </h3>
          </div>
          <div className="flex items-center gap-3">
            {members.map(member => (
              <div key={member.id} className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-muted">
                <div className="w-6 h-6 rounded-full bg-primary-100 flex items-center justify-center text-xs font-medium text-primary-700">
                  {member.user?.display_name?.[0]}
                </div>
                <span className="text-xs font-medium">{member.user?.display_name}</span>
                <Badge variant="secondary" className="text-[10px]">{member.role}</Badge>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Items by Category */}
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
                    item.status === 'purchased' ? 'bg-green-50/50 border-green-100' :
                    item.status === 'unavailable' ? 'bg-red-50/50 border-red-100' :
                    'border-border hover:bg-muted/50'
                  )}
                >
                  {statusIcon(item.status)}
                  <div className="w-8 h-8 rounded-lg bg-muted flex items-center justify-center text-sm shrink-0">
                    {item.product?.category?.icon || '📦'}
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
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    {item.actual_price ? (
                      <p className="text-sm font-semibold text-primary-600">{formatBHD(item.actual_price)}</p>
                    ) : (
                      <p className="text-sm text-muted-foreground">{formatBHD(item.price_snapshot?.estimated_price || 0)}</p>
                    )}
                    {statusBadge(item.status)}
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}

// Create New Shopping List Page
export function CreateListPage() {
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');

  const handleCreate = () => {
    if (!name.trim()) return;
    // In production, this would create via Supabase
    navigate('/lists');
  };

  return (
    <div className="max-w-lg mx-auto space-y-6 animate-fade-in">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="icon" onClick={() => navigate('/lists')}>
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
              className="flex w-full rounded-md border border-input bg-white px-3 py-2 text-sm min-h-[80px] resize-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>
          <Separator />
          <div className="flex gap-2 justify-end">
            <Button variant="outline" onClick={() => navigate('/lists')}>Cancel</Button>
            <Button onClick={handleCreate} disabled={!name.trim()}>
              <Plus className="w-4 h-4 mr-2" />
              Create List
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
