import { createFileRoute, Link, useSearch } from '@tanstack/react-router';
import { supabase } from '@/integrations/supabase/client';
import { useState, useEffect, useCallback } from 'react';
import { requireStaffAuth } from '@/lib/auth-guard';
import { 
  Wallet, 
  ArrowUpRight, 
  ArrowDownLeft, 
  Clock, 
  CheckCircle2, 
  AlertTriangle, 
  XCircle, 
  History, 
  TrendingUp, 
  Receipt, 
  DollarSign, 
  Lock, 
  Unlock,
  Plus,
  Printer,
  Share2,
  MessageSquare,
  Image as ImageIcon,
  Pencil,
  Trash2,
  HardDrive,
  Broom,
  ShieldCheck
} from 'lucide-react';
import { toast } from 'sonner';
import { printOrderDirectThermal } from '@/lib/printer-connector';
import { toBlob, toPng } from 'html-to-image';
import { AddExpenseModal } from '@/components/AddExpenseModal';
import { EditExpenseModal, extractReceiptUrlFromNotes, extractCleanDescriptionFromNotes } from '@/components/EditExpenseModal';
import { StorageManagementCard } from '@/components/StorageManagementCard';
import { AuditLogsFeed } from '@/components/AuditLogsFeed';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';

import { ReopenRegisterModal } from '@/components/ReopenRegisterModal';
import { getActiveStaffUser } from '@/lib/staff-access-config';
import { Skeleton } from '@/components/ui/skeleton';
import { getFriendlyErrorMessage } from '@/lib/error-utils';

interface CashManagementSearch {
  reason?: string | undefined;
}

export const Route = createFileRoute('/cash-management')({
  ssr: false,
  validateSearch: (search: Record<string, unknown>): CashManagementSearch => {
    return {
      reason: search['reason'] ? String(search['reason']) : undefined,
    };
  },
  beforeLoad: async ({ context, location }) => {
    return await requireStaffAuth(location, context.auth);
  },
  component: CashManagementPage,
});

export function CashManagementPage() {
  const searchParams = useSearch({ strict: false }) as any;
  const [dailyCash, setDailyCash] = useState<any | null>(null);
  const [transactions, setTransactions] = useState<any[]>([]);
  const [pastSessions, setPastSessions] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [userId, setUserId] = useState<string | null>(null);
  const [storeId, setStoreId] = useState<string | null>(null);
  const [staffName, setStaffName] = useState<string>(() => {
    const active = getActiveStaffUser();
    return active?.name || 'Staff';
  });
  const [openStaffNameInput, setOpenStaffNameInput] = useState<string>(() => {
    const active = getActiveStaffUser();
    return active?.name || 'Admin Warung J&J';
  });

  // Dialog states
  const [isOpeningModal, setIsOpeningModal] = useState(false);
  const [isClosingModal, setIsClosingModal] = useState(false);
  const [isReopenModalOpen, setIsReopenModalOpen] = useState(false);
  const [isPrintModalOpen, setIsPrintModalOpen] = useState(false);
  const [isExpenseModalOpen, setIsExpenseModalOpen] = useState(false);
  const [txDateFilter, setTxDateFilter] = useState<'today' | 'yesterday' | 'week' | 'month' | 'custom'>('today');
  const [txCustomDate, setTxCustomDate] = useState<string>(() => new Date().toLocaleDateString('en-CA'));
  const [paymentBreakdown, setPaymentBreakdown] = useState({
    cash: 0,
    qr: 0,
    bank_transfer: 0,
    card: 0,
    totalAllSales: 0,
    orderCount: 0,
  });
  const [deletedOrders, setDeletedOrders] = useState<any[]>([]);
  const [unpaidTodayOrders, setUnpaidTodayOrders] = useState<any[]>([]);
  const [ackUnpaidBeforeClose, setAckUnpaidBeforeClose] = useState(false);
  const [markingPaidId, setMarkingPaidId] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const formatPaymentSource = (tx: any) => {
    const m = String(tx.payment_method || 'cash').toLowerCase();
    if (tx.is_split || m === 'split') return '✂️ Split Bill';
    if (m === 'qr' || m === 'duitnow' || m === 'ewallet') return '📱 DuitNow QR';
    if (m === 'bank_transfer' || m === 'transfer' || m === 'online') return '🏦 Transfer';
    if (m === 'card' || m === 'debit' || m === 'credit') return '💳 Card';
    return '💵 Cash';
  };

  // Expense Management & Storage Tab Navigation
  const [activeTab, setActiveTab] = useState<'register' | 'storage' | 'audit'>('register');
  const [editingExpense, setEditingExpense] = useState<any | null>(null);

  // Transaction Adjustment (Edit any past/today transaction with audit log)
  const [editingTx, setEditingTx] = useState<any | null>(null);
  const [editTxAmount, setEditTxAmount] = useState<string>('');
  const [editTxMethod, setEditTxMethod] = useState<'cash' | 'qr' | 'bank_transfer' | 'card' | 'split'>('cash');
  const [editTxSplitRows, setEditTxSplitRows] = useState<{ amount: number; method: 'cash' | 'qr' | 'bank_transfer' | 'card' }[]>([]);
  const [editTxCustomerName, setEditTxCustomerName] = useState<string>('');
  const [editTxTumpangId, setEditTxTumpangId] = useState<string | null>(null);
  const [editTxTumpangAmount, setEditTxTumpangAmount] = useState<string>('');
  const [editTxTumpangNote, setEditTxTumpangNote] = useState<string>('Gerai Minuman');
  const [editTxNotes, setEditTxNotes] = useState<string>('');
  const [editTxReason, setEditTxReason] = useState<string>('');
  const [isSavingTxEdit, setIsSavingTxEdit] = useState(false);
  const [isReprintingTx, setIsReprintingTx] = useState(false);
  const [deletingTx, setDeletingTx] = useState<any | null>(null);
  const [deleteTxReason, setDeleteTxReason] = useState<string>('');
  const [isDeletingTx, setIsDeletingTx] = useState(false);
  const [adjustmentLogs, setAdjustmentLogs] = useState<any[]>(() => {
    if (typeof window === 'undefined') return [];
    try {
      const raw = localStorage.getItem('warung_cash_adjustment_logs');
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  const openTxEditor = (tx: any) => {
    const amt = Number(tx.amount || 0);
    setEditingTx(tx);
    setEditTxAmount(String(amt.toFixed(2)));
    setEditTxMethod((tx.payment_method as any) || 'cash');
    const half = Number((amt / 2).toFixed(2));
    setEditTxSplitRows([
      { amount: half, method: 'cash' },
      { amount: Number((amt - half).toFixed(2)), method: 'qr' },
    ]);
    setEditTxCustomerName(tx.customer_name || '');
    if (tx.order_id) {
      const shortId = String(tx.order_id).slice(0, 8).toLowerCase();
      const existingTp = transactions.find(
        (t) => isTumpangTx(t) && (t.order_id === tx.order_id || String(t.notes || '').toLowerCase().includes(shortId))
      );
      if (existingTp) {
        setEditTxTumpangId(existingTp.id || null);
        setEditTxTumpangAmount(String(Number(existingTp.amount || 0).toFixed(2)));
        const m = String(existingTp.notes || '').match(/Tumpang Bayar\s*\(([^)]+)\)/i);
        setEditTxTumpangNote(m?.[1] || 'Gerai Minuman');
      } else {
        setEditTxTumpangId(null);
        setEditTxTumpangAmount('');
        setEditTxTumpangNote('Gerai Minuman');
      }
    } else {
      setEditTxTumpangId(null);
      setEditTxTumpangAmount('');
      setEditTxTumpangNote('Gerai Minuman');
    }
    setEditTxNotes(tx.notes ? tx.notes.replace(/\[RECEIPT_URL:\s*[^\]]+\]/, '').trim() : '');
    setEditTxReason('');
  };

  const handleReprintTxBill = async () => {
    if (!editingTx?.order_id) return;
    setIsReprintingTx(true);
    try {
      const { data: ordData, error: ordErr } = await supabase
        .from('orders')
        .select('*, order_items(*, menu_items(name))')
        .eq('id', editingTx.order_id)
        .maybeSingle();
      if (ordErr || !ordData) throw ordErr || new Error('Pesanan tidak ditemui.');

      const effectiveCustomerName = editTxCustomerName.trim() || (ordData as any).customer_name || null;
      if (editTxCustomerName.trim() && editTxCustomerName.trim() !== (ordData as any).customer_name) {
        await supabase.from('orders').update({ customer_name: editTxCustomerName.trim() }).eq('id', editingTx.order_id);
      }

      const itemsForPrint = ((ordData as any).order_items || []).map((i: any) => ({
        id: i.id,
        order_id: i.order_id,
        menu_item_id: i.menu_item_id,
        name: i.menu_items?.name || 'Item',
        price: Number(i.price_at_order) || 0,
        price_at_order: Number(i.price_at_order) || 0,
        quantity: Number(i.quantity) || 1,
        fulfillment_type: i.fulfillment_type,
        container_size: i.container_size,
        container_charge: i.container_charge,
        notes: i.notes,
      }));

      const orderForPrint = {
        ...ordData,
        total_amount: parseFloat(editTxAmount) || Number((ordData as any).total_amount) || 0,
        customer_name: effectiveCustomerName,
      };
      const storeObj = { name: 'Warung J&J', phone_number: '60172221784', phone_number_2: '60178284578' };
      const res = await printOrderDirectThermal(orderForPrint as any, storeObj, staffName || 'Admin', itemsForPrint);
      if (res.mode === 'bluetooth' || res.mode === 'usb') {
        toast.success(`Resit #${String(editingTx.order_id).slice(0, 8)} berjaya dicetak! 🖨️`);
      }
    } catch (err: any) {
      toast.error(err?.message || 'Gagal mencetak semula resit.');
    } finally {
      setIsReprintingTx(false);
    }
  };

  const handleSaveTxAdjustment = async () => {
    if (!editingTx) return;
    const newAmt = parseFloat(editTxAmount);
    if (Number.isNaN(newAmt) || newAmt < 0) {
      toast.error('Sila masukkan jumlah RM yang sah.');
      return;
    }
    if (!editTxReason.trim()) {
      toast.error('Sila masukkan sebab pelarasan (Audit Log).');
      return;
    }
    const isOrderTx = !!editingTx.order_id && editingTx.type === 'payment';
    if (isOrderTx && editTxMethod === 'split') {
      const splitSumCents = editTxSplitRows.reduce((s, r) => s + Math.round((Number(r.amount) || 0) * 100), 0);
      if (editTxSplitRows.length === 0 || splitSumCents !== Math.round(newAmt * 100)) {
        toast.error('Jumlah pecahan Split Bill mesti sama dengan Jumlah Baharu (RM).');
        return;
      }
    }
    setIsSavingTxEdit(true);
    try {
      const oldAmt = Number(editingTx.amount || 0);

      if (isOrderTx) {
        const updatePayload: { total_amount: number; payment_method: string; customer_name?: string | null } = {
          total_amount: Math.round(newAmt * 100) / 100,
          payment_method: editTxMethod === 'split' ? (editTxSplitRows[0]?.method || 'cash') : editTxMethod,
        };
        if (editTxCustomerName.trim()) {
          updatePayload.customer_name = editTxCustomerName.trim();
        }
        const { error } = await supabase
          .from('orders')
          .update(updatePayload)
          .eq('id', editingTx.order_id);
        if (error) throw error;

        if (editTxMethod === 'split') {
          await supabase.from('payments').delete().eq('order_id', editingTx.order_id);
          await supabase.from('payments').insert(
            editTxSplitRows.map(r => ({
              order_id: editingTx.order_id,
              amount: Math.round((Number(r.amount) || 0) * 100) / 100,
              payment_method: r.method,
            })) as any
          );
        } else {
          await supabase.from('payments').delete().eq('order_id', editingTx.order_id);
          await supabase.from('payments').insert([{
            order_id: editingTx.order_id,
            amount: Math.round(newAmt * 100) / 100,
            payment_method: editTxMethod,
          }] as any);
        }

        // Sync Tumpang Bayar Gerai Lain adjustment if edited
        const newTpAmt = Math.max(0, parseFloat(editTxTumpangAmount) || 0);
        const tpLabel = `Tumpang Bayar (${editTxTumpangNote.trim() || 'Gerai Lain'}) - Order #${String(editingTx.order_id).slice(0, 8)}`;
        if (editTxTumpangId) {
          if (newTpAmt > 0) {
            await supabase
              .from('cash_transactions')
              .update({ amount: Math.round(newTpAmt * 100) / 100, notes: tpLabel })
              .eq('id', editTxTumpangId);
          } else {
            await supabase.from('cash_transactions').delete().eq('id', editTxTumpangId);
          }
        } else if (newTpAmt > 0) {
          await supabase.from('cash_transactions').insert({
            daily_cash_id: null,
            order_id: editingTx.order_id,
            type: 'out',
            amount: Math.round(newTpAmt * 100) / 100,
            notes: tpLabel,
          } as any);
        }
      } else if (editingTx.source_table === 'expenses') {
        const { error } = await supabase
          .from('expenses')
          .update({
            amount: Math.round(newAmt * 100) / 100,
          } as any)
          .eq('id', editingTx.id);
        if (error) throw error;
      } else {
        const { error } = await supabase
          .from('cash_transactions')
          .update({
            amount: Math.round(newAmt * 100) / 100,
            notes: editTxNotes.trim() || editingTx.notes || 'Cash Adjustment',
          })
          .eq('id', editingTx.id);
        if (error) throw error;
      }

      const logEntry = {
        id: `adj-${Date.now()}`,
        edited_at: new Date().toISOString(),
        edited_by_name: staffName || 'Admin',
        target_ref: editingTx.order_id ? `Order #${String(editingTx.order_id).slice(0, 8)}` : (editTxNotes.trim() || 'Transaksi'),
        old_amount: oldAmt,
        new_amount: Math.round(newAmt * 100) / 100,
        payment_method: isOrderTx
          ? (editTxMethod === 'split'
              ? `SPLIT (${editTxSplitRows.map(r => `${r.method.toUpperCase()} RM${Number(r.amount).toFixed(2)}`).join(' + ')})`
              : editTxMethod)
          : null,
        change_reason: editTxReason.trim(),
      };

      const nextLogs = [logEntry, ...adjustmentLogs].slice(0, 50);
      setAdjustmentLogs(nextLogs);
      try {
        localStorage.setItem('warung_cash_adjustment_logs', JSON.stringify(nextLogs));
      } catch {}

      setEditingTx(null);
      await fetchData();
      toast.success('✅ Pelarasan disimpan & direkod dalam Audit Log!', {
        duration: 10000,
        action: {
          label: '🖨️ Reprint Daily Closing',
          onClick: () => setIsPrintModalOpen(true),
        },
      });
    } catch (err: any) {
      toast.error(err?.message || 'Gagal menyimpan pelarasan transaksi.');
    } finally {
      setIsSavingTxEdit(false);
    }
  };

  const handleDeleteTransaction = async () => {
    if (!deletingTx) return;
    if (!deleteTxReason.trim()) {
      toast.error('Sila masukkan sebab pemadaman (Wajib untuk Audit Log).');
      return;
    }
    setIsDeletingTx(true);
    try {
      const targetRef = deletingTx.order_id
        ? `Order #${String(deletingTx.order_id).slice(0, 8)}`
        : (deletingTx.notes ? deletingTx.notes.replace(/\[RECEIPT_URL:\s*[^\]]+\]/, '').trim() : 'Transaksi');
      const delAmount = Math.round((Number(deletingTx.amount) || 0) * 100) / 100;

      const auditPayload = {
        target_ref: targetRef,
        reason: deleteTxReason.trim(),
        deleted_by: staffName || 'Admin',
        original_type: deletingTx.type || 'payment',
        deleted_at: new Date().toISOString(),
      };

      const runWithRetry = async (fn: () => Promise<{ error: any }>) => {
        try {
          const res = await fn();
          if (res?.error && String(res.error.message || '').toLowerCase().includes('fetch')) {
            await new Promise(r => setTimeout(r, 400));
            return await fn();
          }
          return res;
        } catch (netErr: any) {
          if (String(netErr?.message || '').toLowerCase().includes('fetch')) {
            await new Promise(r => setTimeout(r, 400));
            return await fn();
          }
          throw netErr;
        }
      };

      if (deletingTx.order_id && deletingTx.type === 'payment') {
        const { error: ordErr } = await runWithRetry(async () =>
          await supabase
            .from('orders')
            .update({ status: 'cancelled', paid: false })
            .eq('id', deletingTx.order_id)
        );
        if (ordErr) throw ordErr;
        try {
          await supabase.from('payments').delete().eq('order_id', deletingTx.order_id);
        } catch {}

        const { error: auditErr } = await runWithRetry(async () =>
          await supabase
            .from('cash_transactions')
            .insert({
              daily_cash_id: null,
              order_id: deletingTx.order_id,
              amount: delAmount,
              type: 'audit_delete',
              notes: JSON.stringify(auditPayload),
              created_at: deletingTx.created_at || new Date().toISOString(),
            })
        );
        if (auditErr) throw auditErr;
      } else if (deletingTx.source_table === 'expenses') {
        const { error: expErr } = await runWithRetry(async () =>
          await supabase
            .from('expenses')
            .delete()
            .eq('id', deletingTx.id)
        );
        if (expErr) throw expErr;

        const { error: auditErr } = await runWithRetry(async () =>
          await supabase
            .from('cash_transactions')
            .insert({
              daily_cash_id: null,
              order_id: null,
              amount: delAmount,
              type: 'audit_delete',
              notes: JSON.stringify(auditPayload),
              created_at: deletingTx.created_at || new Date().toISOString(),
            })
        );
        if (auditErr) throw auditErr;
      } else {
        // Single atomic UPDATE on cash_transactions: converts the row into permanent `audit_delete` log
        const { error: txErr } = await runWithRetry(async () =>
          await supabase
            .from('cash_transactions')
            .update({
              type: 'audit_delete',
              notes: JSON.stringify(auditPayload),
            })
            .eq('id', deletingTx.id)
        );
        if (txErr) throw txErr;
      }

      const logEntry = {
        id: `del-${Date.now()}`,
        edited_at: new Date().toISOString(),
        edited_by_name: staffName || 'Admin',
        target_ref: `[DIPADAM] ${targetRef}`,
        old_amount: delAmount,
        new_amount: 0,
        payment_method: null,
        change_reason: deleteTxReason.trim(),
      };
      const nextLogs = [logEntry, ...adjustmentLogs].slice(0, 50);
      setAdjustmentLogs(nextLogs);
      try {
        localStorage.setItem('warung_cash_adjustment_logs', JSON.stringify(nextLogs));
      } catch {}

      setDeletingTx(null);
      setDeleteTxReason('');
      await fetchData();
      toast.success('✅ Transaksi dipadam & direkod dalam Audit Log Supabase!', {
        duration: 8000,
        action: {
          label: '🖨️ Reprint Daily Closing',
          onClick: () => setIsPrintModalOpen(true),
        },
      });
    } catch (err: any) {
      toast.error(err?.message || 'Gagal memadam transaksi di Supabase.');
    } finally {
      setIsDeletingTx(false);
    }
  };
  const [deletingExpense, setDeletingExpense] = useState<any | null>(null);

  // History filtering & detail modal states
  const [historyPreset, setHistoryPreset] = useState<'7days' | '30days' | 'all' | 'custom'>('7days');
  const [historyStartDate, setHistoryStartDate] = useState<string>('');
  const [historyEndDate, setHistoryEndDate] = useState<string>('');
  const [selectedHistoricalSession, setSelectedHistoricalSession] = useState<any | null>(null);
  const [isHistoricalModalOpen, setIsHistoricalModalOpen] = useState(false);

  // Historical Session Editing & Audit Log states
  const [editClosingInput, setEditClosingInput] = useState<string>('');
  const [editNotesInput, setEditNotesInput] = useState<string>('');
  const [editChangeReason, setEditChangeReason] = useState<string>('');
  const [sessionEditLogs, setSessionEditLogs] = useState<any[]>([]);
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [viewReceiptUrl, setViewReceiptUrl] = useState<string | null>(null);

  const handleConfirmDeleteExpense = async () => {
    if (!deletingExpense) return;
    try {
      // 1. Delete receipt from Supabase Storage if linked
      const receiptUrl = extractReceiptUrlFromNotes(deletingExpense.notes);
      if (receiptUrl && receiptUrl.includes('receipts/')) {
        const filePath = receiptUrl.split('receipts/').pop();
        if (filePath) {
          await supabase.storage.from('receipts').remove([filePath]);
        }
      }

      // 2. Delete row from cash_transactions
      await supabase.from('cash_transactions').delete().eq('id', deletingExpense.id);

      // 3. Delete row from expenses table if matching amount
      try {
        await supabase.from('expenses').delete().eq('amount', deletingExpense.amount);
      } catch (e) {
        console.warn("Expenses table delete notice:", e);
      }

      // 4. Log Audit Trail Entry
      try {
        await supabase.from('daily_cash_edit_logs').insert({
          daily_cash_id: dailyCash?.id || 'system',
          edited_by: userId,
          edited_by_name: staffName,
          previous_values: deletingExpense,
          change_reason: `Staff ${staffName} deleted petty cash expense (RM ${Number(deletingExpense.amount).toFixed(2)}) + receipt file`
        });
      } catch (logErr) {
        console.warn("Audit log notice:", logErr);
      }

      toast.success(`Expense of RM ${Number(deletingExpense.amount).toFixed(2)} & receipt deleted!`);
      setDeletingExpense(null);
      fetchData();
    } catch (err: any) {
      toast.error(getFriendlyErrorMessage(err, 'Gagal memadam rekod perbelanjaan.'));
    }
  };

  useEffect(() => {
    if (selectedHistoricalSession) {
      setEditClosingInput((selectedHistoricalSession.closing_balance || selectedHistoricalSession.actual_closing || 0).toString());
      setEditNotesInput(selectedHistoricalSession.notes || '');
      setEditChangeReason('');
      fetchSessionEditLogs(selectedHistoricalSession.id);
    }
  }, [selectedHistoricalSession]);

  const fetchSessionEditLogs = async (dailyCashId: string) => {
    try {
      const { data, error } = await supabase
        .from('daily_cash_edit_logs')
        .select('*')
        .eq('daily_cash_id', dailyCashId)
        .order('edited_at', { ascending: false });
      if (!error && data) {
        setSessionEditLogs(data);
      }
    } catch (err) {
      console.error('Error fetching edit logs:', err);
    }
  };

  const handleSaveHistoricalEdit = async () => {
    if (!selectedHistoricalSession) return;
    const newClosing = parseFloat(editClosingInput);
    if (isNaN(newClosing) || newClosing < 0) {
      toast.error("Please enter a valid closing balance amount");
      return;
    }
    if (!editChangeReason) {
      toast.error("Please select a mandatory Change Reason before saving");
      return;
    }

    setIsSavingEdit(true);
    try {
      const expected = Number(selectedHistoricalSession.expected_closing || 0);
      const newVariance = newClosing - expected;

      // 1. Update daily_cash record or fallback to cash_sessions
      let updateErr: any = null;
      try {
        const { error } = await supabase
          .from('daily_cash')
          .update({
            closing_balance: newClosing,
            variance: newVariance,
            notes: editNotesInput
          })
          .eq('id', selectedHistoricalSession.id);
        updateErr = error;
      } catch (e: any) {
        updateErr = e;
      }

      if (updateErr) {
        if (updateErr.code === 'PGRST205' || updateErr.message?.includes('daily_cash')) {
          await supabase
            .from('cash_sessions')
            .update({
              closing_balance: newClosing
            })
            .eq('id', selectedHistoricalSession.id);
        } else {
          throw updateErr;
        }
      }

      // 2. Insert audit log into daily_cash_edit_logs (if table available)
      const previousValues = {
        closing_balance: selectedHistoricalSession.closing_balance,
        variance: selectedHistoricalSession.variance,
        notes: selectedHistoricalSession.notes
      };
      const newValues = {
        closing_balance: newClosing,
        variance: newVariance,
        notes: editNotesInput
      };

      try {
        await supabase
          .from('daily_cash_edit_logs')
          .insert({
            daily_cash_id: selectedHistoricalSession.id,
            edited_by: userId,
            edited_by_name: staffName || 'Manager',
            previous_values: previousValues,
            new_values: newValues,
            change_reason: editChangeReason,
            edited_at: new Date().toISOString()
          });
      } catch (logNotice) {
        console.warn("Audit log notice:", logNotice);
      }

      toast.success("Historical register session updated & audit log created!");
      
      const updatedSession = {
        ...selectedHistoricalSession,
        closing_balance: newClosing,
        variance: newVariance,
        notes: editNotesInput
      };
      setSelectedHistoricalSession(updatedSession);
      fetchSessionEditLogs(selectedHistoricalSession.id);
      fetchData(); // Refresh history list
    } catch (err: any) {
      toast.error(getFriendlyErrorMessage(err, 'Gagal mengemas kini rekod sejarah sesi.'));
    } finally {
      setIsSavingEdit(false);
    }
  };

  useEffect(() => {
    if (searchParams?.reason === 'not_opened') {
      toast.warning("Sesi Daftar Tunai Belum Dibuka: Sila masukkan wang apungan untuk memulakan perniagaan.");
      setIsOpeningModal(true);
    } else if (searchParams?.reason === 'closed') {
      toast.error("Sesi Daftar Tunai Telah Ditutup: Sistem POS tidak dapat berfungsi kerana kaunter telah ditutup.");
    }
  }, [searchParams]);

  // Form states
  const [openingBalanceInput, setOpeningBalanceInput] = useState('100.00');
  const [actualCashInput, setActualCashInput] = useState('');
  const [closeNotesInput, setCloseNotesInput] = useState('');

  const todayDateStr = new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD

  const fetchData = useCallback(async () => {
    setIsLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (session) {
        setUserId(session.user.id);
        const { data: profile } = await supabase
          .from('users')
          .select('name, store_id')
          .eq('id', session.user.id)
          .maybeSingle();
        
        if (profile) {
          setStoreId(profile.store_id);
          if (profile.name) setStaffName(profile.name);
        }
      }

      // Fetch today's daily_cash session with fallback (identical to cash-guard.ts)
      let cashData: any = null;
      try {
        const { data, error } = await supabase
          .from('daily_cash')
          .select('*')
          .eq('date', todayDateStr)
          .order('created_at', { ascending: false })
          .limit(1);

        if (!error && data && data[0]) {
          cashData = data[0];
        }

        if (!cashData) {
          // Fallback to cash_sessions table (always check if daily_cash has no row for today)
          const { data: sessionData } = await supabase
            .from('cash_sessions')
            .select('*')
            .order('opened_at', { ascending: false })
            .limit(1);

          const latestSession = sessionData?.[0];
          if (latestSession) {
            const openedDateStr = new Date(latestSession.opened_at).toLocaleDateString('en-CA');
            if (openedDateStr === todayDateStr) {
              cashData = {
                id: latestSession.id,
                date: todayDateStr,
                opening_balance: Number(latestSession.opening_balance || 0),
                closing_balance: latestSession.closing_balance !== null && latestSession.closing_balance !== undefined ? Number(latestSession.closing_balance) : null,
                closed_at: latestSession.closed_at,
                notes: null,
                _fromFallback: true
              };
            }
          }
        }
      } catch (cashErr) {
        console.warn('daily_cash query warning:', cashErr);
      }

      // 3. Fallback to localStorage session if database is unavailable or blocked by RLS
      if (!cashData && typeof window !== 'undefined') {
        const localStr = localStorage.getItem(`warung_cash_session_${todayDateStr}`);
        if (localStr) {
          try {
            const parsed = JSON.parse(localStr);
            if (parsed.date === todayDateStr) {
              cashData = parsed;
            }
          } catch (e) {
            console.warn('Local session parse warning:', e);
          }
        }
      }

      setDailyCash(cashData);

      // Fetch today's cash orders (from midnight today)
      const startOfDay = new Date();
      startOfDay.setHours(0, 0, 0, 0);

      const rangeStart = new Date();
      rangeStart.setHours(0, 0, 0, 0);
      const rangeEnd = new Date(rangeStart);
      rangeEnd.setDate(rangeEnd.getDate() + 1);

      if (txDateFilter === 'yesterday') {
        rangeStart.setDate(rangeStart.getDate() - 1);
        rangeEnd.setDate(rangeEnd.getDate() - 1);
      } else if (txDateFilter === 'week') {
        rangeStart.setDate(rangeStart.getDate() - 6);
      } else if (txDateFilter === 'month') {
        rangeStart.setDate(rangeStart.getDate() - 29);
      } else if (txDateFilter === 'custom' && txCustomDate) {
        const [y, m, d] = txCustomDate.split('-').map(Number);
        if (y && m && d) {
          rangeStart.setFullYear(y, m - 1, d);
          rangeStart.setHours(0, 0, 0, 0);
          rangeEnd.setTime(rangeStart.getTime());
          rangeEnd.setDate(rangeEnd.getDate() + 1);
        }
      }

      const { data: ordersData, error: ordersErr } = await supabase
        .from('orders')
        .select('id, created_at, total_amount, payment_method, paid, status, customer_name')
        .gte('created_at', rangeStart.toISOString())
        .lt('created_at', rangeEnd.toISOString())
        .eq('paid', true)
        .order('created_at', { ascending: false });

      if (ordersErr) {
        console.warn('orders query warning:', ordersErr);
      }

      // Fetch split payments separately in try/catch so RLS/schema issues never zero out ordersData
      const paymentsByOrder = new Map<string, { amount: number; payment_method: string }[]>();
      const orderIds = (ordersData || []).map((o: any) => o.id).filter(Boolean);
      if (orderIds.length > 0) {
        try {
          const { data: pData } = await supabase
            .from('payments')
            .select('order_id, amount, payment_method')
            .in('order_id', orderIds);
          for (const p of (pData || []) as any[]) {
            const arr = paymentsByOrder.get(p.order_id) || [];
            arr.push({ amount: Number(p.amount) || 0, payment_method: String(p.payment_method || 'cash') });
            paymentsByOrder.set(p.order_id, arr);
          }
        } catch (pErr) {
          console.warn('payments lookup warning:', pErr);
        }
      }

      // Compute exact payment breakdown across all channels (Cash, QR, Transfer, Card)
      let pbCash = 0;
      let pbQr = 0;
      let pbTransfer = 0;
      let pbCard = 0;
      const cashOrders: any[] = [];

      for (const o of (ordersData || []) as any[]) {
        if (o.status === 'cancelled') continue;
        const orderPayments = paymentsByOrder.get(o.id) || null;
        if (orderPayments && orderPayments.length > 0) {
          let orderCashPart = 0;
          let orderTotalPart = 0;
          for (const p of orderPayments) {
            const amt = Number(p.amount) || 0;
            orderTotalPart += amt;
            const m = String(p.payment_method || 'cash').toLowerCase();
            if (m === 'qr' || m === 'duitnow' || m === 'ewallet') {
              pbQr += amt;
            } else if (m === 'bank_transfer' || m === 'transfer' || m === 'online') {
              pbTransfer += amt;
            } else if (m === 'card' || m === 'debit' || m === 'credit') {
              pbCard += amt;
            } else {
              pbCash += amt;
              orderCashPart += amt;
            }
          }
          const isSplitOrder = orderPayments.length > 1;
          cashOrders.push({
            id: o.id,
            order_id: o.id,
            created_at: o.created_at,
            amount: orderTotalPart || Number(o.total_amount) || 0,
            cash_amount: orderCashPart,
            type: 'payment',
            is_split: isSplitOrder,
            payment_method: isSplitOrder ? 'split' : (orderPayments[0]?.payment_method || o.payment_method || 'cash'),
            customer_name: o.customer_name || '',
            notes: `Order #${o.id.slice(0, 8)}`
          });
        } else {
          const amt = Number(o.total_amount) || 0;
          const m = String(o.payment_method || 'cash').toLowerCase();
          let orderCashPart = 0;
          if (m === 'qr' || m === 'duitnow' || m === 'ewallet') {
            pbQr += amt;
          } else if (m === 'bank_transfer' || m === 'transfer' || m === 'online') {
            pbTransfer += amt;
          } else if (m === 'card' || m === 'debit' || m === 'credit') {
            pbCard += amt;
          } else {
            pbCash += amt;
            orderCashPart = amt;
          }
          cashOrders.push({
            id: o.id,
            order_id: o.id,
            created_at: o.created_at,
            amount: amt,
            cash_amount: orderCashPart,
            type: 'payment',
            is_split: false,
            payment_method: o.payment_method || 'cash',
            customer_name: o.customer_name || '',
            notes: `Order #${o.id.slice(0, 8)}`
          });
        }
      }

      setPaymentBreakdown({
        cash: pbCash,
        qr: pbQr,
        bank_transfer: pbTransfer,
        card: pbCard,
        totalAllSales: pbCash + pbQr + pbTransfer + pbCard,
        orderCount: (ordersData || []).length,
      });

      // Fetch recorded drawer expenses / pass-through / audit_delete transactions for the selected date range
      let expTransactions: any[] = [];
      const deletedList: any[] = [];
      try {
        const { data: expData, error: expErr } = await supabase
          .from('cash_transactions')
          .select('*')
          .gte('created_at', rangeStart.toISOString())
          .lt('created_at', rangeEnd.toISOString())
          .order('created_at', { ascending: false });

        if (!expErr && expData) {
          for (const e of expData as any[]) {
            if (e.type === 'audit_delete') {
              let meta: any = {};
              try { meta = JSON.parse(e.notes || '{}'); } catch {}
              deletedList.push({
                id: `del-${e.id}`,
                order_id: e.order_id || null,
                created_at: e.created_at || new Date().toISOString(),
                amount: Number(e.amount) || 0,
                cash_amount: 0,
                type: 'deleted',
                reason: meta.reason || 'Dipadam',
                deleted_by: meta.deleted_by || 'Admin',
                notes: `${meta.target_ref || (e.order_id ? `Order #${String(e.order_id).slice(0, 8)}` : 'Transaksi')} — DIPADAM (${meta.reason || 'Tiada sebab'}) oleh ${meta.deleted_by || 'Admin'}`,
              });
            } else {
              expTransactions.push({
                id: e.id,
                order_id: e.order_id || null,
                created_at: e.created_at || new Date().toISOString(),
                amount: Number(e.amount),
                type: e.type || 'expense',
                notes: e.notes || 'Cash Expense'
              });
            }
          }
        }
      } catch (e) {
        console.warn('cash_transactions query warning:', e);
      }

      // Also fetch from `expenses` table and merge any records missing from `cash_transactions`
      try {
        const { data: expTableData, error: expTableErr } = await supabase
          .from('expenses')
          .select('id, created_at, amount, receipt_url')
          .gte('created_at', rangeStart.toISOString())
          .lt('created_at', rangeEnd.toISOString())
          .order('created_at', { ascending: false });

        if (!expTableErr && expTableData) {
          for (const ex of expTableData as any[]) {
            const exTime = new Date(ex.created_at).getTime();
            const exAmt = Number(ex.amount) || 0;
            const alreadyInCashTx = expTransactions.some((ct) =>
              Math.abs(Number(ct.amount) - exAmt) < 0.01 &&
              Math.abs(new Date(ct.created_at).getTime() - exTime) < 15000
            );
            if (!alreadyInCashTx) {
              const receiptTag = ex.receipt_url ? ` [RECEIPT_URL: ${ex.receipt_url}]` : '';
              expTransactions.push({
                id: ex.id,
                order_id: null,
                created_at: ex.created_at || new Date().toISOString(),
                amount: exAmt,
                type: 'expense_general',
                notes: `[Expense] Pengeluaran Tunai${receiptTag}`,
                source_table: 'expenses',
              });
            }
          }
        }
      } catch (expTableEx) {
        console.warn('expenses table query warning:', expTableEx);
      }

      // Also fetch cancelled orders for admin visibility before closing
      try {
        const { data: cancelData } = await supabase
          .from('orders')
          .select('id, created_at, total_amount, payment_method, customer_name')
          .eq('status', 'cancelled')
          .gte('created_at', rangeStart.toISOString())
          .lt('created_at', rangeEnd.toISOString())
          .order('created_at', { ascending: false });

        for (const co of (cancelData || []) as any[]) {
          if (!deletedList.some((d) => d.order_id === co.id)) {
            deletedList.push({
              id: `cancel-${co.id}`,
              order_id: co.id,
              created_at: co.created_at || new Date().toISOString(),
              amount: Number(co.total_amount) || 0,
              cash_amount: 0,
              type: 'deleted',
              reason: 'Dibatalkan (Cancelled)',
              notes: 'DIBATALKAN (Cancelled)',
            });
          }
        }
      } catch (cancelErr) {
        console.warn('cancelled orders query warning:', cancelErr);
      }

      setDeletedOrders(deletedList);

      // Check today's unpaid orders (especially completed orders forgotten to Mark as Paid) for pre-close warning
      try {
        const todayStartLocal = new Date();
        todayStartLocal.setHours(0, 0, 0, 0);
        const todayEndLocal = new Date(todayStartLocal);
        todayEndLocal.setDate(todayEndLocal.getDate() + 1);

        const { data: unpaidData } = await supabase
          .from('orders')
          .select('id, created_at, total_amount, payment_method, status, customer_name')
          .eq('paid', false)
          .neq('status', 'cancelled')
          .gte('created_at', todayStartLocal.toISOString())
          .lt('created_at', todayEndLocal.toISOString())
          .order('created_at', { ascending: false });

        setUnpaidTodayOrders(Array.isArray(unpaidData) ? unpaidData : []);
      } catch (unpaidErr) {
        console.warn('unpaid orders check warning:', unpaidErr);
      }

      const combinedTransactions = [...cashOrders, ...expTransactions, ...deletedList].sort((a, b) =>
        new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      );

      setTransactions(combinedTransactions);

      // Fetch past sessions for history view based on filter preset
      try {
        let historyQuery = supabase
          .from('daily_cash')
          .select('*')
          .neq('date', todayDateStr);

        const now = new Date();
        if (historyPreset === '7days') {
          const d = new Date(now);
          d.setDate(d.getDate() - 7);
          historyQuery = historyQuery.gte('date', d.toLocaleDateString('en-CA'));
        } else if (historyPreset === '30days') {
          const d = new Date(now);
          d.setDate(d.getDate() - 30);
          historyQuery = historyQuery.gte('date', d.toLocaleDateString('en-CA'));
        } else if (historyPreset === 'custom') {
          if (historyStartDate) historyQuery = historyQuery.gte('date', historyStartDate);
          if (historyEndDate) historyQuery = historyQuery.lte('date', historyEndDate);
        }

        const { data: historyData, error: histErr } = await historyQuery
          .order('date', { ascending: false })
          .limit(50);

        if (!histErr && historyData) {
          setPastSessions(historyData);
        } else if (histErr && (histErr.code === 'PGRST205' || histErr.message?.includes('daily_cash'))) {
          // Fallback to cash_sessions
          const { data: pastSess } = await supabase
            .from('cash_sessions')
            .select('*')
            .order('opened_at', { ascending: false })
            .limit(50);

          if (pastSess) {
            setPastSessions(pastSess.map(s => ({
              id: s.id,
              date: new Date(s.opened_at).toLocaleDateString('en-CA'),
              opening_balance: s.opening_balance,
              closing_balance: s.closing_balance,
              closed_at: s.closed_at
            })));
          }
        }
      } catch (histErr) {
        console.warn('history fetch warning:', histErr);
      }

    } catch (err: any) {
      console.error('Error fetching cash management data:', err);
      if (err?.code !== 'PGRST205' && !err?.message?.includes('daily_cash')) {
        toast.error('Failed to load cash management data');
      }
    } finally {
      setIsLoading(false);
    }
  }, [todayDateStr, historyPreset, historyStartDate, historyEndDate, txDateFilter, txCustomDate]);

  useEffect(() => {
    fetchData();

    // Subscribe to realtime updates for daily_cash, cash_transactions, and cash_sessions
    const dailyCashChannel = supabase
      .channel('daily_cash_realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'daily_cash' }, () => {
        fetchData();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'cash_transactions' }, () => {
        fetchData();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'cash_sessions' }, () => {
        fetchData();
      })
      .subscribe();

    return () => {
      supabase.removeChannel(dailyCashChannel);
    };
  }, [fetchData]);

  // Handle Open Register
  const handleOpenRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    const balance = parseFloat(openingBalanceInput);
    if (isNaN(balance) || balance < 0) {
      toast.error('Please enter a valid opening balance amount');
      return;
    }

    const effectiveStaffName = openStaffNameInput.trim() || staffName || 'Admin Warung J&J';
    setStaffName(effectiveStaffName);
    setIsSubmitting(true);
    try {
      let inserted = false;

      // 1. Try inserting to daily_cash
      try {
        const { error } = await supabase
          .from('daily_cash')
          .insert({
            date: todayDateStr,
            opening_balance: balance,
            opened_by_name: effectiveStaffName
          } as any);

        if (!error) {
          inserted = true;
        } else if (error.code !== 'PGRST205' && !error.message?.includes('daily_cash')) {
          // If column opened_by_name doesn't exist, retry without it
          const retryRes = await supabase
            .from('daily_cash')
            .insert({
              date: todayDateStr,
              opening_balance: balance
            });
          if (!retryRes.error) {
            inserted = true;
          }
        }
      } catch (insertErr: any) {
        if (insertErr?.code !== 'PGRST205' && !insertErr?.message?.includes('daily_cash')) {
          console.warn('daily_cash insert notice:', insertErr);
        }
      }

      // 2. Fallback to cash_sessions
      if (!inserted) {
        try {
          const { error: sessionErr } = await supabase
            .from('cash_sessions')
            .insert({
              store_id: storeId || '1094d737-8104-4a55-b678-0fe9097beba0',
              staff_id: (userId || null) as any,
              opening_balance: balance,
              opened_at: new Date().toISOString()
            });

          if (!sessionErr) {
            inserted = true;
          } else {
            console.warn('cash_sessions insert blocked by RLS/schema:', sessionErr);
          }
        } catch (sErr) {
          console.warn('cash_sessions insert exception:', sErr);
        }
      }

      // 3. Guaranteed Emergency Fallback to localStorage
      // Even if cloud DB has missing tables or RLS blocks the request,
      // the cash register MUST open so business operations are NEVER halted!
      const newSessionPayload = {
        id: 'session_' + Date.now(),
        date: todayDateStr,
        opening_balance: balance,
        closing_balance: null,
        expected_closing: null,
        variance: null,
        notes: null,
        closed_at: null,
        opened_at: new Date().toISOString(),
        opened_by_name: effectiveStaffName,
        _fromLocalFallback: !inserted
      };

      if (typeof window !== 'undefined') {
        localStorage.setItem(`warung_cash_session_${todayDateStr}`, JSON.stringify(newSessionPayload));
      }

      setDailyCash(newSessionPayload);
      toast.success(`Kaunter berjaya dibuka oleh ${effectiveStaffName} dengan baki awal RM ${balance.toFixed(2)}`);
      setIsOpeningModal(false);
      fetchData();
    } catch (err: any) {
      toast.error(getFriendlyErrorMessage(err, 'Gagal membuka daftar tunai.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  // Calculations
  const openingBalance = dailyCash ? Number(dailyCash.opening_balance) : 0;
  
  const cashSalesTotal = transactions
    .filter(t => t.type === 'payment')
    .reduce((sum, t) => sum + Number(t.cash_amount ?? t.amount), 0);
  
  const cashRefundsTotal = transactions
    .filter(t => t.type === 'refund')
    .reduce((sum, t) => sum + Number(t.amount), 0);

  const isTumpangTx = (t: any) =>
    t.type === 'out' || String(t.notes || '').toLowerCase().includes('tumpang bayar');

  const tumpangBayarTotal = transactions
    .filter(isTumpangTx)
    .reduce((sum, t) => sum + Number(t.amount), 0);

  const cashExpensesTotal = transactions
    .filter(t => t.type?.startsWith('expense') && !isTumpangTx(t))
    .reduce((sum, t) => sum + Number(t.amount), 0);

  const netCashIn = cashSalesTotal - cashExpensesTotal - tumpangBayarTotal - cashRefundsTotal;
  const expectedClosing = openingBalance + netCashIn;

  // Reconcile calculations inside Close Modal
  const actualCounted = parseFloat(actualCashInput) || 0;
  const calculatedVariance = actualCounted - expectedClosing;

  // Quick mark unpaid order as paid directly from pre-close warning
  const handleQuickMarkUnpaidAsPaid = async (ord: any, method: 'cash' | 'qr') => {
    setMarkingPaidId(ord.id);
    try {
      const { error } = await supabase
        .from('orders')
        .update({ paid: true, payment_method: method })
        .eq('id', ord.id);
      if (error) throw error;

      try {
        await supabase.from('payments').insert([{
          order_id: ord.id,
          amount: Number(ord.total_amount || 0),
          payment_method: method,
        }] as any);
      } catch {}

      toast.success(`✅ Order #${String(ord.id).slice(0, 8)} ditandakan DIBAYAR (${method === 'qr' ? 'DuitNow QR' : 'Tunai'})!`);
      await fetchData();
    } catch (err: any) {
      toast.error(err?.message || 'Gagal mengemas kini status bayaran.');
    } finally {
      setMarkingPaidId(null);
    }
  };

  // Handle Close Shift & Reconciliation
  const handleCloseRegister = async () => {
    if (unpaidTodayOrders.length > 0 && !ackUnpaidBeforeClose) {
      toast.error(`Masih ada ${unpaidTodayOrders.length} pesanan belum dibayar! Sila tandakan Paid dahulu atau tandakan kotak pengesahan di bawah.`);
      return;
    }
    if (!actualCashInput || isNaN(actualCounted)) {
      toast.error('Please enter the actual counted cash amount');
      return;
    }

    if (calculatedVariance !== 0 && !closeNotesInput.trim()) {
      toast.error('A note explaining the discrepancy is required when variance is non-zero');
      return;
    }

    setIsSubmitting(true);
    try {
      let closed = false;

      // 1. Try daily_cash if not running in fallback mode
      if (!dailyCash?._fromFallback && !dailyCash?._fromLocalFallback) {
        try {
          const { error } = await supabase
            .from('daily_cash')
            .update({
              closing_balance: actualCounted,
              expected_closing: expectedClosing,
              variance: calculatedVariance,
              notes: closeNotesInput || null,
              closed_at: new Date().toISOString(),
              closed_by: userId
            })
            .eq('date', todayDateStr);

          if (!error) {
            closed = true;
          } else if (error.code !== 'PGRST205' && !error.message?.includes('daily_cash')) {
            console.warn('daily_cash close notice:', error);
          }
        } catch (updateErr: any) {
          console.warn('daily_cash close exception:', updateErr);
        }
      }

      // 2. Fallback to cash_sessions
      if (!closed) {
        try {
          if (dailyCash?.id && !dailyCash?.id.startsWith('session_') && !dailyCash?.id.startsWith('local_')) {
            const { error: sessionErr } = await supabase
              .from('cash_sessions')
              .update({
                closing_balance: actualCounted,
                closed_at: new Date().toISOString()
              })
              .eq('id', dailyCash.id);

            if (!sessionErr) closed = true;
          } else {
            const { data: latest } = await supabase
              .from('cash_sessions')
              .select('id')
              .order('opened_at', { ascending: false })
              .limit(1);

            if (latest && latest[0]?.id) {
              const { error: sessionErr } = await supabase
                .from('cash_sessions')
                .update({
                  closing_balance: actualCounted,
                  closed_at: new Date().toISOString()
                })
                .eq('id', latest[0].id);

              if (!sessionErr) closed = true;
            }
          }
        } catch (sErr) {
          console.warn('cash_sessions close exception:', sErr);
        }
      }

      // 3. Local emergency persistence for closed session
      if (typeof window !== 'undefined') {
        const localStr = localStorage.getItem(`warung_cash_session_${todayDateStr}`);
        let baseObj = dailyCash || {};
        if (localStr) {
          try {
            baseObj = { ...JSON.parse(localStr), ...baseObj };
          } catch (e) {}
        }
        const updatedLocal = {
          ...baseObj,
          closing_balance: actualCounted,
          expected_closing: expectedClosing,
          variance: calculatedVariance,
          notes: closeNotesInput || null,
          closed_at: new Date().toISOString()
        };
        localStorage.setItem(`warung_cash_session_${todayDateStr}`, JSON.stringify(updatedLocal));
        setDailyCash(updatedLocal);
      }

      toast.success('Register closed and shift reconciled!');
      setIsClosingModal(false);
      fetchData();
    } catch (err: any) {
      toast.error(getFriendlyErrorMessage(err, 'Gagal menutup daftar tunai.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleShareWhatsApp = async () => {
    if (!dailyCash) {
      toast.error("No cash register session available to share.");
      return;
    }

    const actualCountedVal = Number(dailyCash.closing_balance) || 0;
    const calculatedVarianceVal = Number(dailyCash.variance) || (actualCountedVal - expectedClosing);
    const isShiftClosed = dailyCash.closed_at !== null;

    const varianceStatus = isShiftClosed 
      ? (calculatedVarianceVal === 0 ? 'Perfect Match ✓' : calculatedVarianceVal > 0 ? `+RM ${calculatedVarianceVal.toFixed(2)} (Over)` : `-RM ${Math.abs(calculatedVarianceVal).toFixed(2)} (Short)`)
      : 'Active Shift (Open)';

    const expenseTransactions = transactions.filter(t => t.type?.startsWith('expense'));
    const expenseTextDetails = expenseTransactions.length > 0
      ? expenseTransactions.map(e => `  └ ${e.notes || 'Expense'}: -RM ${Number(e.amount).toFixed(2)}`).join('\n')
      : '  └ None recorded';

    let imageUrlText = '';

    // Option C: Generate PNG & upload to storage if bucket exists
    try {
      if (!isPrintModalOpen) {
        setIsPrintModalOpen(true);
        await new Promise(resolve => setTimeout(resolve, 250));
      }
      const node = document.getElementById('printable-sales-report');
      if (node) {
        const blob = await toBlob(node, { pixelRatio: 2 });
        if (blob) {
          const filePath = `daily-reports/${todayDateStr}_${Date.now()}.png`;
          const { data: uploadData, error: uploadError } = await supabase
            .storage
            .from('receipts')
            .upload(filePath, blob, { contentType: 'image/png', upsert: true });

          if (!uploadError && uploadData) {
            const { data: urlData } = supabase.storage.from('receipts').getPublicUrl(filePath);
            if (urlData?.publicUrl) {
              imageUrlText = `\n🖼️ *FULL RECEIPT IMAGE:*\n${urlData.publicUrl}\n`;
            }
          }
        }
      }
    } catch (e) {
      console.warn("Storage receipt URL upload skipped:", e);
    }

    const message = `📊 *WARUNG J&J - DAILY SALES REPORT*
📅 *Date:* ${todayDateStr}

💰 *PECAHAN JUALAN (SEMUA KAEDAH)*
• *Tunai (Cash):* RM ${paymentBreakdown.cash.toFixed(2)}
• *DuitNow QR:* RM ${paymentBreakdown.qr.toFixed(2)}
• *Bank Transfer:* RM ${paymentBreakdown.bank_transfer.toFixed(2)}
• *Kad (Card):* RM ${paymentBreakdown.card.toFixed(2)}
• *Jumlah Semua Jualan:* RM ${paymentBreakdown.totalAllSales.toFixed(2)}

🧾 *PENGELUARAN & TUMPANG BAYAR*
• *Tumpang Bayar Gerai Lain:* -RM ${tumpangBayarTotal.toFixed(2)}
• *Cash Expenses:* -RM ${cashExpensesTotal.toFixed(2)}
${expenseTextDetails}
• *Refunds / Returns:* -RM ${cashRefundsTotal.toFixed(2)}
• *Net Cash In (Drawer):* RM ${netCashIn.toFixed(2)}

💵 *CASH DRAWER RECONCILIATION*
• *Opening Float:* RM ${openingBalance.toFixed(2)}
• *Net Cash In:* RM ${netCashIn.toFixed(2)}
• *Expected Drawer:* RM ${expectedClosing.toFixed(2)}
${isShiftClosed ? `• *Actual Counted:* RM ${actualCountedVal.toFixed(2)}\n• *Shift Variance:* ${varianceStatus}` : '• *Shift Status:* ACTIVE (Open)'}${imageUrlText}
📋 *OPERATIONS SUMMARY*
• *Total Transactions:* ${transactions.length}
• *Avg Transaction:* RM ${(transactions.length > 0 ? cashSalesTotal / transactions.length : 0).toFixed(2)}

_Report generated by ${dailyCash?.opened_by_name || staffName} at ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}_`;

    const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(message)}`;
    window.open(whatsappUrl, '_blank');
  };

  const handleCopyOrShareReceiptImage = async () => {
    if (!isPrintModalOpen) {
      setIsPrintModalOpen(true);
      await new Promise(resolve => setTimeout(resolve, 300));
    }

    const node = document.getElementById('printable-sales-report');
    if (!node) {
      toast.error("Receipt preview element not ready");
      return;
    }

    try {
      toast.loading("Generating thermal receipt image...", { id: 'img-gen' });
      const blob = await toBlob(node, { pixelRatio: 2 });
      if (!blob) throw new Error("Failed to generate image blob");

      const file = new File([blob], `Warung_JJ_Daily_Report_${todayDateStr}.png`, { type: 'image/png' });

      // Mobile/Tablet Web Share API file sharing
      if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
        toast.dismiss('img-gen');
        await navigator.share({
          files: [file],
          title: `Warung J&J Daily Report - ${todayDateStr}`,
          text: `Warung J&J Daily Sales Report`
        });
        toast.success("Receipt image shared successfully!");
        return;
      }

      // Desktop: Copy to clipboard + launch WhatsApp Web
      if (navigator.clipboard && window.ClipboardItem) {
        await navigator.clipboard.write([
          new ClipboardItem({
            'image/png': blob
          })
        ]);
        toast.dismiss('img-gen');
        toast.success("Receipt Image COPIED to Clipboard! Paste (Ctrl+V) into WhatsApp chat.", { duration: 5000 });
        
        setTimeout(() => {
          window.open('https://web.whatsapp.com', '_blank');
        }, 1200);
      } else {
        const dataUrl = await toPng(node, { pixelRatio: 2 });
        const link = document.createElement('a');
        link.download = `Warung_JJ_Daily_Report_${todayDateStr}.png`;
        link.href = dataUrl;
        link.click();
        toast.dismiss('img-gen');
        toast.success("Receipt image downloaded!");
      }
    } catch (err: any) {
      toast.dismiss('img-gen');
      console.error("Error sharing receipt image:", err);
      toast.error(getFriendlyErrorMessage(err, 'Gagal berkongsi imej resit.'));
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-[#f8fafc] p-4 md:p-8 font-sans">
        <div className="max-w-7xl mx-auto space-y-6">
          <div className="bg-white border border-slate-200/90 p-6 rounded-3xl flex flex-col sm:flex-row justify-between gap-4">
            <div className="flex items-center gap-3">
              <Skeleton className="w-12 h-12 rounded-full" />
              <div className="space-y-2">
                <Skeleton className="h-7 w-64 rounded-xl" />
                <Skeleton className="h-4 w-48 rounded-lg" />
              </div>
            </div>
            <div className="flex gap-2">
              <Skeleton className="h-9 w-32 rounded-xl" />
              <Skeleton className="h-9 w-32 rounded-xl" />
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="bg-white border border-slate-200/90 p-6 rounded-3xl space-y-4">
                <Skeleton className="h-4 w-36 rounded-lg" />
                <Skeleton className="h-10 w-44 rounded-xl" />
                <Skeleton className="h-20 w-full rounded-2xl" />
              </div>
            ))}
          </div>
          <div className="bg-white border border-slate-200/90 p-6 rounded-3xl space-y-3">
            <Skeleton className="h-6 w-56 rounded-lg" />
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-12 w-full rounded-xl" />
            ))}
          </div>
        </div>
      </div>
    );
  }

  const isClosed = dailyCash && dailyCash.closed_at !== null;

  return (
    <div className="min-h-screen bg-[#f8fafc] text-slate-900 p-4 md:p-8 font-sans">
      <div className="max-w-7xl mx-auto space-y-6">
        
        {/* HEADER BAR */}
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white border border-slate-200/90 p-6 rounded-3xl shadow-xs">
          <div>
            <div className="flex items-center gap-3">
              <img src="/logo.png" alt="Warung J&J Logo" className="w-12 h-12 rounded-full object-cover border border-orange-200 shadow-xs" />
              <div>
                <h1 className="text-2xl font-black text-slate-900 tracking-tight">Cash Management & Drawer</h1>
                <p className="text-xs text-slate-500 font-mono mt-0.5">
                  {new Date().toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
                </p>
              </div>
            </div>
          </div>

          {/* REGISTER ACTION BUTTONS */}
          <div className="flex items-center gap-3 flex-wrap">
            {dailyCash && (
              <>
                {!isClosed && (
                  <Button
                    onClick={() => setIsExpenseModalOpen(true)}
                    className="bg-amber-600 hover:bg-amber-500 text-white font-bold px-3 py-2 rounded-xl text-xs flex items-center gap-1.5 shadow-xs"
                  >
                    <Plus className="w-4 h-4" /> Record Expense
                  </Button>
                )}

                <Button
                  onClick={() => setIsPrintModalOpen(true)}
                  variant="outline"
                  className="border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-bold px-3 py-2 rounded-xl text-xs flex items-center gap-1.5 shadow-2xs"
                >
                  <Printer className="w-4 h-4 text-emerald-600" /> Print Report
                </Button>

                <Button
                  onClick={handleShareWhatsApp}
                  className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-3 py-2 rounded-xl text-xs flex items-center gap-1.5 shadow-xs"
                >
                  <MessageSquare className="w-4 h-4" /> Share via WhatsApp
                </Button>
              </>
            )}

            {!dailyCash && (
              <Button
                onClick={() => setIsOpeningModal(true)}
                className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-6 py-2.5 rounded-xl shadow-xs flex items-center gap-2"
              >
                <Unlock className="w-4 h-4" /> Open Register
              </Button>
            )}

            {dailyCash && !isClosed && (
              <Button
                onClick={async () => {
                  setAckUnpaidBeforeClose(false);
                  setActualCashInput(expectedClosing.toFixed(2));
                  setIsClosingModal(true);
                  if (unpaidTodayOrders.length > 0) {
                    toast.warning(`⚠️ Amaran: Masih ada ${unpaidTodayOrders.length} pesanan hari ini yang belum ditandakan Paid!`, { duration: 7000 });
                  }
                }}
                className="bg-rose-600 hover:bg-rose-500 text-white font-bold px-6 py-2.5 rounded-xl shadow-xs flex items-center gap-2"
              >
                <Lock className="w-4 h-4" /> Close Register
              </Button>
            )}

            {isClosed && (
              <div className="flex items-center gap-3">
                <div className="flex items-center gap-2 px-4 py-2 bg-rose-50 border border-rose-200 rounded-xl text-rose-700 font-bold text-xs">
                  <Lock className="w-4 h-4 text-rose-600" /> REGISTER CLOSED TODAY
                </div>
                <Button
                  onClick={() => setIsReopenModalOpen(true)}
                  className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-black px-4 py-2 rounded-xl shadow-xs flex items-center gap-2 text-xs"
                >
                  <Unlock className="w-4 h-4" /> Reopen Register for Corrections
                </Button>
              </div>
            )}
          </div>
        </div>

        {/* TOP NAVIGATION TABS */}
        <div className="flex items-center gap-2 border-b border-slate-200 pb-3 font-mono">
          <button
            onClick={() => setActiveTab('register')}
            className={`px-4 py-2.5 rounded-xl text-xs font-bold transition-all flex items-center gap-2 cursor-pointer ${
              activeTab === 'register' 
                ? 'bg-emerald-600 text-white shadow-xs' 
                : 'bg-white text-slate-600 border border-slate-200 hover:text-slate-900 hover:bg-slate-50'
            }`}
          >
            <Wallet className="w-4 h-4" /> 💵 Cash Register & Transactions
          </button>

          <button
            onClick={() => setActiveTab('storage')}
            className={`px-4 py-2.5 rounded-xl text-xs font-bold transition-all flex items-center gap-2 cursor-pointer ${
              activeTab === 'storage' 
                ? 'bg-emerald-600 text-white shadow-xs' 
                : 'bg-white text-slate-600 border border-slate-200 hover:text-slate-900 hover:bg-slate-50'
            }`}
          >
            <HardDrive className="w-4 h-4" /> 📦 Receipt Storage & Files
          </button>

          <button
            onClick={() => setActiveTab('audit')}
            className={`px-4 py-2.5 rounded-xl text-xs font-bold transition-all flex items-center gap-2 cursor-pointer ${
              activeTab === 'audit' 
                ? 'bg-emerald-600 text-white shadow-xs' 
                : 'bg-white text-slate-600 border border-slate-200 hover:text-slate-900 hover:bg-slate-50'
            }`}
          >
            <ShieldCheck className="w-4 h-4" /> 📜 Action Audit Feed
          </button>
        </div>

        {/* TAB 2: RECEIPT STORAGE MANAGEMENT */}
        {activeTab === 'storage' && (
          <StorageManagementCard onRefreshExpenses={fetchData} dailyCashId={dailyCash?.id || null} />
        )}

        {/* TAB 3: AUDIT TRAIL LOGS FEED */}
        {activeTab === 'audit' && (
          <AuditLogsFeed />
        )}

        {/* TAB 1: CASH REGISTER CONTENT */}
        {activeTab === 'register' && (
          <>
            {/* IF NO REGISTER OPEN TODAY */}
            {!dailyCash ? (
          <div className="bg-white border-2 border-dashed border-slate-300 p-12 rounded-3xl text-center flex flex-col items-center justify-center shadow-xs">
            <div className="p-4 bg-amber-50 border border-amber-200 rounded-full text-amber-600 mb-4">
              <Lock className="w-10 h-10" />
            </div>
            <h2 className="text-2xl font-bold text-slate-900 mb-2">Register is Currently Closed</h2>
            <p className="text-slate-500 max-w-md text-sm mb-6">
              Open the register with a starting opening balance to start processing cash sales and track reconciliation for today's shift.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <Button
                onClick={() => setIsOpeningModal(true)}
                className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-8 py-3 rounded-xl shadow-xs flex items-center gap-2 text-base"
              >
                <Plus className="w-5 h-5" /> Open Register Now
              </Button>
              <Button
                onClick={() => setIsPrintModalOpen(true)}
                variant="outline"
                className="border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-bold px-6 py-3 rounded-xl shadow-xs flex items-center gap-2 text-base"
              >
                <Printer className="w-5 h-5 text-emerald-600" /> Print Daily Closing
              </Button>
              <Button
                onClick={() => setIsExpenseModalOpen(true)}
                variant="outline"
                className="border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-800 font-bold px-6 py-3 rounded-xl shadow-xs flex items-center gap-2 text-base"
              >
                <Plus className="w-5 h-5 text-amber-600" /> Adjustment / Pengeluaran Wang
              </Button>
            </div>

            <div className="w-full mt-8 text-left bg-slate-50 border border-slate-200 rounded-2xl overflow-hidden">
              <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between gap-2 flex-wrap">
                <span className="text-sm font-bold text-slate-900">
                  Transaksi {txDateFilter === 'yesterday' ? 'Kelmarin' : txDateFilter === 'week' ? '7 Hari' : txDateFilter === 'month' ? '30 Hari' : txDateFilter === 'custom' ? txCustomDate : 'Hari Ini'} ({transactions.length})
                </span>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {[
                    { id: 'today', label: 'Hari Ini' },
                    { id: 'yesterday', label: 'Kelmarin' },
                    { id: 'week', label: 'Minggu Ini (7H)' },
                    { id: 'month', label: 'Bulan Ini (30H)' },
                    { id: 'custom', label: 'Pilih Tarikh' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setTxDateFilter(opt.id as any)}
                      className={`px-3 py-1 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                        txDateFilter === opt.id
                          ? 'bg-emerald-600 text-white'
                          : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                  {txDateFilter === 'custom' && (
                    <input
                      type="date"
                      value={txCustomDate}
                      onChange={(e) => setTxCustomDate(e.target.value)}
                      className="px-2.5 py-1 rounded-lg text-xs font-bold border border-emerald-400 bg-white text-slate-900"
                    />
                  )}
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 px-5 py-2.5 bg-white border-b border-slate-200 text-xs font-mono">
                <div>
                  <span className="text-slate-500 block">💵 Tunai</span>
                  <span className="font-black text-emerald-700">RM {paymentBreakdown.cash.toFixed(2)}</span>
                </div>
                <div>
                  <span className="text-slate-500 block">📱 DuitNow QR</span>
                  <span className="font-black text-rose-700">RM {paymentBreakdown.qr.toFixed(2)}</span>
                </div>
                <div>
                  <span className="text-slate-500 block">🏦 Transfer</span>
                  <span className="font-black text-indigo-700">RM {paymentBreakdown.bank_transfer.toFixed(2)}</span>
                </div>
                <div>
                  <span className="text-slate-500 block">💳 Kad</span>
                  <span className="font-black text-sky-700">RM {paymentBreakdown.card.toFixed(2)}</span>
                </div>
                <div>
                  <span className="text-slate-500 block">🥤 Tumpang Bayar</span>
                  <span className="font-black text-amber-700">-RM {tumpangBayarTotal.toFixed(2)}</span>
                </div>
              </div>
              {(() => {
                const isOutTx = (t: any) => String(t.type || '').startsWith('expense') || t.type === 'out' || t.type === 'refund';
                const totalIn = transactions
                  .filter(t => !isOutTx(t) && t.type !== 'deleted')
                  .reduce((s, t) => s + Number(t.amount || 0), 0);
                const totalOut = transactions
                  .filter(isOutTx)
                  .reduce((s, t) => s + Number(t.amount || 0), 0);
                return (
                  <div className="grid grid-cols-3 gap-2 px-5 py-3 bg-slate-100/80 border-b border-slate-200 text-xs font-mono">
                    <div>
                      <span className="text-slate-500 block">Wang Masuk</span>
                      <span className="font-black text-emerald-700">+RM {totalIn.toFixed(2)}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Pengeluaran</span>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-black text-rose-600">-RM {totalOut.toFixed(2)}</span>
                        <button
                          type="button"
                          onClick={() => setIsExpenseModalOpen(true)}
                          className="px-2 py-0.5 rounded-md bg-amber-100 hover:bg-amber-200 text-amber-900 text-[10px] font-bold cursor-pointer"
                          title="Tambah / Edit Pengeluaran bagi tarikh ini"
                        >
                          + Tambah
                        </button>
                      </div>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Bersih (Net)</span>
                      <span className="font-black text-slate-900">RM {(totalIn - totalOut).toFixed(2)}</span>
                    </div>
                  </div>
                );
              })()}
              {transactions.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-400 font-mono">
                  Tiada transaksi tunai untuk {txDateFilter === 'yesterday' ? 'kelmarin' : 'hari ini'}.
                </div>
              ) : (
                <div className="divide-y divide-slate-200/80 max-h-80 overflow-y-auto">
                  {transactions.map((tx, idx) => {
                    const cleanNotes = tx.notes ? tx.notes.replace(/\[RECEIPT_URL:\s*[^\]]+\]/, '').trim() : '';
                    const isDeleted = tx.type === 'deleted';
                    const isOut = String(tx.type || '').startsWith('expense') || tx.type === 'out' || tx.type === 'refund';
                    return (
                      <div key={tx.id || idx} className={`px-5 py-3 flex items-center justify-between gap-3 text-sm font-mono ${isDeleted ? 'bg-rose-50/70' : 'bg-white'}`}>
                        <div className="min-w-0">
                          <p className={`font-bold truncate ${isDeleted ? 'text-rose-700 line-through' : 'text-slate-900'}`}>
                            {tx.order_id ? `#${tx.order_id.slice(0, 8)}` : (cleanNotes || 'EXPENSE')}
                            {tx.customer_name ? ` · ${tx.customer_name}` : ''}
                          </p>
                          <p className="text-xs text-slate-500 flex items-center gap-1.5 flex-wrap">
                            <span>{new Date(tx.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                            <span>·</span>
                            {isDeleted ? (
                              <span className="text-rose-700 font-bold">🗑️ {cleanNotes || 'DIPADAM'}</span>
                            ) : isOut ? (
                              <span className="text-rose-600 font-bold">Wang Keluar</span>
                            ) : (
                              <>
                                <span>Wang Masuk</span>
                                <span className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-[10px] font-bold text-slate-700">
                                  {formatPaymentSource(tx)}
                                </span>
                              </>
                            )}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className={`font-black ${isDeleted ? 'text-rose-500 line-through' : isOut ? 'text-rose-600' : 'text-emerald-600'}`}>
                            {isDeleted ? '' : isOut ? '-' : '+'}RM {Number(tx.amount).toFixed(2)}
                          </span>
                          {!isDeleted && (
                            <>
                              <button
                                type="button"
                                onClick={() => openTxEditor(tx)}
                                className="px-2 py-1 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-800 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                                title="Edit / Pelarasan Transaksi"
                              >
                                <Pencil className="w-3 h-3" /> Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setDeletingTx(tx);
                                  setDeleteTxReason('');
                                }}
                                className="px-2 py-1 rounded-lg border border-rose-300 bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                                title="Padam Transaksi (Dengan Audit Log)"
                              >
                                <Trash2 className="w-3 h-3" /> Delete
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        ) : (
          <>
            {/* GRID SUMMARY CARDS */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              
              {/* CARD 1: SESSION BREAKDOWN */}
              <div className="bg-white border border-slate-200/90 p-6 rounded-3xl shadow-xs flex flex-col justify-between">
                <div>
                  <div className="flex justify-between items-center mb-4">
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Cash Register Session</span>
                    <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold uppercase ${
                      !isClosed ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-rose-50 text-rose-700 border border-rose-200'
                    }`}>
                      {!isClosed ? '● OPEN' : '🔒 CLOSED'}
                    </span>
                  </div>

                  <div className="space-y-3 font-mono text-sm">
                    <div className="flex justify-between items-center text-slate-600">
                      <span>Opening Balance</span>
                      <span className="font-bold text-slate-900">RM {openingBalance.toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between items-center text-slate-600">
                      <span>Cash Sales Today</span>
                      <span className="font-bold text-emerald-700">+RM {cashSalesTotal.toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between items-center text-slate-600">
                      <span>Refunds / Out</span>
                      <span className="font-bold text-rose-700">-RM {cashRefundsTotal.toFixed(2)}</span>
                    </div>
                  </div>
                </div>

                <div className="pt-4 border-t border-slate-100 mt-4 flex justify-between items-center">
                  <span className="text-xs text-slate-500">Opened by <strong className="text-slate-800 font-semibold">{dailyCash?.opened_by_name || staffName}</strong></span>
                  <span className="text-xs text-slate-500 font-mono">
                    {dailyCash.opened_at || dailyCash.created_at ? new Date(dailyCash.opened_at || dailyCash.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}
                  </span>
                </div>
              </div>

              {/* CARD 2: EXPECTED CLOSING DRAWER */}
              <div className="bg-white border border-slate-200/90 p-6 rounded-3xl shadow-xs flex flex-col justify-between relative overflow-hidden">
                <div className="absolute top-0 right-0 p-6 opacity-5 text-emerald-600 pointer-events-none">
                  <Wallet className="w-32 h-32" />
                </div>

                <div>
                  <span className="text-xs font-bold uppercase tracking-wider text-emerald-700">Expected Closing in Drawer</span>
                  <div className="text-4xl font-black text-slate-900 mt-2 tabular-nums tracking-tight">
                    RM {expectedClosing.toFixed(2)}
                  </div>
                  <p className="text-xs text-slate-500 mt-1 font-mono">Formula: Opening + Cash Sales - Refunds</p>
                </div>

                {isClosed && (
                  <div className="mt-4 pt-4 border-t border-slate-100 space-y-1 font-mono text-xs">
                    <div className="flex justify-between">
                      <span className="text-slate-500">Actual Counted:</span>
                      <span className="font-bold text-slate-900">RM {Number(dailyCash.closing_balance || 0).toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Variance:</span>
                      <span className={`font-bold ${Number(dailyCash.variance || 0) === 0 ? 'text-emerald-700' : Number(dailyCash.variance || 0) > 0 ? 'text-blue-700' : 'text-rose-700'}`}>
                        RM {Number(dailyCash.variance || 0).toFixed(2)} ({Number(dailyCash.variance || 0) === 0 ? '✓ MATCH' : Number(dailyCash.variance || 0) > 0 ? '⚠️ OVER' : '❌ SHORT'})
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {/* CARD 3: TODAY'S STATS */}
              <div className="bg-white border border-slate-200/90 p-6 rounded-3xl shadow-xs flex flex-col justify-between">
                <div>
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Shift Statistics</span>
                  
                  <div className="grid grid-cols-2 gap-4 mt-4 font-mono">
                    <div className="bg-slate-50 p-3 rounded-2xl border border-slate-200">
                      <span className="text-[10px] text-slate-500 uppercase block font-bold">Total Cash Orders</span>
                      <span className="text-xl font-bold text-slate-900">{transactions.length}</span>
                    </div>

                    <div className="bg-slate-50 p-3 rounded-2xl border border-slate-200">
                      <span className="text-[10px] text-slate-500 uppercase block font-bold">Avg Order Size</span>
                      <span className="text-xl font-bold text-emerald-700">
                        RM {transactions.length > 0 ? (cashSalesTotal / transactions.length).toFixed(2) : '0.00'}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="pt-4 border-t border-slate-100 mt-4 flex items-center justify-between text-xs text-slate-500">
                  <span>Reconciliation Status</span>
                  {isClosed ? (
                    <span className="font-bold text-emerald-700 flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Shift Completed
                    </span>
                  ) : (
                    <span className="font-bold text-amber-700 flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5" /> Shift Active
                    </span>
                  )}
                </div>
              </div>

            </div>

            {/* TRANSACTIONS LIST SECTION */}
            <div className="bg-white border border-slate-200/90 rounded-3xl overflow-hidden shadow-xs">
              <div className="p-5 border-b border-slate-100 flex flex-wrap justify-between items-center gap-3 bg-slate-50/50">
                <div className="flex items-center gap-2">
                  <Receipt className="w-5 h-5 text-emerald-600" />
                  <h3 className="text-lg font-black text-slate-900">
                    Transaksi {txDateFilter === 'yesterday' ? 'Kelmarin' : txDateFilter === 'week' ? '7 Hari' : txDateFilter === 'month' ? '30 Hari' : txDateFilter === 'custom' ? txCustomDate : 'Hari Ini'} ({transactions.length})
                  </h3>
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {[
                    { id: 'today', label: 'Hari Ini' },
                    { id: 'yesterday', label: 'Kelmarin' },
                    { id: 'week', label: 'Minggu Ini (7H)' },
                    { id: 'month', label: 'Bulan Ini (30H)' },
                    { id: 'custom', label: 'Pilih Tarikh' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setTxDateFilter(opt.id as any)}
                      className={`px-3 py-1 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                        txDateFilter === opt.id
                          ? 'bg-emerald-600 text-white'
                          : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                  {txDateFilter === 'custom' && (
                    <input
                      type="date"
                      value={txCustomDate}
                      onChange={(e) => setTxCustomDate(e.target.value)}
                      className="px-2.5 py-1 rounded-lg text-xs font-bold border border-emerald-400 bg-white text-slate-900"
                    />
                  )}
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 px-5 py-2.5 bg-white border-b border-slate-200 text-xs font-mono">
                <div>
                  <span className="text-slate-500 block">💵 Tunai</span>
                  <span className="font-black text-emerald-700">RM {paymentBreakdown.cash.toFixed(2)}</span>
                </div>
                <div>
                  <span className="text-slate-500 block">📱 DuitNow QR</span>
                  <span className="font-black text-rose-700">RM {paymentBreakdown.qr.toFixed(2)}</span>
                </div>
                <div>
                  <span className="text-slate-500 block">🏦 Transfer</span>
                  <span className="font-black text-indigo-700">RM {paymentBreakdown.bank_transfer.toFixed(2)}</span>
                </div>
                <div>
                  <span className="text-slate-500 block">💳 Kad</span>
                  <span className="font-black text-sky-700">RM {paymentBreakdown.card.toFixed(2)}</span>
                </div>
                <div>
                  <span className="text-slate-500 block">🥤 Tumpang Bayar</span>
                  <span className="font-black text-amber-700">-RM {tumpangBayarTotal.toFixed(2)}</span>
                </div>
              </div>

              {(() => {
                const isOutTx = (t: any) => String(t.type || '').startsWith('expense') || t.type === 'out' || t.type === 'refund';
                const totalIn = transactions
                  .filter(t => !isOutTx(t) && t.type !== 'deleted')
                  .reduce((s, t) => s + Number(t.amount || 0), 0);
                const totalOut = transactions
                  .filter(isOutTx)
                  .reduce((s, t) => s + Number(t.amount || 0), 0);
                return (
                  <div className="grid grid-cols-3 gap-2 px-5 py-3 bg-slate-100/80 border-b border-slate-200 text-xs font-mono">
                    <div>
                      <span className="text-slate-500 block">Wang Masuk</span>
                      <span className="font-black text-emerald-700">+RM {totalIn.toFixed(2)}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Pengeluaran</span>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-black text-rose-600">-RM {totalOut.toFixed(2)}</span>
                        <button
                          type="button"
                          onClick={() => setIsExpenseModalOpen(true)}
                          className="px-2 py-0.5 rounded-md bg-amber-100 hover:bg-amber-200 text-amber-900 text-[10px] font-bold cursor-pointer"
                          title="Tambah / Edit Pengeluaran bagi tarikh ini"
                        >
                          + Tambah
                        </button>
                      </div>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Bersih (Net)</span>
                      <span className="font-black text-slate-900">RM {(totalIn - totalOut).toFixed(2)}</span>
                    </div>
                  </div>
                );
              })()}
              {transactions.length === 0 ? (
                <div className="p-8 text-center text-slate-400 font-mono text-sm">
                  No cash transactions recorded for today yet.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50 text-slate-500 text-xs uppercase tracking-wider font-mono border-b border-slate-200">
                        <th className="py-3 px-5">Time</th>
                        <th className="py-3 px-5">Reference / Order</th>
                        <th className="py-3 px-5">Type</th>
                        <th className="py-3 px-5 text-right">Amount</th>
                        <th className="py-3 px-5 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm font-mono">
                      {transactions.map((tx, idx) => {
                        const receiptMatch = tx.notes?.match(/\[RECEIPT_URL:\s*([^\]]+)\]/);
                        const receiptUrl = receiptMatch ? receiptMatch[1].trim() : null;
                        const cleanNotes = tx.notes ? tx.notes.replace(/\[RECEIPT_URL:\s*([^\]]+)\]/, '').trim() : '';

                        const isDeleted = tx.type === 'deleted';
                        return (
                          <tr key={tx.id || idx} className={`transition-colors ${isDeleted ? 'bg-rose-50/70' : 'hover:bg-slate-50/80'}`}>
                            <td className="py-3.5 px-5 text-slate-500 text-xs">
                              {new Date(tx.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                            </td>
                            <td className="py-3.5 px-5 font-bold text-slate-900">
                              <div className="flex flex-col gap-1 items-start">
                                <span className={`px-2.5 py-1 rounded-lg border text-xs ${isDeleted ? 'bg-rose-100 text-rose-800 border-rose-200 line-through' : 'bg-slate-100 text-slate-800 border-slate-200'}`}>
                                  {tx.order_id ? `#${tx.order_id.slice(0, 8)}` : (cleanNotes || 'EXPENSE')}
                                  {tx.customer_name ? ` · ${tx.customer_name}` : ''}
                                </span>
                                {isDeleted && cleanNotes && (
                                  <span className="text-[10px] text-rose-700 font-bold">{cleanNotes}</span>
                                )}
                                {receiptUrl && (
                                  <button
                                    onClick={() => setViewReceiptUrl(receiptUrl)}
                                    className="text-[10px] text-emerald-700 font-bold flex items-center gap-1 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md hover:bg-emerald-100 transition-colors"
                                  >
                                    <Receipt className="w-3 h-3" /> Receipt Attached ✓
                                  </button>
                                )}
                              </div>
                            </td>
                            <td className="py-3.5 px-5">
                              {isDeleted ? (
                                <span className="inline-flex items-center gap-1 text-rose-700 text-xs font-bold bg-rose-100 border border-rose-300 px-2.5 py-0.5 rounded-full">
                                  🗑️ DIPADAM / DIBATALKAN
                                </span>
                              ) : tx.type === 'payment' ? (
                                <span className="inline-flex items-center gap-1 text-emerald-700 text-xs font-bold bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full">
                                  <ArrowDownLeft className="w-3 h-3" /> {formatPaymentSource(tx)}
                                </span>
                              ) : tx.type?.startsWith('expense') ? (
                                <span className="inline-flex items-center gap-1 text-amber-700 text-xs font-bold bg-amber-50 border border-amber-200 px-2.5 py-0.5 rounded-full">
                                  <ArrowUpRight className="w-3 h-3" /> Cash Expense
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-rose-700 text-xs font-bold bg-rose-50 border border-rose-200 px-2.5 py-0.5 rounded-full">
                                  <ArrowUpRight className="w-3 h-3" /> Refund / Out
                                </span>
                              )}
                            </td>
                            <td className={`py-3.5 px-5 text-right font-bold text-base ${tx.type === 'payment' ? 'text-emerald-600' : tx.type?.startsWith('expense') ? 'text-amber-600' : 'text-rose-600'}`}>
                              {tx.type === 'payment' ? '+' : '-'}RM {Number(tx.amount).toFixed(2)}
                            </td>
                            <td className="py-3.5 px-5 text-right">
                              {tx.type?.startsWith('expense') && (
                                <div className="flex items-center justify-end gap-1.5 font-sans">
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => setEditingExpense(tx)}
                                    className="h-7 px-2 text-xs font-mono text-amber-700 hover:text-amber-800 hover:bg-amber-50 border border-amber-200"
                                    title="Edit Expense Details & Receipt"
                                  >
                                    <Pencil className="w-3 h-3 mr-1 text-amber-600" /> Edit
                                  </Button>

                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => setDeletingExpense(tx)}
                                    className="h-7 px-2 text-xs font-mono text-rose-700 hover:text-rose-800 hover:bg-rose-50 border border-rose-200"
                                    title="Delete Expense & Receipt"
                                  >
                                    <Trash2 className="w-3 h-3 mr-1 text-rose-600" /> Delete
                                  </Button>
                                </div>
                              )}
                              {!tx.type?.startsWith('expense') && !isDeleted && (
                                <div className="flex items-center justify-end gap-1.5">
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => openTxEditor(tx)}
                                    className="h-7 px-2 text-xs font-mono text-amber-700 hover:text-amber-800 hover:bg-amber-50 border border-amber-200"
                                    title="Edit / Pelarasan Transaksi"
                                  >
                                    <Pencil className="w-3 h-3 mr-1 text-amber-600" /> Edit
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => {
                                      setDeletingTx(tx);
                                      setDeleteTxReason('');
                                    }}
                                    className="h-7 px-2 text-xs font-mono text-rose-700 hover:text-rose-800 hover:bg-rose-50 border border-rose-200"
                                    title="Padam Transaksi (Dengan Audit Log)"
                                  >
                                    <Trash2 className="w-3 h-3 mr-1 text-rose-600" /> Delete
                                  </Button>
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

        {/* PAST SESSIONS HISTORY */}
        <div className="bg-white border border-slate-200/90 rounded-3xl overflow-hidden shadow-xs mt-8">
          <div className="p-5 border-b border-slate-100 flex flex-col md:flex-row justify-between items-start md:items-center gap-4 bg-slate-50/50">
            <div className="flex items-center gap-2">
              <History className="w-5 h-5 text-slate-500" />
              <h3 className="text-lg font-black text-slate-900">Past Register Sessions History</h3>
            </div>

            {/* PRESET FILTER BUTTONS & DATE RANGE PICKER */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => setHistoryPreset('7days')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold font-mono transition-all ${
                  historyPreset === '7days' ? 'bg-emerald-600 text-white shadow-xs' : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
                }`}
              >
                Last 7 Days
              </button>
              <button
                onClick={() => setHistoryPreset('30days')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold font-mono transition-all ${
                  historyPreset === '30days' ? 'bg-emerald-600 text-white shadow-xs' : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
                }`}
              >
                Last 30 Days
              </button>
              <button
                onClick={() => setHistoryPreset('all')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold font-mono transition-all ${
                  historyPreset === 'all' ? 'bg-emerald-600 text-white shadow-xs' : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
                }`}
              >
                All Time
              </button>
              <button
                onClick={() => setHistoryPreset('custom')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold font-mono transition-all ${
                  historyPreset === 'custom' ? 'bg-emerald-600 text-white shadow-xs' : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
                }`}
              >
                📅 Custom Range
              </button>
            </div>
          </div>

          {historyPreset === 'custom' && (
            <div className="p-4 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center gap-4 text-xs font-mono">
              <div className="flex items-center gap-2">
                <span className="text-slate-600 font-bold">From:</span>
                <input
                  type="date"
                  value={historyStartDate}
                  onChange={(e) => setHistoryStartDate(e.target.value)}
                  className="bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-900"
                />
              </div>
              <div className="flex items-center gap-2">
                <span className="text-slate-600 font-bold">To:</span>
                <input
                  type="date"
                  value={historyEndDate}
                  onChange={(e) => setHistoryEndDate(e.target.value)}
                  className="bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-900"
                />
              </div>
            </div>
          )}

          {pastSessions.length === 0 ? (
            <div className="p-8 text-center text-slate-400 font-mono text-sm">
              No historical register sessions found for the selected filter range.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 text-slate-500 text-xs uppercase tracking-wider font-mono border-b border-slate-200">
                    <th className="py-3 px-5">Date</th>
                    <th className="py-3 px-5">Opening</th>
                    <th className="py-3 px-5">Expected</th>
                    <th className="py-3 px-5">Actual Counted</th>
                    <th className="py-3 px-5">Variance</th>
                    <th className="py-3 px-5 text-center">Status</th>
                    <th className="py-3 px-5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm font-mono">
                  {pastSessions.map((session) => {
                    const variance = Number(session.variance || 0);
                    return (
                      <tr key={session.id || session.date} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3.5 px-5 text-slate-900 font-bold">{session.date}</td>
                        <td className="py-3.5 px-5 text-slate-600">RM {Number(session.opening_balance || 0).toFixed(2)}</td>
                        <td className="py-3.5 px-5 text-slate-600">RM {Number(session.expected_closing || 0).toFixed(2)}</td>
                        <td className="py-3.5 px-5 text-slate-900 font-bold">RM {Number(session.closing_balance || session.actual_closing || 0).toFixed(2)}</td>
                        <td className={`py-3.5 px-5 font-bold ${variance === 0 ? 'text-emerald-600' : variance > 0 ? 'text-amber-600' : 'text-rose-600'}`}>
                          RM {variance.toFixed(2)}
                        </td>
                        <td className="py-3.5 px-5 text-center">
                          {variance === 0 ? (
                            <span className="text-xs bg-emerald-50 text-emerald-700 border border-emerald-200 px-2.5 py-0.5 rounded-full font-bold">
                              ✓ MATCH
                            </span>
                          ) : variance > 0 ? (
                            <span className="text-xs bg-amber-50 text-amber-700 border border-amber-200 px-2.5 py-0.5 rounded-full font-bold">
                              ⚠️ OVER
                            </span>
                          ) : (
                            <span className="text-xs bg-rose-50 text-rose-700 border border-rose-200 px-2.5 py-0.5 rounded-full font-bold">
                              ❌ SHORT
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-5 text-right">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setSelectedHistoricalSession(session);
                              setIsHistoricalModalOpen(true);
                            }}
                            className="bg-white hover:bg-slate-50 text-emerald-700 border-slate-200 text-xs font-bold shadow-xs"
                          >
                            View Details
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </>
    )}
  </>
)}

      {/* HISTORICAL SESSION DETAIL MODAL */}
      <Dialog open={isHistoricalModalOpen} onOpenChange={setIsHistoricalModalOpen}>
        <DialogContent className="bg-white text-slate-900 border-slate-200 max-w-xl max-h-[90vh] overflow-y-auto rounded-3xl shadow-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-xl font-black text-slate-900">
              <History className="w-5 h-5 text-emerald-600" /> Historical Session Audit & Edit ({selectedHistoricalSession?.date})
            </DialogTitle>
            <DialogDescription className="text-slate-500 text-xs">
              View, edit, or reprint closing record for {selectedHistoricalSession?.date}. Any edits will be logged with your staff identity.
            </DialogDescription>
          </DialogHeader>

          {selectedHistoricalSession && (
            <div className="space-y-4 py-2 font-mono text-sm">
              {/* CURRENT STATS CARD */}
              <div className="grid grid-cols-2 gap-3 bg-slate-50 p-4 rounded-2xl border border-slate-200">
                <div>
                  <span className="text-xs text-slate-500 block font-sans">Opening Float</span>
                  <span className="font-bold text-slate-800">RM {Number(selectedHistoricalSession.opening_balance || 0).toFixed(2)}</span>
                </div>
                <div>
                  <span className="text-xs text-slate-500 block font-sans">Expected Closing</span>
                  <span className="font-bold text-slate-800">RM {Number(selectedHistoricalSession.expected_closing || 0).toFixed(2)}</span>
                </div>
                <div>
                  <span className="text-xs text-slate-500 block font-sans">Actual Counted</span>
                  <span className="font-bold text-emerald-600">RM {Number(selectedHistoricalSession.closing_balance || selectedHistoricalSession.actual_closing || 0).toFixed(2)}</span>
                </div>
                <div>
                  <span className="text-xs text-slate-500 block font-sans">Variance</span>
                  <span className={`font-bold ${Number(selectedHistoricalSession.variance || 0) === 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                    RM {Number(selectedHistoricalSession.variance || 0).toFixed(2)}
                  </span>
                </div>
              </div>

              {/* EDIT FORM SECTION */}
              <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-3 font-sans">
                <h4 className="text-xs uppercase tracking-wider font-bold text-amber-700 font-mono flex items-center gap-1.5">
                  ✏️ Edit Closing Record & Audit Log
                </h4>
                
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs text-slate-600 font-bold block mb-1">Actual Counted Balance (RM)</label>
                    <Input
                      type="number"
                      step="0.01"
                      value={editClosingInput}
                      onChange={(e) => setEditClosingInput(e.target.value)}
                      className="bg-white border-slate-200 text-slate-900 font-mono font-bold"
                    />
                  </div>

                  <div>
                    <label className="text-xs text-slate-600 font-bold block mb-1">Change Reason (Mandatory)*</label>
                    <select
                      value={editChangeReason}
                      onChange={(e) => setEditChangeReason(e.target.value)}
                      className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-emerald-500 font-mono shadow-xs"
                    >
                      <option value="">Select Reason...</option>
                      <option value="Correction / Recount">Correction / Recount</option>
                      <option value="Late Entry / Adjustment">Late Entry / Adjustment</option>
                      <option value="Manager Override">Manager Override</option>
                      <option value="Data Entry Error">Data Entry Error</option>
                      <option value="Other">Other</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="text-xs text-slate-600 font-bold block mb-1">Audit Notes / Explanation</label>
                  <Input
                    value={editNotesInput}
                    onChange={(e) => setEditNotesInput(e.target.value)}
                    placeholder="Provide details on why this record was modified..."
                    className="bg-white border-slate-200 text-slate-900 text-xs"
                  />
                </div>

                <Button
                  onClick={handleSaveHistoricalEdit}
                  disabled={isSavingEdit}
                  className="w-full bg-amber-600 hover:bg-amber-500 text-white font-bold rounded-xl text-xs py-2 shadow-xs"
                >
                  {isSavingEdit ? 'Saving Audit Record...' : '💾 [SAVE EDIT] & Record Audit Log'}
                </Button>
              </div>

              {/* EDIT HISTORY TIMELINE */}
              <div className="space-y-2">
                <h4 className="text-xs uppercase tracking-wider font-bold text-slate-500 font-mono">
                  📋 Edit History Timeline ({sessionEditLogs.length})
                </h4>
                {sessionEditLogs.length === 0 ? (
                  <p className="text-xs text-slate-500 italic p-3 bg-slate-50 rounded-2xl border border-slate-200">
                    No edits have been recorded for this session.
                  </p>
                ) : (
                  <div className="space-y-2 max-h-40 overflow-y-auto">
                    {sessionEditLogs.map((log) => (
                      <div key={log.id} className="p-3 bg-slate-50 rounded-2xl border border-slate-200 space-y-1 font-sans text-xs">
                        <div className="flex justify-between items-center font-mono">
                          <span className="font-bold text-emerald-700">Edited by {log.edited_by_name || 'Staff'}</span>
                          <span className="text-[10px] text-slate-400">{new Date(log.edited_at).toLocaleString()}</span>
                        </div>
                        <p className="text-slate-700">
                          <strong className="text-slate-600">Reason:</strong> {log.change_reason}
                        </p>
                        {log.previous_values && log.new_values && (
                          <div className="text-[11px] font-mono text-slate-500">
                            Closing: RM {Number(log.previous_values.closing_balance || 0).toFixed(2)} → <span className="text-slate-900 font-bold">RM {Number(log.new_values.closing_balance || 0).toFixed(2)}</span>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          <DialogFooter className="flex-col sm:flex-row gap-2">
            <Button
              onClick={() => {
                setIsHistoricalModalOpen(false);
                setIsPrintModalOpen(true);
              }}
              className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-xl shadow-xs"
            >
              🖨️ Reprint Report & Edit Footer
            </Button>
            <Button variant="outline" onClick={() => setIsHistoricalModalOpen(false)} className="border-slate-200 text-slate-700 hover:bg-slate-50 text-xs rounded-xl">
              Close Audit
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* MODAL 1: OPEN REGISTER */}
      <Dialog open={isOpeningModal} onOpenChange={setIsOpeningModal}>
        <DialogContent className="bg-white text-slate-900 border-slate-200 max-w-md rounded-3xl shadow-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-xl font-black text-slate-900">
              <Unlock className="w-5 h-5 text-emerald-600" /> Open Cash Register
            </DialogTitle>
            <DialogDescription className="text-slate-500 text-xs">
              Enter the starting cash float present in the drawer for today's shift.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-3 font-mono">
            <div>
              <label className="text-xs text-slate-600 uppercase font-bold block mb-1.5">
                Nama Staf / Juruwang Bertugas <span className="text-rose-500">*</span>
              </label>
              <Input
                type="text"
                value={openStaffNameInput}
                onChange={(e) => setOpenStaffNameInput(e.target.value)}
                placeholder="cth: Admin Warung J&J / Siti"
                className="bg-slate-50 border-slate-200 text-slate-900 font-bold rounded-xl text-sm"
              />
              <p className="text-[11px] text-slate-400 font-sans mt-1">Nama ini akan dicetak di atas resit jualan dan rekod audit kaunter.</p>
            </div>

            <div>
              <label className="text-xs text-slate-600 uppercase font-bold block mb-1.5">Starting Opening Balance (RM)</label>
              <Input
                type="number"
                step="0.01"
                value={openingBalanceInput}
                onChange={(e) => setOpeningBalanceInput(e.target.value)}
                placeholder="100.00"
                className="bg-slate-50 border-slate-200 text-slate-900 text-lg font-bold rounded-xl"
              />
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setIsOpeningModal(false)} className="border-slate-200 text-slate-700 hover:bg-slate-50 rounded-xl">
              Cancel
            </Button>
            <Button onClick={handleOpenRegister} disabled={isSubmitting} className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl shadow-xs">
              {isSubmitting ? 'Opening...' : 'Confirm Open Register'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* MODAL 2: CLOSE REGISTER & RECONCILIATION */}
      <Dialog open={isClosingModal} onOpenChange={setIsClosingModal}>
        <DialogContent className="bg-white text-slate-900 border-slate-200 max-w-lg max-h-[90vh] overflow-y-auto rounded-3xl shadow-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-xl font-black text-rose-600">
              <Lock className="w-5 h-5" /> Close Register & Reconcile Shift
            </DialogTitle>
            <DialogDescription className="text-slate-500 text-xs">
              Count the physical cash in the drawer and record reconciliation variance.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2 font-mono">

            {/* AUTOMATIC PRE-CLOSE WARNING: UNPAID / COMPLETED-BUT-UNPAID ORDERS */}
            {unpaidTodayOrders.length > 0 && (
              <div className="bg-rose-50 border-2 border-rose-400 p-4 rounded-2xl space-y-3 font-sans">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5 animate-pulse" />
                  <div className="space-y-0.5">
                    <p className="text-sm font-black text-rose-900">
                      ⚠️ AMARAN: {unpaidTodayOrders.length} Pesanan Hari Ini BELUM DIBAYAR (RM {unpaidTodayOrders.reduce((s, o) => s + Number(o.total_amount || 0), 0).toFixed(2)})
                    </p>
                    <p className="text-xs text-rose-800 leading-relaxed">
                      Pesanan berikut belum ditandakan <strong>Paid</strong> (termasuk pesanan <em>completed</em>). Jika pelanggan sudah bayar, sila tekan <strong>Tunai</strong> atau <strong>QR</strong> di bawah sebelum tutup shift supaya kiraan laci tepat!
                    </p>
                  </div>
                </div>

                <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                  {unpaidTodayOrders.map((ord) => (
                    <div key={ord.id} className="p-2.5 bg-white border border-rose-200 rounded-xl flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <p className="font-bold text-slate-900 truncate">
                          #{String(ord.id).slice(0, 8)} {ord.customer_name ? `· ${ord.customer_name}` : ''}
                        </p>
                        <p className="text-[11px] text-slate-500 font-mono">
                          RM {Number(ord.total_amount || 0).toFixed(2)} · <span className="uppercase font-bold text-amber-700">{ord.status}</span> · {new Date(ord.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={markingPaidId === ord.id}
                          onClick={() => handleQuickMarkUnpaidAsPaid(ord, 'cash')}
                          className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                        >
                          💵 Tunai
                        </button>
                        <button
                          type="button"
                          disabled={markingPaidId === ord.id}
                          onClick={() => handleQuickMarkUnpaidAsPaid(ord, 'qr')}
                          className="px-2 py-1 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                        >
                          📱 QR
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="flex items-center justify-between gap-2 pt-1 border-t border-rose-200">
                  <label className="flex items-center gap-2 text-xs font-bold text-rose-900 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={ackUnpaidBeforeClose}
                      onChange={(e) => setAckUnpaidBeforeClose(e.target.checked)}
                      className="w-4 h-4 accent-rose-600 cursor-pointer"
                    />
                    <span>Saya sudah semak &amp; mahu teruskan tutup shift</span>
                  </label>
                  <Link
                    to="/orders"
                    onClick={() => setIsClosingModal(false)}
                    className="text-xs font-bold text-rose-700 underline whitespace-nowrap"
                  >
                    Buka /orders →
                  </Link>
                </div>
              </div>
            )}
            
            {/* SESSION SUMMARY BREAKDOWN */}
            <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-2 text-xs">
              <p className="font-black text-[11px] uppercase tracking-wider text-slate-700 pb-1 border-b border-slate-200">
                Pecahan Jualan Mengikut Bayaran
              </p>
              <div className="flex justify-between text-slate-600">
                <span>💵 Tunai (Cash):</span>
                <span className="font-bold text-emerald-700">RM {paymentBreakdown.cash.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>📱 DuitNow QR:</span>
                <span className="font-bold text-rose-700">RM {paymentBreakdown.qr.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>🏦 Bank Transfer:</span>
                <span className="font-bold text-indigo-700">RM {paymentBreakdown.bank_transfer.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>💳 Kad (Card):</span>
                <span className="font-bold text-sky-700">RM {paymentBreakdown.card.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-slate-900 font-black pt-1 border-t border-slate-200">
                <span>Jumlah Semua Jualan:</span>
                <span>RM {paymentBreakdown.totalAllSales.toFixed(2)}</span>
              </div>

              <p className="font-black text-[11px] uppercase tracking-wider text-slate-700 pt-2 pb-1 border-t border-slate-200">
                Kiraan Laci Tunai (Cash Drawer)
              </p>
              <div className="flex justify-between text-slate-500">
                <span>Opening Balance:</span>
                <span className="font-bold text-slate-900">RM {openingBalance.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-slate-500">
                <span>Cash Sales Today:</span>
                <span className="font-bold text-emerald-600">+RM {cashSalesTotal.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-slate-500">
                <span>🥤 Tumpang Bayar Gerai Lain:</span>
                <span className="font-bold text-amber-700">-RM {tumpangBayarTotal.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-slate-500">
                <span>Cash Expenses:</span>
                <span className="font-bold text-amber-700">-RM {cashExpensesTotal.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-slate-500">
                <span>Refunds / Out:</span>
                <span className="font-bold text-rose-600">-RM {cashRefundsTotal.toFixed(2)}</span>
              </div>
              <div className="pt-2 border-t border-slate-200 flex justify-between text-sm font-bold text-emerald-700">
                <span>EXPECTED IN DRAWER:</span>
                <span>RM {expectedClosing.toFixed(2)}</span>
              </div>
            </div>

            {/* ACTUAL CASH INPUT */}
            <div>
              <label className="text-xs text-slate-600 uppercase font-bold block mb-1">
                Actual Physical Cash Counted (RM) *
              </label>
              <Input
                type="number"
                step="0.01"
                value={actualCashInput}
                onChange={(e) => setActualCashInput(e.target.value)}
                placeholder="0.00"
                className="bg-slate-50 border-slate-200 text-slate-900 text-xl font-bold rounded-xl"
              />
            </div>

            {/* VARIANCE RESULT BANNER */}
            <div className={`p-4 rounded-2xl border font-bold flex items-center justify-between ${
              calculatedVariance === 0 
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800' 
                : calculatedVariance > 0 
                ? 'bg-blue-50 border-blue-200 text-blue-800' 
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}>
              <div className="flex items-center gap-2">
                {calculatedVariance === 0 && <CheckCircle2 className="w-5 h-5 text-emerald-600" />}
                {calculatedVariance > 0 && <AlertTriangle className="w-5 h-5 text-blue-600" />}
                {calculatedVariance < 0 && <XCircle className="w-5 h-5 text-rose-600" />}
                <div>
                  <div className="text-xs uppercase">Reconciliation Status</div>
                  <div className="text-sm font-black">
                    {calculatedVariance === 0 ? 'PERFECT MATCH ✓' : calculatedVariance > 0 ? 'OVERAGE ⚠️ (Extra Cash)' : 'SHORTAGE ❌ (Missing Cash)'}
                  </div>
                </div>
              </div>

              <div className="text-right text-lg font-black tabular-nums">
                {calculatedVariance > 0 ? '+' : ''}RM {calculatedVariance.toFixed(2)}
              </div>
            </div>

            {/* REASON / NOTES INPUT */}
            <div>
              <label className="text-xs text-slate-600 uppercase font-bold block mb-1">
                Discrepancy Reason / Notes {calculatedVariance !== 0 && <span className="text-rose-600">* (Required)</span>}
              </label>
              <Textarea
                value={closeNotesInput}
                onChange={(e) => setCloseNotesInput(e.target.value)}
                placeholder={calculatedVariance !== 0 ? 'e.g., Coin shortage, small error in change' : 'Optional shift closing comments...'}
                className="bg-slate-50 border-slate-200 text-slate-900 text-xs rounded-xl"
                rows={2}
              />
            </div>

          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setIsClosingModal(false)} className="border-slate-200 text-slate-700 hover:bg-slate-50 rounded-xl">
              Back
            </Button>
            <Button onClick={handleCloseRegister} disabled={isSubmitting} className="bg-rose-600 hover:bg-rose-500 text-white font-bold rounded-xl shadow-xs">
              {isSubmitting ? 'Closing...' : 'Confirm & Save Close'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* REOPEN REGISTER MODAL */}
      <ReopenRegisterModal
        isOpen={isReopenModalOpen}
        onClose={() => setIsReopenModalOpen(false)}
        onSuccess={fetchData}
        closedAt={dailyCash?.closed_at}
      />

      {/* TRANSACTION ADJUSTMENT MODAL */}
      <Dialog open={!!editingTx} onOpenChange={(open) => !open && setEditingTx(null)}>
        <DialogContent className="bg-white text-slate-900 border-slate-200 max-w-md max-h-[90dvh] overflow-y-auto rounded-3xl shadow-xl">
          <DialogHeader>
            <DialogTitle className="text-lg font-black text-slate-900 flex items-center gap-2">
              <Pencil className="w-5 h-5 text-amber-600" /> Pelarasan Transaksi (Adjustment)
            </DialogTitle>
            <DialogDescription className="text-slate-500 text-xs">
              Ubah jumlah, kaedah bayaran (termasuk Split Bill), nama pelanggan, atau cetak semula resit. Setiap perubahan direkod dalam Audit Log & dicetak pada Daily Closing.
            </DialogDescription>
          </DialogHeader>

          {editingTx && (
            <div className="space-y-4 py-2">
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs font-mono flex items-center justify-between gap-2">
                <div>
                  <div className="font-bold text-slate-900">
                    {editingTx.order_id ? `Order #${String(editingTx.order_id).slice(0, 8)}` : (editingTx.notes || 'Transaksi')}
                  </div>
                  <div className="text-slate-500 mt-0.5">
                    Tarikh: {new Date(editingTx.created_at).toLocaleString()}
                  </div>
                </div>
                {editingTx.order_id && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={isReprintingTx}
                    onClick={handleReprintTxBill}
                    className="rounded-xl text-xs font-bold border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 shrink-0"
                  >
                    <Printer className="w-3.5 h-3.5 mr-1" /> {isReprintingTx ? 'Mencetak...' : 'Reprint Bill'}
                  </Button>
                )}
              </div>

              {editingTx.order_id && (
                <div>
                  <label className="text-xs font-bold text-slate-700 uppercase block mb-1">Nama Pelanggan (Untuk Resit)</label>
                  <Input
                    value={editTxCustomerName}
                    onChange={(e) => setEditTxCustomerName(e.target.value)}
                    placeholder="Masukkan nama pelanggan jika diminta..."
                    className="bg-slate-50 border-slate-200 text-slate-900 rounded-xl"
                  />
                </div>
              )}

              <div>
                <label className="text-xs font-bold text-slate-700 uppercase block mb-1">Jumlah Baharu (RM) *</label>
                <Input
                  type="number"
                  step="0.01"
                  value={editTxAmount}
                  onChange={(e) => setEditTxAmount(e.target.value)}
                  className="bg-slate-50 border-slate-200 text-slate-900 font-mono text-lg font-bold rounded-xl"
                />
              </div>

              {editingTx.order_id && editingTx.type === 'payment' ? (
                <div className="space-y-3">
                  <div>
                    <label className="text-xs font-bold text-slate-700 uppercase block mb-1">Kaedah Bayaran</label>
                    <select
                      value={editTxMethod}
                      onChange={(e) => setEditTxMethod(e.target.value as any)}
                      className="w-full border border-slate-200 bg-slate-50 rounded-xl px-3 py-2 text-sm font-bold text-slate-900"
                    >
                      <option value="cash">💵 Tunai (Cash)</option>
                      <option value="qr">📱 DuitNow QR</option>
                      <option value="bank_transfer">🏦 Bank Transfer</option>
                      <option value="card">💳 Kad (Card)</option>
                      <option value="split">✂️ Split Bill (Bayaran Asing)</option>
                    </select>
                  </div>

                  {editTxMethod === 'split' && (() => {
                    const targetCents = Math.round((parseFloat(editTxAmount) || 0) * 100);
                    const sumCents = editTxSplitRows.reduce((s, r) => s + Math.round((Number(r.amount) || 0) * 100), 0);
                    const deltaCents = sumCents - targetCents;
                    return (
                      <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3 space-y-2">
                        <div className="flex justify-between items-center">
                          <span className="text-xs font-bold text-slate-700">Pecahan Split Bill</span>
                          <button
                            type="button"
                            onClick={() => setEditTxSplitRows(prev => [...prev, { amount: 0, method: 'cash' }])}
                            className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white text-[11px] font-bold hover:bg-slate-100"
                          >
                            + Tambah
                          </button>
                        </div>
                        {editTxSplitRows.map((row, idx) => (
                          <div key={idx} className="flex gap-1.5 items-center">
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              value={row.amount || ''}
                              onChange={(e) => {
                                const val = parseFloat(e.target.value) || 0;
                                setEditTxSplitRows(prev => prev.map((r, i) => i === idx ? { ...r, amount: val } : r));
                              }}
                              className="flex-1 border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs font-mono font-bold bg-white"
                            />
                            <select
                              value={row.method}
                              onChange={(e) => {
                                const val = e.target.value as 'cash' | 'qr' | 'bank_transfer' | 'card';
                                setEditTxSplitRows(prev => prev.map((r, i) => i === idx ? { ...r, method: val } : r));
                              }}
                              className="border border-slate-200 rounded-xl px-2 py-1.5 text-xs font-bold bg-white"
                            >
                              <option value="cash">Tunai</option>
                              <option value="qr">QR</option>
                              <option value="bank_transfer">Transfer</option>
                              <option value="card">Kad</option>
                            </select>
                            <button
                              type="button"
                              onClick={() => setEditTxSplitRows(prev => prev.filter((_, i) => i !== idx))}
                              className="text-rose-500 px-1.5 text-xs font-bold"
                            >
                              ✕
                            </button>
                          </div>
                        ))}
                        <div className="text-[11px] font-mono flex justify-between pt-1 border-t border-slate-200">
                          <span className="text-slate-500">Baki:</span>
                          <span className={deltaCents === 0 ? 'font-bold text-emerald-600' : 'font-bold text-rose-600'}>
                            {deltaCents === 0 ? '✓ Tepat' : `${deltaCents > 0 ? '+' : '-'}RM ${(Math.abs(deltaCents) / 100).toFixed(2)}`}
                          </span>
                        </div>
                      </div>
                    );
                  })()}
                </div>
              ) : (
                <div>
                  <label className="text-xs font-bold text-slate-700 uppercase block mb-1">Catatan</label>
                  <Input
                    value={editTxNotes}
                    onChange={(e) => setEditTxNotes(e.target.value)}
                    className="bg-slate-50 border-slate-200 text-slate-900 rounded-xl"
                  />
                </div>
              )}

              {editingTx.order_id && editingTx.type === 'payment' && (
                <div className="bg-amber-50/70 border border-amber-200 rounded-2xl p-3 space-y-2">
                  <label className="text-xs font-bold text-amber-900 uppercase block">
                    🥤 Tumpang Bayar Gerai Lain (Pilihan / Edit)
                  </label>
                  <div className="flex gap-2">
                    <Input
                      type="number"
                      step="0.01"
                      min="0"
                      value={editTxTumpangAmount}
                      onChange={(e) => setEditTxTumpangAmount(e.target.value)}
                      placeholder="RM 0.00"
                      className="w-28 bg-white border-amber-300 text-slate-900 font-mono font-bold rounded-xl"
                    />
                    <Input
                      value={editTxTumpangNote}
                      onChange={(e) => setEditTxTumpangNote(e.target.value)}
                      placeholder="Gerai Minuman"
                      className="flex-1 bg-white border-amber-300 text-slate-900 rounded-xl"
                    />
                  </div>
                  <p className="text-[10px] text-amber-800">
                    Biarkan kosong atau 0 jika tiada / mahu padam tumpang bayar bagi pesanan ini.
                  </p>
                </div>
              )}

              <div>
                <label className="text-xs font-bold text-slate-700 uppercase block mb-1">Sebab Pelarasan (Wajib untuk Audit Log) *</label>
                <Input
                  value={editTxReason}
                  onChange={(e) => setEditTxReason(e.target.value)}
                  placeholder="Contoh: Salah tekan jumlah / tukar Cash ke QR"
                  className="bg-slate-50 border-slate-200 text-slate-900 rounded-xl"
                />
              </div>
            </div>
          )}

          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setEditingTx(null)} className="rounded-xl">
              Batal
            </Button>
            <Button
              onClick={handleSaveTxAdjustment}
              disabled={isSavingTxEdit}
              className="bg-amber-600 hover:bg-amber-500 text-white font-bold rounded-xl"
            >
              {isSavingTxEdit ? 'Menyimpan...' : 'Simpan Pelarasan ✓'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* DELETE TRANSACTION AUDIT MODAL */}
      <Dialog open={!!deletingTx} onOpenChange={(open) => !open && setDeletingTx(null)}>
        <DialogContent className="bg-white text-slate-900 border-slate-200 max-w-md rounded-3xl shadow-xl">
          <DialogHeader>
            <DialogTitle className="text-lg font-black text-rose-700 flex items-center gap-2">
              <Trash2 className="w-5 h-5 text-rose-600" /> Padam Transaksi (Audit Log)
            </DialogTitle>
            <DialogDescription className="text-slate-500 text-xs">
              Transaksi ini akan dipadam daripada jumlah jualan/pengeluaran, tetapi rekod pemadaman akan disimpan kekal di Supabase dan dicetak dalam Daily Closing.
            </DialogDescription>
          </DialogHeader>

          {deletingTx && (
            <div className="space-y-4 py-2">
              <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 text-xs font-mono">
                <div className="font-bold text-rose-900">
                  {deletingTx.order_id ? `Order #${String(deletingTx.order_id).slice(0, 8)}` : (deletingTx.notes ? deletingTx.notes.replace(/\[RECEIPT_URL:\s*[^\]]+\]/, '').trim() : 'Transaksi')}
                </div>
                <div className="text-rose-700 font-black mt-1">
                  Jumlah: RM {Number(deletingTx.amount || 0).toFixed(2)}
                </div>
                <div className="text-slate-500 mt-0.5">
                  Tarikh: {new Date(deletingTx.created_at).toLocaleString()}
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 uppercase block mb-1">
                  Sebab Pemadaman (Wajib untuk Audit Log) *
                </label>
                <Input
                  value={deleteTxReason}
                  onChange={(e) => setDeleteTxReason(e.target.value)}
                  placeholder="Contoh: Pesanan berganda / tersalah masuk"
                  className="bg-slate-50 border-slate-200 text-slate-900 rounded-xl"
                />
              </div>
            </div>
          )}

          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setDeletingTx(null)} className="rounded-xl">
              Batal
            </Button>
            <Button
              onClick={handleDeleteTransaction}
              disabled={isDeletingTx}
              className="bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-xl"
            >
              {isDeletingTx ? 'Memadam...' : 'Sahkan Padam & Rekod Log 🗑️'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* PRINT REPORT MODAL */}
      <Dialog open={isPrintModalOpen} onOpenChange={setIsPrintModalOpen}>
        <DialogContent className="bg-white text-slate-900 border-slate-200 max-w-md max-h-[90vh] overflow-y-auto font-mono rounded-3xl shadow-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-lg font-black text-slate-900">
              <Printer className="w-5 h-5 text-emerald-600" /> Daily Sales Print Preview
            </DialogTitle>
            <DialogDescription className="text-slate-500 text-xs">
              Preview 80mm thermal receipt report format.
            </DialogDescription>
          </DialogHeader>

          {/* THERMAL RECEIPT CONTAINER */}
          <div id="printable-sales-report" className="bg-white text-black p-6 rounded-2xl font-mono text-xs space-y-3 shadow-sm border border-slate-200">
            <div className="text-center space-y-1 pb-3 border-b-2 border-dashed border-black">
              <img src="/logo.png" alt="Warung J&J Logo" className="w-16 h-16 rounded-full object-cover mx-auto mb-1 border border-black shadow-xs" />
              <h2 className="text-base font-black uppercase tracking-wider">WARUNG J&J</h2>
              <p className="text-[10px] uppercase font-extrabold text-amber-900 tracking-wide">AYAM GORENG & IKAN GORENG</p>
              <p className="text-[10px] uppercase font-bold text-gray-600 pt-0.5">Daily Sales & Shift Report</p>
              <p className="text-[10px] text-gray-500">
                Date: {txDateFilter === 'custom' ? txCustomDate : txDateFilter === 'yesterday' ? new Date(Date.now() - 86400000).toLocaleDateString('en-CA') : txDateFilter === 'week' ? 'Last 7 Days' : txDateFilter === 'month' ? 'Last 30 Days' : todayDateStr} • Time: {new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </p>
              <p className="text-[10px] text-gray-700 font-bold">Staff / Juruwang: {dailyCash?.opened_by_name || staffName}</p>
            </div>

            <div className="space-y-1 pb-2 border-b border-dashed border-gray-300">
              <p className="font-bold text-[11px] uppercase tracking-wider text-gray-800">Pecahan Jualan (Sales Breakdown)</p>
              <div className="flex justify-between">
                <span>• Tunai (Cash):</span>
                <span className="font-bold">RM {paymentBreakdown.cash.toFixed(2)}</span>
              </div>
              <div className="flex justify-between">
                <span>• DuitNow QR:</span>
                <span className="font-bold">RM {paymentBreakdown.qr.toFixed(2)}</span>
              </div>
              <div className="flex justify-between">
                <span>• Bank Transfer:</span>
                <span className="font-bold">RM {paymentBreakdown.bank_transfer.toFixed(2)}</span>
              </div>
              <div className="flex justify-between">
                <span>• Kad (Card):</span>
                <span className="font-bold">RM {paymentBreakdown.card.toFixed(2)}</span>
              </div>
              <div className="flex justify-between font-black border-t border-gray-200 pt-1">
                <span>JUMLAH SEMUA JUALAN:</span>
                <span>RM {paymentBreakdown.totalAllSales.toFixed(2)}</span>
              </div>
            </div>

            <div className="space-y-1 pb-2 border-b border-dashed border-gray-300">
              <p className="font-bold text-[11px] uppercase tracking-wider text-gray-800">Ringkasan Tunai & Pengeluaran</p>
              <div className="flex justify-between">
                <span>Gross Cash Sales:</span>
                <span className="font-bold">RM {cashSalesTotal.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-amber-800 font-bold">
                <span>• Tumpang Bayar Gerai Lain:</span>
                <span>-RM {tumpangBayarTotal.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-amber-800 font-bold">
                <span>• Cash Expenses:</span>
                <span>-RM {cashExpensesTotal.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-gray-700">
                <span>• Refunds / Returns:</span>
                <span>-RM {cashRefundsTotal.toFixed(2)}</span>
              </div>
              <div className="flex justify-between font-black border-t border-gray-200 pt-1 text-emerald-900">
                <span>Net Cash In:</span>
                <span>RM {netCashIn.toFixed(2)}</span>
              </div>
            </div>

            {/* ITEMIZED TUMPANG BAYAR GERAI LAIN */}
            {transactions.filter(isTumpangTx).length > 0 && (
              <div className="space-y-1 pb-2 border-b border-dashed border-gray-300">
                <p className="font-bold text-[11px] uppercase tracking-wider text-amber-900">
                  Tumpang Bayar Gerai Lain ({transactions.filter(isTumpangTx).length})
                </p>
                {transactions.filter(isTumpangTx).map((tp, i) => (
                  <div key={tp.id || i} className="text-[10px] pl-1.5 border-l-2 border-amber-500 py-0.5 my-1 bg-amber-50/50">
                    <div className="flex justify-between font-bold text-gray-900">
                      <span className="truncate max-w-[200px]">{tp.notes || 'Tumpang Bayar'}</span>
                      <span className="text-amber-900 font-mono">-RM {Number(tp.amount).toFixed(2)}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* ITEMIZED CASH EXPENSES BREAKDOWN */}
            {transactions.filter(t => t.type?.startsWith('expense')).length > 0 && (
              <div className="space-y-1 pb-2 border-b border-dashed border-gray-300">
                <p className="font-bold text-[11px] uppercase tracking-wider text-amber-900">
                  Itemized Expenses ({transactions.filter(t => t.type?.startsWith('expense')).length})
                </p>
                {transactions.filter(t => t.type?.startsWith('expense')).map((exp, i) => (
                  <div key={exp.id || i} className="text-[10px] pl-1.5 border-l-2 border-amber-400 py-0.5 my-1 bg-amber-50/50">
                    <div className="flex justify-between font-bold text-gray-900">
                      <span className="truncate max-w-[200px]">{exp.notes || 'Cash Expense'}</span>
                      <span className="text-amber-900 font-mono">-RM {Number(exp.amount).toFixed(2)}</span>
                    </div>
                    <div className="text-[9px] text-gray-500">
                      Time: {new Date(exp.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-1 pb-2 border-b border-dashed border-gray-300">
              <p className="font-bold text-[11px] uppercase tracking-wider text-gray-800">Drawer Reconciliation</p>
              <div className="flex justify-between">
                <span>Opening Float:</span>
                <span>RM {openingBalance.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-gray-700">
                <span>Net Cash In:</span>
                <span>RM {netCashIn.toFixed(2)}</span>
              </div>
              <div className="flex justify-between border-t border-gray-200 pt-1 font-bold">
                <span>Expected Drawer:</span>
                <span className="font-bold">RM {expectedClosing.toFixed(2)}</span>
              </div>
              {isClosed ? (
                <>
                  <div className="flex justify-between text-emerald-800 font-bold">
                    <span>Actual Counted:</span>
                    <span>RM {Number(dailyCash?.closing_balance || 0).toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between font-black border-t border-gray-200 pt-1">
                    <span>Shift Variance:</span>
                    <span className={Number(dailyCash?.variance || 0) === 0 ? 'text-green-700' : 'text-red-600'}>
                      RM {Number(dailyCash?.variance || 0).toFixed(2)}
                    </span>
                  </div>
                </>
              ) : (
                <div className="text-amber-700 font-bold text-center pt-1 text-[10px]">
                  [SHIFT STATUS: ACTIVE - OPEN]
                </div>
              )}
            </div>

            <div className="space-y-1 pb-2 border-b-2 border-dashed border-black">
              <p className="font-bold text-[11px] uppercase tracking-wider text-gray-800">Operations Summary</p>
              <div className="flex justify-between">
                <span>Total Transactions:</span>
                <span className="font-bold">{transactions.length}</span>
              </div>
              <div className="flex justify-between">
                <span>Average Order:</span>
                <span>RM {(transactions.length > 0 ? cashSalesTotal / transactions.length : 0).toFixed(2)}</span>
              </div>
            </div>

            {dailyCash?.notes && (
              <div className="text-[10px] text-gray-600 italic pt-1">
                <strong>Notes:</strong> {dailyCash.notes}
              </div>
            )}

            {/* EDIT HISTORY AUDIT FOOTER */}
            {sessionEditLogs.length > 0 && (
              <div className="space-y-1 pt-2 pb-2 border-t-2 border-dashed border-black text-[9px] font-mono text-gray-700">
                <p className="font-bold uppercase tracking-wider text-black text-[10px]">
                  *** AUDIT LOG: RECONCILIATION EDITS ({sessionEditLogs.length}) ***
                </p>
                {sessionEditLogs.map((log, idx) => (
                  <div key={log.id || idx} className="pl-1 border-l-2 border-black py-0.5 my-1">
                    <div>
                      <strong>Edited by:</strong> {log.edited_by_name || 'Staff'} ({new Date(log.edited_at).toLocaleDateString()} {new Date(log.edited_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})
                    </div>
                    <div><strong>Reason:</strong> {log.change_reason}</div>
                    {log.previous_values && log.new_values && (
                      <div>
                        Closing Balance: RM {Number(log.previous_values.closing_balance || 0).toFixed(2)} → RM {Number(log.new_values.closing_balance || 0).toFixed(2)}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* DELETED / CANCELLED ORDERS AUDIT SECTION */}
            {deletedOrders.length > 0 && (
              <div className="space-y-1 pt-2 pb-2 border-t-2 border-dashed border-black text-[9px] font-mono text-rose-800">
                <p className="font-bold uppercase tracking-wider text-rose-900 text-[10px]">
                  *** PESANAN DIPADAM / DIBATALKAN ({deletedOrders.length}) ***
                </p>
                {deletedOrders.map((dl, idx) => (
                  <div key={dl.id || idx} className="pl-1 border-l-2 border-rose-600 py-0.5 my-1">
                    <div className="flex justify-between font-bold">
                      <span>Order #{String(dl.order_id || '').slice(0, 8)}</span>
                      <span>RM {Number(dl.amount || 0).toFixed(2)}</span>
                    </div>
                    <div>Sebab: {dl.reason || 'Dipadam'} ({new Date(dl.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})</div>
                  </div>
                ))}
              </div>
            )}

            {/* TRANSACTION ADJUSTMENT AUDIT LOG FOOTER */}
            {adjustmentLogs.length > 0 && (
              <div className="space-y-1 pt-2 pb-2 border-t-2 border-dashed border-black text-[9px] font-mono text-gray-700">
                <p className="font-bold uppercase tracking-wider text-black text-[10px]">
                  *** AUDIT LOG: ADJUSTMENT HISTORY ({adjustmentLogs.length}) ***
                </p>
                {adjustmentLogs.slice(0, 15).map((log, idx) => (
                  <div key={log.id || idx} className="pl-1 border-l-2 border-black py-0.5 my-1">
                    <div>
                      <strong>{log.target_ref}</strong> — RM {Number(log.old_amount || 0).toFixed(2)} → RM {Number(log.new_amount || 0).toFixed(2)}
                      {log.payment_method ? ` (${String(log.payment_method).toUpperCase()})` : ''}
                    </div>
                    <div>
                      <strong>By:</strong> {log.edited_by_name} ({new Date(log.edited_at).toLocaleDateString()} {new Date(log.edited_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})
                    </div>
                    <div><strong>Sebab:</strong> {log.change_reason}</div>
                  </div>
                ))}
              </div>
            )}

            <div className="text-center text-[9px] text-gray-500 pt-2 uppercase tracking-widest">
              *** END OF SHIFT REPORT ***
            </div>
          </div>

          <DialogFooter className="gap-2 flex-col sm:flex-row">
            <Button variant="outline" onClick={() => setIsPrintModalOpen(false)} className="border-slate-200 text-slate-700 hover:bg-slate-50 rounded-xl">
              Close
            </Button>
            <Button onClick={handleCopyOrShareReceiptImage} className="bg-amber-600 hover:bg-amber-500 text-white font-bold flex items-center gap-1.5 rounded-xl shadow-xs">
              <ImageIcon className="w-4 h-4" /> Share Receipt Image
            </Button>
            <Button
              type="button"
              onClick={() => {
                const el = document.getElementById('printable-sales-report');
                if (!el) {
                  window.print();
                  return;
                }
                try {
                  // Clean hidden iframe print (never blocked by mobile/iPad/Android popup blockers)
                  const existingFrame = document.getElementById('daily-closing-print-frame');
                  if (existingFrame) existingFrame.remove();

                  const iframe = document.createElement('iframe');
                  iframe.id = 'daily-closing-print-frame';
                  iframe.style.position = 'fixed';
                  iframe.style.right = '0';
                  iframe.style.bottom = '0';
                  iframe.style.width = '0';
                  iframe.style.height = '0';
                  iframe.style.border = '0';
                  document.body.appendChild(iframe);

                  const doc = iframe.contentWindow?.document;
                  if (!doc || !iframe.contentWindow) {
                    window.print();
                    return;
                  }

                  const baseHref = window.location.origin;
                  doc.open();
                  doc.write(`<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <base href="${baseHref}/" />
  <title>Daily Sales & Shift Report - Warung J&J</title>
  <style>
    @page { size: 80mm auto; margin: 4mm; }
    * { box-sizing: border-box; }
    body {
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 11px;
      line-height: 1.4;
      color: #000;
      background: #fff;
      width: 72mm;
      max-width: 100%;
      margin: 0 auto;
      padding: 6px;
    }
    img { width: 52px; height: 52px; border-radius: 9999px; object-fit: cover; display: block; margin: 0 auto 4px; border: 1px solid #000; }
    h2 { font-size: 15px; font-weight: 900; margin: 2px 0; text-transform: uppercase; }
    p { margin: 2px 0; }
    .text-center { text-align: center; }
    .flex { display: flex; align-items: baseline; gap: 6px; }
    .justify-between { justify-content: space-between; }
    .font-bold, .font-extrabold, .font-black { font-weight: 700; }
    .uppercase { text-transform: uppercase; }
    .italic { font-style: italic; }
    .truncate { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 48mm; }
    .space-y-3 > * + * { margin-top: 8px; }
    .space-y-1 > * + * { margin-top: 3px; }
    .pb-3 { padding-bottom: 8px; }
    .pb-2 { padding-bottom: 6px; }
    .pt-2 { padding-top: 6px; }
    .pt-1 { padding-top: 4px; }
    .pl-1, .pl-1\\.5 { padding-left: 6px; }
    .py-0\\.5 { padding-top: 2px; padding-bottom: 2px; }
    .my-1 { margin-top: 4px; margin-bottom: 4px; }
    .border-b-2 { border-bottom: 1.5px dashed #000; }
    .border-t-2 { border-top: 1.5px dashed #000; }
    .border-b { border-bottom: 1px dashed #666; }
    .border-t { border-top: 1px solid #999; }
    .border-l-2 { border-left: 2px solid #000; }
  </style>
</head>
<body>${el.innerHTML}</body>
</html>`);
                  doc.close();

                  let printed = false;
                  const triggerPrint = () => {
                    if (printed) return;
                    printed = true;
                    try {
                      iframe.contentWindow?.focus();
                      iframe.contentWindow?.print();
                    } catch {
                      window.print();
                    }
                    window.setTimeout(() => {
                      iframe.remove();
                    }, 3000);
                  };

                  iframe.onload = triggerPrint;
                  window.setTimeout(triggerPrint, 350);
                } catch (err) {
                  console.error('Daily closing print error:', err);
                  window.print();
                }
              }}
              className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center gap-1.5 rounded-xl shadow-xs cursor-pointer"
            >
              <Printer className="w-4 h-4" /> Print Now
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ADD EXPENSE MODAL */}
      <AddExpenseModal
        isOpen={isExpenseModalOpen}
        onClose={() => setIsExpenseModalOpen(false)}
        onSuccess={fetchData}
        dailyCashId={dailyCash?._fromFallback ? null : (dailyCash?.id || null)}
        storeId={storeId}
        defaultDate={
          txDateFilter === 'custom'
            ? txCustomDate
            : txDateFilter === 'yesterday'
              ? new Date(Date.now() - 86400000).toLocaleDateString('en-CA')
              : todayDateStr
        }
      />

      {/* EDIT EXPENSE MODAL */}
      <EditExpenseModal
        isOpen={!!editingExpense}
        onClose={() => setEditingExpense(null)}
        onSuccess={fetchData}
        expense={editingExpense}
        dailyCashId={dailyCash?.id || null}
      />

      {/* DELETE EXPENSE CONFIRMATION DIALOG */}
      <Dialog open={!!deletingExpense} onOpenChange={(open) => !open && setDeletingExpense(null)}>
        <DialogContent className="bg-white text-slate-900 border-slate-200 max-w-md font-sans rounded-3xl shadow-xl">
          <DialogHeader>
            <DialogTitle className="text-rose-600 flex items-center gap-2 text-lg font-black">
              <Trash2 className="w-5 h-5 text-rose-600" /> Delete Petty Cash Expense?
            </DialogTitle>
            <DialogDescription className="text-slate-500 text-xs">
              Are you sure you want to delete this cash expense of <span className="font-bold text-slate-900 font-mono">RM {Number(deletingExpense?.amount || 0).toFixed(2)}</span>?
            </DialogDescription>
          </DialogHeader>

          {deletingExpense && (
            <div className="bg-slate-50 p-3 rounded-2xl border border-slate-200 space-y-2 text-xs font-mono text-slate-700">
              <div><strong>Transaction Notes:</strong> {extractCleanDescriptionFromNotes(deletingExpense.notes) || deletingExpense.notes}</div>
              <div><strong>Recorded At:</strong> {new Date(deletingExpense.created_at).toLocaleString()}</div>
              {extractReceiptUrlFromNotes(deletingExpense.notes) && (
                <div className="text-emerald-700 flex items-center gap-1">
                  <Receipt className="w-3.5 h-3.5" /> Attached receipt photo will also be permanently deleted from cloud storage.
                </div>
              )}
            </div>
          )}

          <DialogFooter className="gap-2 sm:gap-0 pt-2">
            <Button variant="outline" onClick={() => setDeletingExpense(null)} className="border-slate-200 text-slate-700 hover:bg-slate-50 rounded-xl">
              Cancel
            </Button>
            <Button onClick={handleConfirmDeleteExpense} className="bg-rose-600 hover:bg-rose-500 text-white font-bold rounded-xl shadow-xs">
              Confirm Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ATTACHED EXPENSE RECEIPT IMAGE VIEW MODAL */}
      <Dialog open={!!viewReceiptUrl} onOpenChange={(open) => !open && setViewReceiptUrl(null)}>
        <DialogContent className="bg-white text-slate-900 border-slate-200 max-w-lg font-sans rounded-3xl shadow-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-lg font-black text-emerald-700">
              <Receipt className="w-5 h-5" /> Attached Expense Receipt
            </DialogTitle>
            <DialogDescription className="text-slate-500 text-xs">
              Scanned / uploaded paper receipt proof for petty cash withdrawal
            </DialogDescription>
          </DialogHeader>

          {viewReceiptUrl && (
            <div className="p-2 bg-slate-50 rounded-2xl border border-slate-200 flex flex-col items-center font-sans">
              <img
                src={viewReceiptUrl}
                alt="Expense Receipt Proof"
                className="max-h-[60vh] w-auto object-contain rounded-xl shadow-sm border border-slate-200"
              />
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setViewReceiptUrl(null)} className="border-slate-200 text-slate-700 hover:bg-slate-50 rounded-xl">
              Close Receipt View
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      </div>
    </div>
  );
}
