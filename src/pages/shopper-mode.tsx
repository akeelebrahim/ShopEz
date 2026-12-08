// ===========================================
// Shopper mode, against the real database
// ===========================================
//
// This is the shopper's screen, and recording a purchase is the shopper's one
// write. Every button here goes through `recordPurchase`, which touches only
// the shopper's own columns; the `protect_list_item_plan_fields` trigger
// refuses anything else, so a mistake here is refused by the database rather
// than silently changing the plan.
//
// Nothing is kept in component state as if it had been saved. Each action
// writes, then reloads, so what is on screen is what the database holds. A
// refusal — including one caused by access being revoked mid-shop — is shown
// against the item rather than swallowed.
//
// The price the shopper types is parsed by `parseBhd`, which rejects an
// ambiguous amount instead of guessing. "0.650" is 650 fils, never 650 dinars.

import React, { useEffect, useRef, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { motion, useMotionValue, useTransform, type PanInfo } from 'framer-motion';
import {
  ChevronLeft, ChevronDown, CheckCircle2, XCircle, AlertTriangle, SkipForward,
  Package, ArrowRight, RotateCcw, MessageSquare, Loader2
} from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { Celebrate } from '@/components/ui/celebrate';
import { ListSkeleton } from '@/components/ui/skeleton';
import { haptic } from '@/lib/haptics';
import { cn, formatBHD } from '@/lib/utils';
import { parseBhd, filsToBhd, type MoneyFailureReason } from '@/lib/money';
import { useAsync } from '@/lib/use-async';
import { getList, getListRole, listItems, recordPurchase, type ListRole } from '@/lib/lists';
import type { ShoppingListItem, ItemStatus } from '@/types';

/** What to tell the shopper when a typed price cannot be read. */
const PRICE_PROBLEM: Record<MoneyFailureReason, string> = {
  empty: 'Enter the price you paid.',
  'no-digits': 'That has no digits in it.',
  'not-finite': 'That is not a number.',
  negative: 'A price cannot be negative.',
  'unsupported-currency': 'Prices are in Bahraini dinars.',
  'multiple-amounts': 'Enter one amount, not a range.',
  'ambiguous-separators': 'That could mean two different amounts. Write it as 1.500.',
  'too-many-decimals': 'Dinars have three decimal places, for example 0.650.',
  malformed: 'That does not read as an amount.',
  'out-of-range': 'That amount is too large.',
};

interface PurchaseOutcome {
  priceFils: number;
  quantity: number;
  notes: string;
  replacement: string;
}

function PurchaseDialog({
  item, busy, onConfirm, onCancel,
}: {
  item: ShoppingListItem;
  busy: boolean;
  onConfirm: (outcome: PurchaseOutcome) => void;
  onCancel: () => void;
}) {
  const [price, setPrice] = useState('');
  const [quantity, setQuantity] = useState(item.quantity.toString());
  const [notes, setNotes] = useState('');
  const [replacement, setReplacement] = useState('');
  const [problem, setProblem] = useState<string | null>(null);

  const confirm = () => {
    const parsed = parseBhd(price);
    if (!parsed.ok) {
      setProblem(PRICE_PROBLEM[parsed.reason]);
      return;
    }
    const qty = Number(quantity);
    if (!Number.isFinite(qty) || qty <= 0) {
      setProblem('Enter how much you actually bought.');
      return;
    }
    setProblem(null);
    onConfirm({ priceFils: parsed.value.fils, quantity: qty, notes, replacement });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onCancel]);

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
      <div className="absolute inset-0 bg-foreground/50" onClick={busy ? undefined : onCancel} />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="purchase-title"
        className="relative w-full sm:max-w-md max-h-[92dvh] overflow-y-auto bg-background rounded-t-2xl sm:rounded-2xl p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] space-y-4 animate-fade-in"
      >
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-xl bg-success-100 flex items-center justify-center">
            <CheckCircle2 className="w-6 h-6 text-success-700" />
          </div>
          <div>
            <h3 id="purchase-title" className="font-semibold">{item.product?.name || item.custom_name}</h3>
            <p className="text-sm text-muted-foreground">Record what you paid</p>
          </div>
        </div>

        <div className="space-y-3">
          <div>
            <label className="text-xs font-medium text-muted-foreground mb-1 block" htmlFor="paid-price">
              Price paid (BHD)
            </label>
            <Input
              id="paid-price"
              inputMode="decimal"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              placeholder="0.000"
              className="text-lg font-semibold h-12"
            />
            {item.max_price !== null && (
              <p className="text-xs text-muted-foreground mt-1">
                The planner set a cap of {formatBHD(item.max_price)}.
              </p>
            )}
          </div>

          <div>
            <label className="text-xs font-medium text-muted-foreground mb-1 block" htmlFor="paid-qty">
              Quantity bought
            </label>
            <Input
              id="paid-qty"
              type="number"
              step="any"
              min="0"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              className="text-lg font-semibold h-12"
            />
            <p className="text-xs text-muted-foreground mt-1">Asked for: {item.quantity} {item.unit}</p>
          </div>

          <div>
            <label className="text-xs font-medium text-muted-foreground mb-1 block" htmlFor="replacement">
              Replacement, if you bought something different
            </label>
            <Input
              id="replacement"
              value={replacement}
              onChange={(e) => setReplacement(e.target.value)}
              placeholder="e.g., different brand or size"
              className="h-12 text-base"
            />
          </div>

          <div>
            <label className="text-xs font-medium text-muted-foreground mb-1 block" htmlFor="shopper-notes">
              Notes
            </label>
            <Input
              id="shopper-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional notes..."
              className="h-12 text-base"
            />
          </div>
        </div>

        {problem && <p className="text-sm text-accent">{problem}</p>}

        <div className="flex gap-2 pt-2">
          <Button variant="outline" className="flex-1" onClick={onCancel} disabled={busy}>Cancel</Button>
          <Button className="flex-1" onClick={confirm} disabled={busy}>
            {busy ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <CheckCircle2 className="w-4 h-4 mr-2" />}
            {busy ? 'Saving…' : 'Confirm'}
          </Button>
        </div>
      </div>
    </div>
  );
}

/** How far, in px, a card must be dragged sideways to count as a decision. */
const SWIPE_DISTANCE = 96;

function ShopperProductCard({
  item, busy, problem, canRecord, onStatusChange, onPurchase,
}: {
  item: ShoppingListItem;
  busy: boolean;
  problem: string | null;
  canRecord: boolean;
  onStatusChange: (id: string, status: ItemStatus) => void;
  onPurchase: (item: ShoppingListItem) => void;
}) {
  const isPending = item.status === 'pending';
  const canSwipe = isPending && canRecord && !busy;

  const x = useMotionValue(0);
  const buyOpacity = useTransform(x, [0, SWIPE_DISTANCE], [0, 1]);
  const skipOpacity = useTransform(x, [-SWIPE_DISTANCE, 0], [1, 0]);

  // Only pop the status icon when the status changes after mount, not for
  // items that were already settled when the page loaded.
  const statusOnMount = useRef(item.status);
  const statusChanged = statusOnMount.current !== item.status;

  // Tracks which side of the decision threshold the finger is on, so the tick
  // fires once when it is crossed rather than on every drag frame.
  const pastThreshold = useRef(false);

  function handleDrag(_event: unknown, info: PanInfo) {
    const past = Math.abs(info.offset.x) > SWIPE_DISTANCE;
    if (past && !pastThreshold.current) haptic('tick');
    pastThreshold.current = past;
  }

  function handleDragEnd(_event: unknown, info: PanInfo) {
    pastThreshold.current = false;
    if (info.offset.x > SWIPE_DISTANCE) {
      haptic('success');
      onPurchase(item);
    } else if (info.offset.x < -SWIPE_DISTANCE) {
      haptic('soft');
      onStatusChange(item.id, 'skipped');
    }
  }

  return (
    <div className="relative rounded-2xl">
      {canSwipe && (
        <div aria-hidden="true" className="absolute inset-0 overflow-hidden rounded-2xl">
          <motion.div
            style={{ opacity: buyOpacity }}
            className="absolute inset-0 flex items-center justify-start gap-2 bg-success-100 pl-5 text-sm font-semibold text-success-700"
          >
            <CheckCircle2 className="w-6 h-6" />
            Bought
          </motion.div>
          <motion.div
            style={{ opacity: skipOpacity }}
            className="absolute inset-0 flex items-center justify-end gap-2 bg-muted pr-5 text-sm font-semibold text-muted-foreground"
          >
            Skip
            <SkipForward className="w-6 h-6" />
          </motion.div>
        </div>
      )}
      <motion.div
        style={{ x, touchAction: 'pan-y' }}
        drag={canSwipe ? 'x' : false}
        dragConstraints={{ left: 0, right: 0 }}
        dragElastic={0.45}
        dragSnapToOrigin
        onDrag={handleDrag}
        onDragEnd={handleDragEnd}
        whileDrag={{ scale: 1.01 }}
        className="relative"
      >
    <Card className={cn(
      'overflow-hidden transition-all',
      item.status === 'purchased' && 'border-success-200 bg-success-50/50',
      item.status === 'unavailable' && 'border-accent/30 bg-accent/5',
      item.status === 'substituted' && 'border-warning/30 bg-warning/5',
      item.status === 'skipped' && 'border-border bg-muted/50 opacity-60',
    )}>
      <CardContent className="p-4">
        <div className="flex items-start gap-3">
          <div className="w-14 h-14 rounded-xl bg-muted flex items-center justify-center shrink-0">
            <Package className="w-6 h-6 text-muted-foreground" aria-hidden="true" />
          </div>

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
              {item.max_price !== null && (
                <span className="font-semibold text-success-600">up to {formatBHD(item.max_price)}</span>
              )}
            </div>
            {item.notes && (
              <p className="text-xs text-muted-foreground mt-1 flex items-center gap-1">
                <MessageSquare className="w-3 h-3" />
                {item.notes}
              </p>
            )}
            {item.actual_price !== null && (
              <p className="text-sm font-semibold text-success-700 mt-1">
                Paid: {formatBHD(item.actual_price)}
                {item.purchased_quantity !== null && item.purchased_quantity !== item.quantity && (
                  <span className="text-xs font-normal text-muted-foreground ml-2">
                    (Qty: {item.purchased_quantity})
                  </span>
                )}
              </p>
            )}
            {item.status === 'unavailable' && (
              <p className="text-sm text-accent mt-1 font-medium">Not available in store</p>
            )}
            {item.replacement_text && (
              <p className="text-sm text-warning mt-1">Substituted: {item.replacement_text}</p>
            )}
            {item.shopper_notes && (
              <p className="text-xs text-muted-foreground mt-1">{item.shopper_notes}</p>
            )}
          </div>

          <motion.div
            key={item.status}
            className="shrink-0"
            initial={statusChanged ? { scale: 0.3, rotate: -25, opacity: 0 } : false}
            animate={{ scale: 1, rotate: 0, opacity: 1 }}
            transition={{ type: 'spring', stiffness: 460, damping: 14 }}
          >
            {busy && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />}
            {!busy && item.status === 'purchased' && <CheckCircle2 className="w-6 h-6 text-success-700" />}
            {!busy && item.status === 'unavailable' && <XCircle className="w-6 h-6 text-accent" />}
            {!busy && item.status === 'substituted' && <AlertTriangle className="w-6 h-6 text-warning" />}
            {!busy && item.status === 'skipped' && <SkipForward className="w-6 h-6 text-muted-foreground" />}
          </motion.div>
        </div>

        {problem && <p className="text-sm text-accent mt-3">{problem}</p>}

        {isPending && canRecord && (
          <div className="grid grid-cols-4 gap-2 mt-4">
            <button
              onClick={() => onPurchase(item)}
              disabled={busy}
              className="flex min-h-16 flex-col items-center justify-center gap-1 px-1 rounded-xl bg-success-50 text-success-700 hover:bg-success-100 active:bg-success-200 transition-colors border border-success-200 disabled:opacity-50"
            >
              <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
              <span className="text-xs font-semibold">Bought</span>
            </button>
            <button
              onClick={() => onStatusChange(item.id, 'unavailable')}
              disabled={busy}
              className="flex min-h-16 flex-col items-center justify-center gap-1 px-1 rounded-xl bg-accent/10 text-accent hover:bg-accent/20 active:bg-accent/30 transition-colors border border-accent/30 disabled:opacity-50"
            >
              <XCircle className="w-5 h-5" aria-hidden="true" />
              <span className="text-xs font-semibold">Missing</span>
            </button>
            <button
              onClick={() => onPurchase(item)}
              disabled={busy}
              className="flex min-h-16 flex-col items-center justify-center gap-1 px-1 rounded-xl bg-warning/5 text-warning hover:bg-warning/10 active:bg-warning/20 transition-colors border border-warning/30 disabled:opacity-50"
            >
              <AlertTriangle className="w-5 h-5" aria-hidden="true" />
              <span className="text-xs font-semibold">Replace</span>
            </button>
            <button
              onClick={() => onStatusChange(item.id, 'skipped')}
              disabled={busy}
              className="flex min-h-16 flex-col items-center justify-center gap-1 px-1 rounded-xl bg-muted/50 text-muted-foreground hover:bg-muted active:bg-border transition-colors border border-border disabled:opacity-50"
            >
              <SkipForward className="w-5 h-5" aria-hidden="true" />
              <span className="text-xs font-semibold">Skip</span>
            </button>
          </div>
        )}

        {canSwipe && (
          <p className="mt-2 text-center text-xs text-muted-foreground lg:hidden">
            Swipe right to buy, left to skip
          </p>
        )}

        {!isPending && canRecord && (
          <div className="mt-3 pt-3 border-t border-border">
            <button
              onClick={() => onStatusChange(item.id, 'pending')}
              disabled={busy}
              className="flex min-h-11 items-center gap-1.5 pr-3 text-sm text-muted-foreground hover:text-foreground disabled:opacity-50"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Undo
            </button>
          </div>
        )}
      </CardContent>
    </Card>
      </motion.div>
    </div>
  );
}

export function ShopperModePage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const listId = id ?? '';

  const list = useAsync(() => (listId ? getList(listId) : Promise.resolve(null)), [listId]);
  const role = useAsync<ListRole>(() => (listId ? getListRole(listId) : Promise.resolve(null)), [listId]);
  const items = useAsync(() => (listId ? listItems(listId) : Promise.resolve([])), [listId]);

  const [purchasingItem, setPurchasingItem] = useState<ShoppingListItem | null>(null);
  const [showCompleted, setShowCompleted] = useState(false);
  const [busyItem, setBusyItem] = useState<string | null>(null);
  const [problems, setProblems] = useState<Record<string, string>>({});

  if (list.loading || role.loading) {
    return (
      <div className="mx-auto max-w-2xl p-4 pt-8">
        <ListSkeleton rows={4} label="Loading the list" />
      </div>
    );
  }

  if (list.error) {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen p-4 text-center">
        <h3 className="text-lg font-semibold">That did not load</h3>
        <p className="text-sm text-muted-foreground mt-1 break-words max-w-sm">{list.error}</p>
        <div className="flex gap-2 mt-4">
          <Button variant="outline" onClick={list.reload}>Try again</Button>
          <Button variant="outline" onClick={() => navigate('/lists')}>Back to Lists</Button>
        </div>
      </div>
    );
  }

  if (!list.data) {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen p-4 text-center">
        <h3 className="text-lg font-semibold">Shopping list not found</h3>
        <p className="text-sm text-muted-foreground mt-1">
          It may have been deleted, or it may no longer be shared with you.
        </p>
        <Button variant="outline" className="mt-4" onClick={() => navigate('/lists')}>
          Back to Lists
        </Button>
      </div>
    );
  }

  const theList = list.data;
  // Owner, planner and shopper may all record a purchase. Someone whose
  // membership was revoked mid-shop has no role, so the buttons go away — and
  // the write would be refused anyway.
  const canRecord = role.data !== null;
  const rows = items.data ?? [];

  const pendingItems = rows.filter(i => i.status === 'pending');
  const completedItems = rows.filter(i => i.status !== 'pending');
  const purchasedCount = rows.filter(i => i.status === 'purchased' || i.status === 'substituted').length;
  const totalItems = rows.length;
  const progress = totalItems > 0 ? Math.round((purchasedCount / totalItems) * 100) : 0;
  const runningTotal = rows.reduce(
    (sum, i) => sum + (i.actual_price ?? 0) * (i.purchased_quantity ?? i.quantity),
    0
  );

  const groupedPending = pendingItems.reduce((acc, item) => {
    const category = item.product?.category?.name || 'Items';
    if (!acc[category]) acc[category] = [];
    acc[category].push(item);
    return acc;
  }, {} as Record<string, ShoppingListItem[]>);

  const noteProblem = (itemId: string, message: string | null) =>
    setProblems(prev => {
      const next = { ...prev };
      if (message === null) delete next[itemId];
      else next[itemId] = message;
      return next;
    });

  /** Plain status changes: missing, skipped, and undo. No money involved. */
  const handleStatusChange = async (itemId: string, status: ItemStatus) => {
    setBusyItem(itemId);
    noteProblem(itemId, null);
    try {
      await recordPurchase(itemId, {
        status,
        purchasedQuantity: null,
        actualPrice: null,
        replacementText: null,
        shopperNotes: null,
      });
      items.reload();
    } catch (e) {
      noteProblem(itemId, (e as Error).message);
    } finally {
      setBusyItem(null);
    }
  };

  const handlePurchaseConfirm = async (outcome: PurchaseOutcome) => {
    const item = purchasingItem;
    if (!item) return;
    setBusyItem(item.id);
    noteProblem(item.id, null);
    try {
      await recordPurchase(item.id, {
        // A different product bought in place of the asked-for one is a
        // substitution, not a straight purchase.
        status: outcome.replacement.trim() ? 'substituted' : 'purchased',
        purchasedQuantity: outcome.quantity,
        // Stored as exact dinars with three decimals. The fils value is the
        // one that was parsed and checked; this is the same number, written
        // the way the column holds it.
        actualPrice: filsToBhd(outcome.priceFils),
        replacementText: outcome.replacement.trim() || null,
        shopperNotes: outcome.notes.trim() || null,
      });
      setPurchasingItem(null);
      items.reload();
    } catch (e) {
      noteProblem(item.id, (e as Error).message);
      setPurchasingItem(null);
    } finally {
      setBusyItem(null);
    }
  };

  const allDone = totalItems > 0 && pendingItems.length === 0;

  return (
    <div className="min-h-screen bg-muted/30 pb-24">
      {/* Shopper Header */}
      <div className="sticky top-0 z-30 bg-background border-b border-border shadow-sm pt-[env(safe-area-inset-top)]">
        <div className="flex items-center gap-3 px-4 h-14">
          <Button
            variant="ghost"
            size="icon"
            className="h-11 w-11 -ml-2"
            aria-label="Back to the list"
            onClick={() => navigate(`/lists/${listId}`)}
          >
            <ChevronLeft className="w-5 h-5" />
          </Button>
          <div className="flex-1 min-w-0">
            <h1 className="font-semibold text-sm truncate">{theList.name}</h1>
            <p className="text-xs text-muted-foreground">{purchasedCount} of {totalItems} items</p>
          </div>
          <div className="text-right">
            <p className="text-sm font-bold text-success-600">{formatBHD(runningTotal)}</p>
            <p className="text-xs text-muted-foreground">spent so far</p>
          </div>
        </div>
        <div className="px-4 pb-2">
          <Progress value={progress} className="h-1.5" />
        </div>
      </div>

      {!canRecord && (
        <div className="mx-4 mt-4 p-4 rounded-xl bg-warning/5 border border-warning/30 text-sm text-warning">
          You can see this list but are not a member of it any more, so you cannot record purchases.
        </div>
      )}

      {items.error && (
        <div className="mx-4 mt-4 p-4 rounded-xl bg-accent/10 border border-accent/30 text-sm text-accent flex items-center justify-between gap-3">
          <span className="break-words">{items.error}</span>
          <Button variant="outline" size="sm" onClick={items.reload}>Try again</Button>
        </div>
      )}

      {allDone && (
        <div className="mx-4 mt-4 p-4 rounded-xl bg-success-50 border border-success-200 text-center">
          <Celebrate />
          <CheckCircle2 className="w-10 h-10 text-success-700 mx-auto mb-2" />
          <h3 className="font-semibold text-success-700">Every item is dealt with</h3>
          <p className="text-sm text-success-700 mt-1">Total spent: {formatBHD(runningTotal)}</p>
          <Button className="mt-3" onClick={() => navigate(`/lists/${listId}`)}>
            View Summary <ArrowRight className="w-4 h-4 ml-2" />
          </Button>
        </div>
      )}

      {items.loading && rows.length === 0 && (
        <ListSkeleton rows={4} label="Loading the items" />
      )}

      {!items.loading && totalItems === 0 && !items.error && (
        <div className="flex flex-col items-center justify-center py-16 px-4 text-center">
          <Package className="w-10 h-10 text-muted-foreground/50 mb-3" />
          <p className="text-sm text-muted-foreground">
            There is nothing on this list to shop for yet.
          </p>
        </div>
      )}

      {/* Items by Category */}
      <div className="p-4 space-y-4">
        {Object.entries(groupedPending).map(([category, categoryItems]) => (
          <div key={category}>
            <h2 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2 flex items-center gap-2">
              <Package className="w-3.5 h-3.5" />
              {category}
              <span className="text-success-600">({categoryItems.length})</span>
            </h2>
            <div className="space-y-2">
              {categoryItems.map(item => (
                <ShopperProductCard
                  key={item.id}
                  item={item}
                  busy={busyItem === item.id}
                  problem={problems[item.id] ?? null}
                  canRecord={canRecord}
                  onStatusChange={handleStatusChange}
                  onPurchase={setPurchasingItem}
                />
              ))}
            </div>
          </div>
        ))}

        {completedItems.length > 0 && (
          <div>
            <button
              onClick={() => setShowCompleted(!showCompleted)}
              className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-1 flex min-h-11 items-center gap-2 w-full"
              aria-expanded={showCompleted}
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-success-700" aria-hidden="true" />
              Done ({completedItems.length})
              <ChevronDown
                className={cn('ml-auto w-4 h-4 transition-transform', !showCompleted && '-rotate-90')}
                aria-hidden="true"
              />
            </button>
            {showCompleted && (
              <div className="space-y-2">
                {completedItems.map(item => (
                  <ShopperProductCard
                    key={item.id}
                    item={item}
                    busy={busyItem === item.id}
                    problem={problems[item.id] ?? null}
                    canRecord={canRecord}
                    onStatusChange={handleStatusChange}
                    onPurchase={setPurchasingItem}
                  />
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Sticky Bottom Summary */}
      <div className="fixed bottom-16 lg:bottom-0 left-0 right-0 lg:left-64 bg-background border-t border-border shadow-lg z-20">
        <div className="flex items-center justify-between px-4 py-3">
          <div>
            <p className="text-xs text-muted-foreground">Running Total</p>
            <p className="text-xl font-bold text-success-600">{formatBHD(runningTotal)}</p>
          </div>
          <div className="flex items-center gap-4 text-center">
            <div>
              <p className="text-lg font-bold text-success-700">{purchasedCount}</p>
              <p className="text-xs text-muted-foreground">Bought</p>
            </div>
            <div className="w-px h-8 bg-border" />
            <div>
              <p className="text-lg font-bold text-muted-foreground">{pendingItems.length}</p>
              <p className="text-xs text-muted-foreground">Left</p>
            </div>
          </div>
        </div>
      </div>

      {purchasingItem && (
        <PurchaseDialog
          item={purchasingItem}
          busy={busyItem === purchasingItem.id}
          onConfirm={handlePurchaseConfirm}
          onCancel={() => setPurchasingItem(null)}
        />
      )}
    </div>
  );
}
