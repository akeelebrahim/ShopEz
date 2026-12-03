import React, { useState, useMemo } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  ChevronLeft, CheckCircle2, XCircle, AlertTriangle, SkipForward,
  ShoppingCart, Package, ArrowRight, RotateCcw, MessageSquare
} from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { cn, formatBHD } from '@/lib/utils';
import { mockShoppingLists, mockShoppingListItems } from '@/lib/mock-data';
import type { ShoppingListItem, ItemStatus } from '@/types';

interface PurchaseDialogProps {
  item: ShoppingListItem;
  onConfirm: (data: { actualPrice: number; actualQty: number; notes: string; replacement: string }) => void;
  onCancel: () => void;
}

function PurchaseDialog({ item, onConfirm, onCancel }: PurchaseDialogProps) {
  const [actualPrice, setActualPrice] = useState(item.price_snapshot?.estimated_price?.toString() || '');
  const [actualQty, setActualQty] = useState(item.quantity.toString());
  const [notes, setNotes] = useState('');
  const [replacement, setReplacement] = useState('');

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
      <div className="absolute inset-0 bg-black/50" onClick={onCancel} />
      <div className="relative w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl p-6 space-y-4 animate-fade-in">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-xl bg-green-100 flex items-center justify-center">
            <CheckCircle2 className="w-6 h-6 text-green-600" />
          </div>
          <div>
            <h3 className="font-semibold">{item.product?.name || item.custom_name}</h3>
            <p className="text-sm text-muted-foreground">Mark as purchased</p>
          </div>
        </div>

        <div className="space-y-3">
          <div>
            <label className="text-xs font-medium text-muted-foreground mb-1 block">Actual Price (BHD)</label>
            <Input
              type="number"
              step="0.001"
              value={actualPrice}
              onChange={(e) => setActualPrice(e.target.value)}
              placeholder="0.000"
              className="text-lg font-semibold h-12"
            />
            {item.price_snapshot?.estimated_price && (
              <p className="text-xs text-muted-foreground mt-1">
                Estimated: {formatBHD(item.price_snapshot.estimated_price)}
              </p>
            )}
          </div>

          <div>
            <label className="text-xs font-medium text-muted-foreground mb-1 block">Actual Quantity</label>
            <Input
              type="number"
              step="0.001"
              value={actualQty}
              onChange={(e) => setActualQty(e.target.value)}
              className="text-lg font-semibold h-12"
            />
            <p className="text-xs text-muted-foreground mt-1">Requested: {item.quantity} {item.unit}</p>
          </div>

          <div>
            <label className="text-xs font-medium text-muted-foreground mb-1 block">Replacement (if different product)</label>
            <Input
              value={replacement}
              onChange={(e) => setReplacement(e.target.value)}
              placeholder="e.g., Different brand/size"
            />
          </div>

          <div>
            <label className="text-xs font-medium text-muted-foreground mb-1 block">Notes</label>
            <Input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional notes..."
            />
          </div>
        </div>

        <div className="flex gap-2 pt-2">
          <Button variant="outline" className="flex-1" onClick={onCancel}>Cancel</Button>
          <Button
            className="flex-1"
            onClick={() => onConfirm({
              actualPrice: parseFloat(actualPrice) || 0,
              actualQty: parseFloat(actualQty) || item.quantity,
              notes,
              replacement,
            })}
          >
            <CheckCircle2 className="w-4 h-4 mr-2" />
            Confirm
          </Button>
        </div>
      </div>
    </div>
  );
}

function ShopperProductCard({
  item,
  onStatusChange,
  onPurchase,
}: {
  item: ShoppingListItem;
  onStatusChange: (id: string, status: ItemStatus) => void;
  onPurchase: (item: ShoppingListItem) => void;
}) {
  const isPending = item.status === 'pending';

  return (
    <Card className={cn(
      'overflow-hidden transition-all',
      item.status === 'purchased' && 'border-green-200 bg-green-50/30',
      item.status === 'unavailable' && 'border-red-200 bg-red-50/30',
      item.status === 'substituted' && 'border-amber-200 bg-amber-50/30',
      item.status === 'skipped' && 'border-slate-200 bg-slate-50/30 opacity-60',
    )}>
      <CardContent className="p-4">
        <div className="flex items-start gap-3">
          {/* Product Icon */}
          <div className="w-14 h-14 rounded-xl bg-muted flex items-center justify-center text-2xl shrink-0">
            {item.product?.category?.icon || '📦'}
          </div>

          {/* Product Info */}
          <div className="flex-1 min-w-0">
            <h3 className={cn(
              'font-semibold text-base leading-tight',
              item.status === 'purchased' && 'line-through text-muted-foreground'
            )}>
              {item.product?.name || item.custom_name}
            </h3>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 text-sm text-muted-foreground">
              <span>Qty: <strong className="text-foreground">{item.quantity} {item.unit}</strong></span>
              {item.preferred_brand && <span>Brand: {item.preferred_brand}</span>}
              <span className="font-semibold text-primary-600">
                ~{formatBHD(item.price_snapshot?.estimated_price || 0)}
              </span>
            </div>
            {item.notes && (
              <p className="text-xs text-muted-foreground mt-1 flex items-center gap-1">
                <MessageSquare className="w-3 h-3" />
                {item.notes}
              </p>
            )}
            {item.status === 'purchased' && item.actual_price && (
              <p className="text-sm font-semibold text-green-600 mt-1">
                Paid: {formatBHD(item.actual_price)}
                {item.purchased_quantity && item.purchased_quantity !== item.quantity && (
                  <span className="text-xs font-normal text-muted-foreground ml-2">
                    (Qty: {item.purchased_quantity})
                  </span>
                )}
              </p>
            )}
            {item.status === 'unavailable' && (
              <p className="text-sm text-red-600 mt-1 font-medium">Not available in store</p>
            )}
            {item.replacement_text && (
              <p className="text-sm text-amber-600 mt-1">
                Substituted: {item.replacement_text}
              </p>
            )}
          </div>

          {/* Status Badge */}
          {item.status !== 'pending' && (
            <div className="shrink-0">
              {item.status === 'purchased' && <CheckCircle2 className="w-6 h-6 text-green-600" />}
              {item.status === 'unavailable' && <XCircle className="w-6 h-6 text-red-600" />}
              {item.status === 'substituted' && <AlertTriangle className="w-6 h-6 text-amber-600" />}
              {item.status === 'skipped' && <SkipForward className="w-6 h-6 text-slate-400" />}
            </div>
          )}
        </div>

        {/* Action Buttons - Only show for pending items */}
        {isPending && (
          <div className="grid grid-cols-4 gap-2 mt-4">
            <button
              onClick={() => onPurchase(item)}
              className="flex flex-col items-center gap-1 p-3 rounded-xl bg-green-50 text-green-700 hover:bg-green-100 active:bg-green-200 transition-colors border border-green-200"
            >
              <CheckCircle2 className="w-5 h-5" />
              <span className="text-[10px] font-semibold">Bought</span>
            </button>
            <button
              onClick={() => onStatusChange(item.id, 'unavailable')}
              className="flex flex-col items-center gap-1 p-3 rounded-xl bg-red-50 text-red-700 hover:bg-red-100 active:bg-red-200 transition-colors border border-red-200"
            >
              <XCircle className="w-5 h-5" />
              <span className="text-[10px] font-semibold">Missing</span>
            </button>
            <button
              onClick={() => onStatusChange(item.id, 'substituted')}
              className="flex flex-col items-center gap-1 p-3 rounded-xl bg-amber-50 text-amber-700 hover:bg-amber-100 active:bg-amber-200 transition-colors border border-amber-200"
            >
              <AlertTriangle className="w-5 h-5" />
              <span className="text-[10px] font-semibold">Replace</span>
            </button>
            <button
              onClick={() => onStatusChange(item.id, 'skipped')}
              className="flex flex-col items-center gap-1 p-3 rounded-xl bg-slate-50 text-slate-600 hover:bg-slate-100 active:bg-slate-200 transition-colors border border-slate-200"
            >
              <SkipForward className="w-5 h-5" />
              <span className="text-[10px] font-semibold">Skip</span>
            </button>
          </div>
        )}

        {/* Undo button for completed items */}
        {item.status !== 'pending' && (
          <div className="mt-3 pt-3 border-t border-border">
            <button
              onClick={() => onStatusChange(item.id, 'pending')}
              className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Undo
            </button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function ShopperModePage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const list = mockShoppingLists.find(l => l.id === id);
  const [items, setItems] = useState<ShoppingListItem[]>(
    mockShoppingListItems.filter(i => i.list_id === id)
  );
  const [purchasingItem, setPurchasingItem] = useState<ShoppingListItem | null>(null);
  const [showCompleted, setShowCompleted] = useState(false);

  if (!list) {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen p-4">
        <h3 className="text-lg font-semibold">Shopping list not found</h3>
        <Button variant="outline" className="mt-4" onClick={() => navigate('/lists')}>
          Back to Lists
        </Button>
      </div>
    );
  }

  const pendingItems = items.filter(i => i.status === 'pending');
  const completedItems = items.filter(i => i.status !== 'pending');
  const purchasedCount = items.filter(i => i.status === 'purchased').length;
  const totalItems = items.length;
  const progress = totalItems > 0 ? Math.round((purchasedCount / totalItems) * 100) : 0;
  const runningTotal = items
    .filter(i => i.status === 'purchased' && i.actual_price)
    .reduce((sum, i) => sum + (i.actual_price! * (i.purchased_quantity || i.quantity)), 0);

  // Group by category
  const groupedPending = pendingItems.reduce((acc, item) => {
    const category = item.product?.category?.name || 'Other';
    if (!acc[category]) acc[category] = [];
    acc[category].push(item);
    return acc;
  }, {} as Record<string, ShoppingListItem[]>);

  const handleStatusChange = (itemId: string, status: ItemStatus) => {
    setItems(prev => prev.map(item =>
      item.id === itemId ? { ...item, status } : item
    ));
  };

  const handlePurchase = (item: ShoppingListItem) => {
    setPurchasingItem(item);
  };

  const handlePurchaseConfirm = (data: { actualPrice: number; actualQty: number; notes: string; replacement: string }) => {
    if (purchasingItem) {
      setItems(prev => prev.map(item =>
        item.id === purchasingItem.id
          ? {
              ...item,
              status: data.replacement ? 'substituted' as ItemStatus : 'purchased' as ItemStatus,
              actual_price: data.actualPrice,
              purchased_quantity: data.actualQty,
              shopper_notes: data.notes || null,
              replacement_text: data.replacement || null,
            }
          : item
      ));
      setPurchasingItem(null);
    }
  };

  const allDone = pendingItems.length === 0;

  return (
    <div className="min-h-screen bg-muted/30 pb-24">
      {/* Shopper Header */}
      <div className="sticky top-0 z-30 bg-white border-b border-border shadow-sm">
        <div className="flex items-center gap-3 px-4 h-14">
          <Button variant="ghost" size="icon" onClick={() => navigate(`/lists/${id}`)}>
            <ChevronLeft className="w-5 h-5" />
          </Button>
          <div className="flex-1 min-w-0">
            <h1 className="font-semibold text-sm truncate">{list.name}</h1>
            <p className="text-xs text-muted-foreground">{purchasedCount} of {totalItems} items</p>
          </div>
          <div className="text-right">
            <p className="text-sm font-bold text-primary-600">{formatBHD(runningTotal)}</p>
            <p className="text-[10px] text-muted-foreground">spent so far</p>
          </div>
        </div>
        <div className="px-4 pb-2">
          <Progress value={progress} className="h-1.5" />
        </div>
      </div>

      {/* Completion Banner */}
      {allDone && (
        <div className="mx-4 mt-4 p-4 rounded-xl bg-green-50 border border-green-200 text-center">
          <CheckCircle2 className="w-10 h-10 text-green-600 mx-auto mb-2" />
          <h3 className="font-semibold text-green-800">All items processed!</h3>
          <p className="text-sm text-green-600 mt-1">
            Total spent: {formatBHD(runningTotal)}
          </p>
          <Button className="mt-3" onClick={() => navigate(`/lists/${id}`)}>
            View Summary <ArrowRight className="w-4 h-4 ml-2" />
          </Button>
        </div>
      )}

      {/* Items by Category */}
      <div className="p-4 space-y-4">
        {Object.entries(groupedPending).map(([category, categoryItems]) => (
          <div key={category}>
            <h2 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2 flex items-center gap-2">
              <Package className="w-3.5 h-3.5" />
              {category}
              <span className="text-primary-600">({categoryItems.length})</span>
            </h2>
            <div className="space-y-2">
              {categoryItems.map(item => (
                <ShopperProductCard
                  key={item.id}
                  item={item}
                  onStatusChange={handleStatusChange}
                  onPurchase={handlePurchase}
                />
              ))}
            </div>
          </div>
        ))}

        {/* Completed Items (collapsible) */}
        {completedItems.length > 0 && (
          <div>
            <button
              onClick={() => setShowCompleted(!showCompleted)}
              className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2 flex items-center gap-2 w-full"
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-green-600" />
              Completed ({completedItems.length})
              <span className="ml-auto">{showCompleted ? '▼' : '▶'}</span>
            </button>
            {showCompleted && (
              <div className="space-y-2">
                {completedItems.map(item => (
                  <ShopperProductCard
                    key={item.id}
                    item={item}
                    onStatusChange={handleStatusChange}
                    onPurchase={handlePurchase}
                  />
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Sticky Bottom Summary */}
      <div className="fixed bottom-16 lg:bottom-0 left-0 right-0 lg:left-64 bg-white border-t border-border shadow-lg z-20">
        <div className="flex items-center justify-between px-4 py-3">
          <div>
            <p className="text-xs text-muted-foreground">Running Total</p>
            <p className="text-xl font-bold text-primary-600">{formatBHD(runningTotal)}</p>
          </div>
          <div className="flex items-center gap-4 text-center">
            <div>
              <p className="text-lg font-bold text-green-600">{purchasedCount}</p>
              <p className="text-[10px] text-muted-foreground">Bought</p>
            </div>
            <div className="w-px h-8 bg-border" />
            <div>
              <p className="text-lg font-bold text-slate-400">{pendingItems.length}</p>
              <p className="text-[10px] text-muted-foreground">Left</p>
            </div>
          </div>
        </div>
      </div>

      {/* Purchase Dialog */}
      {purchasingItem && (
        <PurchaseDialog
          item={purchasingItem}
          onConfirm={handlePurchaseConfirm}
          onCancel={() => setPurchasingItem(null)}
        />
      )}
    </div>
  );
}
