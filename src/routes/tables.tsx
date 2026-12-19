import { createFileRoute, Link } from '@tanstack/react-router';
import { supabase } from '@/integrations/supabase/client';
import { useState, useEffect, memo } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { 
  Plus, 
  Trash2, 
  Edit2, 
  Check, 
  Table as TableIcon,
  QrCode,
  AlertCircle,
  Clock,
  Receipt,
  Utensils,
  Bell,
  Printer
} from 'lucide-react';
import { toast } from 'sonner';
import { motion } from 'framer-motion';
import { cn } from '@/lib/utils';
import { requireStaffAuth } from '@/lib/auth-guard';
import { getTodayCashStatus, CashStatus } from '@/lib/cash-guard';
import { ReopenRegisterModal } from '@/components/ReopenRegisterModal';
import { TableQrPrintModal } from '@/components/TableQrPrintModal';
import { Skeleton } from '@/components/ui/skeleton';
import { getFriendlyErrorMessage } from '@/lib/error-utils';
import { Lock, Unlock } from 'lucide-react';
import { useCallback } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

// --- Route Definition ---

export const Route = createFileRoute('/tables')({
  ssr: false,
  beforeLoad: async ({ context, location }) => {
    return await requireStaffAuth(location, context.auth);
  },
  errorComponent: ({ error }) => (
    <div className="flex flex-col items-center justify-center min-h-screen p-4 bg-background">
      <motion.div 
        initial={{ opacity: 0, scale: 0.9 }}
        animate={{ opacity: 1, scale: 1 }}
        className="max-w-md w-full p-8 bg-card border rounded-3xl shadow-2xl text-center"
      >
        <div className="w-16 h-16 bg-destructive/10 text-destructive rounded-full flex items-center justify-center mx-auto mb-6">
          <AlertCircle className="w-8 h-8" />
        </div>
        <h1 className="text-2xl font-bold mb-2">Akses Tidak Dibenarkan</h1>
        <p className="text-muted-foreground mb-8">Sila log masuk dengan akaun staf yang sah untuk mengakses susun atur meja.</p>
        <a href="/" className="inline-flex items-center justify-center rounded-xl bg-primary px-6 py-3 text-sm font-semibold text-primary-foreground hover:bg-primary/90 transition-all">
          Kembali ke Utama
        </a>
      </motion.div>
    </div>
  ),
  component: TablesPage,
});

type TableStatus = 'available' | 'occupied' | 'reserved';

interface Table {
  id: string;
  table_number: string;
  status: TableStatus;
  qr_token: string;
  store_id: string;
}

const TableCard = memo(({ 
  table, 
  activeOrder, 
  onClick 
}: { 
  table: Table, 
  activeOrder: any, 
  onClick: (t: Table, o: any) => void 
}) => {
  const isOccupied = !!activeOrder;
  
  return (
    <motion.button
      whileHover={{ scale: 1.02 }}
      whileTap={{ scale: 0.98 }}
      onClick={() => onClick(table, activeOrder)}
      className={cn(
        "p-4 rounded-3xl border text-left flex flex-col h-32 relative overflow-hidden transition-all duration-200 ease-in-out shadow-xs hover:shadow-md",
        isOccupied 
          ? "bg-gradient-to-br from-amber-50/90 via-white to-amber-50/40 border-amber-300 ring-1 ring-amber-200/60" 
          : "bg-white border-slate-200/90 hover:border-orange-300"
      )}
    >
      <div className="flex justify-between items-start w-full">
        <span className="text-2xl font-black text-slate-900 font-mono">
          {table.table_number}
        </span>
        <div className={cn("w-3 h-3 rounded-full transition-colors duration-300", isOccupied ? "bg-amber-500 animate-pulse ring-2 ring-amber-200" : "bg-emerald-500 ring-2 ring-emerald-100")} />
      </div>
      
      <div className="mt-auto">
        {isOccupied ? (
          <>
            <p className="text-sm font-black text-amber-900 truncate">
              {activeOrder.customer_name || 'Pelanggan'}
            </p>
            <p className="text-[10px] text-slate-400 font-mono">#{activeOrder.id.slice(0,8).toUpperCase()}</p>
          </>
        ) : (
          <p className="text-xs font-medium text-slate-300">—</p>
        )}
      </div>
    </motion.button>
  );
});

function TablesPage() {
  const [activeTab, setActiveTab] = useState<'grid' | 'manage'>('grid');
  
  const [tables, setTables] = useState<Table[]>([]);
  const [activeOrders, setActiveOrders] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  
  // Manage state
  const [isAdding, setIsAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');
  const [newTableNumber, setNewTableNumber] = useState('');
  const [appBaseUrl, setAppBaseUrl] = useState('');

  // Modal state
  const [selectedTable, setSelectedTable] = useState<Table | null>(null);
  const [tableOrder, setTableOrder] = useState<any>(null);
  const { storeId, cashStatus: initialCashStatus } = Route.useRouteContext() as any;
  const [cashStatus, setCashStatus] = useState<CashStatus>(initialCashStatus?.status || 'NOT_OPENED');
  const [closedAtTime, setClosedAtTime] = useState<string | null>(initialCashStatus?.closedAt || null);
  const [isReopenModalOpen, setIsReopenModalOpen] = useState(false);
  const [isPrintModalOpen, setIsPrintModalOpen] = useState(false);
  const [tableToPrint, setTableToPrint] = useState<Table | null>(null);
  const [tablePendingDelete, setTablePendingDelete] = useState<Table | null>(null);
  const [isDeletingTable, setIsDeletingTable] = useState(false);

  const fetchCashStatus = useCallback(async () => {
    const res = await getTodayCashStatus(storeId);
    setCashStatus(res.status);
    setClosedAtTime(res.closedAt);
  }, [storeId]);

  useEffect(() => {
    fetchCashStatus();
    const cashChannel = supabase.channel(`tables_cash_guard_${Date.now()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'daily_cash' }, () => {
        fetchCashStatus();
      })
      .subscribe();

    return () => {
      supabase.removeChannel(cashChannel);
    };
  }, [fetchCashStatus]);

  useEffect(() => {
    const savedDomain = localStorage.getItem('warung_custom_qr_domain');
    if (savedDomain) {
      setAppBaseUrl(savedDomain.replace(/\/$/, ''));
    } else {
      const origin = window.location.origin.replace("-preview--", "--");
      if (origin.includes('localhost')) {
        setAppBaseUrl(((import.meta as any).env?.VITE_PUBLIC_QR_DOMAIN as string) || 'https://warungjnj.online');
      } else {
        setAppBaseUrl(origin);
      }
    }
    fetchData();
    
    // Realtime subscription instead of polling
    const channel = supabase
      .channel('tables-orders-changes')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, payload => {
        setActiveOrders(prev => {
          const newRow = payload.new as any;
          const oldRow = payload.old as any;
          if (payload.eventType === 'INSERT' && newRow.type === 'dine_in' && newRow.status !== 'completed' && newRow.status !== 'cancelled') {
            return [...prev, newRow];
          } else if (payload.eventType === 'UPDATE') {
            if (newRow.status === 'completed' || newRow.status === 'cancelled') {
              return prev.filter(o => o.id !== newRow.id);
            }
            const exists = prev.find(o => o.id === newRow.id);
            if (exists) {
              return prev.map(o => o.id === newRow.id ? newRow : o);
            } else if (newRow.type === 'dine_in') {
              return [...prev, newRow];
            }
          } else if (payload.eventType === 'DELETE') {
            return prev.filter(o => o.id !== oldRow.id);
          }
          return prev;
        });
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tables' }, payload => {
        setTables(prev => {
          const newRow = payload.new as any;
          const oldRow = payload.old as any;
          if (newRow?.table_number?.startsWith('_')) return prev;
          if (payload.eventType === 'INSERT') {
            if (prev.some(t => t.id === newRow.id)) return prev;
            return [...prev, newRow as Table].sort((a,b) => a.table_number.localeCompare(b.table_number, undefined, { numeric: true, sensitivity: 'base' }));
          }
          if (payload.eventType === 'UPDATE') {
            const exists = prev.some(t => t.id === newRow.id);
            if (exists) {
              return prev.map(t => t.id === newRow.id ? newRow as Table : t).sort((a,b) => a.table_number.localeCompare(b.table_number, undefined, { numeric: true, sensitivity: 'base' }));
            }
            return [...prev, newRow as Table].sort((a,b) => a.table_number.localeCompare(b.table_number, undefined, { numeric: true, sensitivity: 'base' }));
          }
          if (payload.eventType === 'DELETE') {
            return prev.filter(t => t.id !== oldRow.id);
          }
          return prev;
        });
      })
      .subscribe();
      
    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  const fetchData = async () => {
    // We intentionally don't set isLoading(true) for background polling
    if (tables.length === 0) setIsLoading(true);
    
    try {
      const [{ data: tablesData }, { data: ordersData }] = await Promise.all([
        supabase.from('tables').select('*'),
        supabase.from('orders')
          .select('id, table_id, status, total_amount, created_at, customer_name')
          .eq('type', 'dine_in')
          .neq('status', 'completed')
      ]);

      if (tablesData) {
        const filtered = (tablesData as Table[]).filter(t => !t.table_number?.startsWith('_'));
        const unique = Array.from(new Map(filtered.map(t => [t.id, t])).values());
        const sorted = unique.sort((a, b) => a.table_number.localeCompare(b.table_number, undefined, { numeric: true, sensitivity: 'base' }));
        setTables(sorted);
      }
      if (ordersData) setActiveOrders(ordersData);
    } catch (err) {
      console.error(err);
    } finally {
      setIsLoading(false);
    }
  };

  const handleAddTable = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newTableNumber.trim();
    if (!trimmed) return;

    if (tables.some(t => t.table_number.toLowerCase() === trimmed.toLowerCase())) {
      toast.error(`Meja ${trimmed} sudah wujud! Sila gunakan nombor meja yang lain.`);
      return;
    }

    setIsAdding(true);
    try {
      let targetStoreId = storeId;
      if (!targetStoreId) {
        try {
          const { data: { session } } = await supabase.auth.getSession();
          if (session?.user?.id) {
            const { data: user } = await supabase
              .from('users')
              .select('store_id')
              .eq('id', session.user.id)
              .maybeSingle();
            if (user?.store_id) targetStoreId = user.store_id;
          }
        } catch (e) {}
      }
      if (!targetStoreId) {
        targetStoreId = '1094d737-8104-4a55-b678-0fe9097beba0';
      }

      const qrToken = crypto.randomUUID();

      const { data, error } = await supabase
        .from('tables')
        .insert([{
          table_number: trimmed,
          qr_token: qrToken,
          store_id: targetStoreId,
          status: 'available'
        }])
        .select()
        .single();

      if (error) throw error;
      
      setTables(prev => {
        if (prev.some(t => t.id === (data as Table).id)) return prev;
        return [...prev, data as Table].sort((a, b) => a.table_number.localeCompare(b.table_number, undefined, { numeric: true, sensitivity: 'base' }));
      });
      setNewTableNumber('');
      toast.success(`Meja ${trimmed} berjaya ditambah!`);
    } catch (err: any) {
      toast.error(getFriendlyErrorMessage(err, 'Gagal menambah meja.'));
    } finally {
      setIsAdding(false);
    }
  };

  const handleDeleteTable = (table: Table) => {
    setTablePendingDelete(table);
  };

  const executeDeleteTable = async () => {
    if (!tablePendingDelete) return;
    setIsDeletingTable(true);
    try {
      const { error } = await supabase.from('tables').delete().eq('id', tablePendingDelete.id);
      if (error) {
        toast.error(getFriendlyErrorMessage(error, 'Gagal memadam meja.'));
      } else {
        setTables(prev => prev.filter(t => t.id !== tablePendingDelete.id));
        toast.success(`Meja ${tablePendingDelete.table_number} berjaya dipadam.`);
        setTablePendingDelete(null);
      }
    } finally {
      setIsDeletingTable(false);
    }
  };

  const handleSaveEdit = async (id: string) => {
    const trimmed = editValue.trim();
    if (!trimmed) return;
    if (tables.some(t => t.id !== id && t.table_number.toLowerCase() === trimmed.toLowerCase())) {
      toast.error(`Meja ${trimmed} sudah wujud! Sila gunakan nombor meja yang lain.`);
      return;
    }
    const { error } = await supabase.from('tables').update({ table_number: trimmed }).eq('id', id);
    if (error) {
      toast.error(getFriendlyErrorMessage(error, 'Gagal mengemas kini nombor meja.'));
    } else {
      setTables(prev => prev.map(t => t.id === id ? { ...t, table_number: trimmed } : t).sort((a, b) => a.table_number.localeCompare(b.table_number, undefined, { numeric: true, sensitivity: 'base' })));
      setEditingId(null);
      toast.success('Nombor meja berjaya dikemas kini');
    }
  };
  
  const handleMarkReady = async (orderId: string) => {
    try {
      const { error } = await supabase.from('orders').update({ 
        status: 'ready',
        ready_at: new Date().toISOString()
      } as any).eq('id', orderId);
      if (error) throw error;
      toast.success('Order marked ready');
      setSelectedTable(null);
      fetchData();
    } catch (err: any) {
      toast.error('Failed to update order');
    }
  };

  const handleCloseTable = async (orderId: string) => {
    try {
      const { error } = await supabase.from('orders').update({ 
        status: 'completed',
        completed_at: new Date().toISOString()
      } as any).eq('id', orderId);
      if (error) throw error;
      toast.success('Table closed and order completed');
      setSelectedTable(null);
      fetchData();
    } catch (err: any) {
      toast.error('Failed to close table');
    }
  };

  const getWaitTime = (createdAt: string) => {
    const diff = Date.now() - new Date(createdAt).getTime();
    return Math.floor(diff / 60000); // minutes
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-[#f8fafc] p-4 md:p-8">
        <div className="max-w-7xl mx-auto space-y-6">
          <div className="bg-white border border-slate-200/90 p-6 rounded-3xl flex flex-col md:flex-row justify-between gap-4">
            <div className="space-y-2">
              <Skeleton className="h-8 w-56 rounded-xl" />
              <Skeleton className="h-4 w-72 rounded-lg" />
            </div>
            <div className="flex gap-2">
              <Skeleton className="h-10 w-44 rounded-2xl" />
              <Skeleton className="h-10 w-40 rounded-2xl" />
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
            {Array.from({ length: 10 }).map((_, idx) => (
              <div key={idx} className="bg-white border border-slate-200/90 rounded-3xl p-4 h-32 flex flex-col justify-between">
                <div className="flex justify-between items-start">
                  <Skeleton className="h-8 w-12 rounded-lg" />
                  <Skeleton className="h-3 w-3 rounded-full" />
                </div>
                <Skeleton className="h-4 w-20 rounded-md" />
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#f8fafc] text-slate-900 p-4 md:p-8 font-sans">
      <div className="max-w-7xl mx-auto space-y-6">
      {/* CASH GUARD BANNERS */}
      {cashStatus === 'NOT_OPENED' && (
        <div className="bg-amber-50 border border-amber-200 p-4 rounded-2xl text-amber-950 flex flex-col md:flex-row justify-between items-center gap-3 shadow-xs">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-amber-500 rounded-2xl text-white shadow-xs">
              <Lock className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-base md:text-lg font-black text-amber-950 flex items-center gap-2">
                ⛔ KAUNTER BELUM DIBUKA (REGISTER NOT OPENED)
                <span className="text-xs font-mono bg-amber-100 text-amber-800 px-2.5 py-0.5 rounded-full border border-amber-300 font-bold">
                  Perlu Wang Apungan
                </span>
              </h2>
              <p className="text-xs text-amber-800 font-medium">
                Sesi daftar tunai hari ini belum dibuka. Anda perlu memasukkan wang apungan di Pengurusan Tunai sebelum memulakan urusan meja & pesanan.
              </p>
            </div>
          </div>
          
          <Link
            to="/cash"
            search={{ reason: 'not_opened' }}
            className="bg-orange-500 hover:bg-orange-600 text-white font-black px-5 py-2.5 rounded-xl shadow-xs flex items-center gap-2 text-sm whitespace-nowrap active:scale-95 transition-all cursor-pointer"
          >
            <Unlock className="w-4 h-4" /> Buka Kaunter Sekarang 💵
          </Link>
        </div>
      )}

      {cashStatus === 'CLOSED' && (
        <div className="bg-rose-50 border border-rose-200 p-4 rounded-2xl text-rose-950 flex flex-col md:flex-row justify-between items-center gap-3 shadow-xs">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-rose-500 rounded-2xl text-white shadow-xs">
              <Lock className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-base md:text-lg font-black text-rose-950 flex items-center gap-2">
                ⛔ KAUNTER TELAH DITUTUP HARI INI (COUNTER CLOSED)
                {closedAtTime && (
                  <span className="text-xs font-mono bg-rose-100 text-rose-800 px-2.5 py-0.5 rounded-full border border-rose-200 font-bold">
                    Ditutup jam {new Date(closedAtTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                )}
              </h2>
              <p className="text-xs text-rose-700 font-medium">
                Sif daftar tunai hari ini telah ditutup. Pengurusan meja dan pesanan baharu dikunci.
              </p>
            </div>
          </div>
          
          <div className="flex items-center gap-2">
            <Link
              to="/cash"
              className="bg-slate-800 hover:bg-slate-900 text-white font-black px-4 py-2.5 rounded-xl shadow-xs text-xs whitespace-nowrap"
            >
              Pengurusan Tunai
            </Link>
            <button
              onClick={() => setIsReopenModalOpen(true)}
              className="bg-orange-500 hover:bg-orange-600 text-white font-black px-5 py-2.5 rounded-xl shadow-xs flex items-center gap-2 text-sm whitespace-nowrap active:scale-95 transition-all cursor-pointer"
            >
              <Unlock className="w-4 h-4" /> Buka Semula Daftar Tunai
            </button>
          </div>
        </div>
      )}

      {/* HEADER CARD */}
      <div className="bg-white border border-slate-200/90 p-6 rounded-3xl shadow-xs flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-black text-slate-900 tracking-tight flex items-center gap-2.5">
            <span>Table Management</span>
            <span className="text-xs font-mono font-bold bg-orange-100 text-orange-700 px-2.5 py-0.5 rounded-full border border-orange-200">
              {tables.length} Meja
            </span>
          </h1>
          <p className="text-xs text-slate-500 font-mono mt-1">Pantau status meja & cetak pelekat QR kod pesanan Warung J&J</p>
        </div>
        
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setTableToPrint(null);
              setIsPrintModalOpen(true);
            }}
            className="px-4 py-2 rounded-2xl text-xs font-black bg-orange-500 hover:bg-orange-600 text-white shadow-md shadow-orange-500/20 transition-all flex items-center gap-1.5 active:scale-95 cursor-pointer"
            title="Cetak pelekat QR kod meja untuk Warung J&J (Standee / Sticker)"
          >
            <Printer className="w-4 h-4" />
            <span>Cetak Pelekat QR (15 Meja)</span>
          </button>

          <div className="flex bg-slate-100 p-1 rounded-2xl border border-slate-200/80">
            <button 
              onClick={() => setActiveTab('grid')}
              className={cn("px-5 py-2 rounded-xl text-xs md:text-sm font-bold transition-all cursor-pointer", activeTab === 'grid' ? "bg-orange-500 shadow-sm text-white font-black" : "text-slate-600 hover:text-slate-900")}
            >
              Live Grid
            </button>
            <button 
              onClick={() => setActiveTab('manage')}
              className={cn("px-5 py-2 rounded-xl text-xs md:text-sm font-bold transition-all cursor-pointer", activeTab === 'manage' ? "bg-orange-500 shadow-sm text-white font-black" : "text-slate-600 hover:text-slate-900")}
            >
              Manage Setup
            </button>
          </div>

          <Link
            to="/settings"
            search={{ tab: 'waiter_call' } as any}
            className="px-3.5 py-2 rounded-2xl text-xs font-bold bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 transition-all flex items-center gap-1.5 shadow-xs active:scale-95"
            title="Ubahsuai Pilihan Bantuan Meja (Buzzer)"
          >
            <Bell className="w-3.5 h-3.5 text-amber-600 animate-bounce" />
            <span>Panggil Pelayan</span>
          </Link>
        </div>
      </div>

      {activeTab === 'grid' && (() => {
        const assignedOrderIds = new Set<string>();
        const tableOrderMap = new Map<string, any>();

        // 1. Match orders that explicitly have a table_id
        for (const table of tables) {
          const directOrder = activeOrders.find(o => o.table_id === table.id && !assignedOrderIds.has(o.id));
          if (directOrder) {
            tableOrderMap.set(table.id, directOrder);
            assignedOrderIds.add(directOrder.id);
          }
        }

        // 2. Assign remaining active orders (e.g. customer-name-only orders from /counter) to free table slots
        const unassignedOrders = activeOrders.filter(o => !o.table_id && !assignedOrderIds.has(o.id));
        let unassignedIdx = 0;
        for (const table of tables) {
          if (!tableOrderMap.has(table.id) && unassignedIdx < unassignedOrders.length) {
            const order = unassignedOrders[unassignedIdx++];
            tableOrderMap.set(table.id, order);
            assignedOrderIds.add(order.id);
          }
        }

        return (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
            {tables.map(table => {
              const activeOrder = tableOrderMap.get(table.id) || null;
              
              return (
                <TableCard 
                  key={table.id}
                  table={table}
                  activeOrder={activeOrder}
                  onClick={(t, o) => {
                    if (cashStatus !== 'OPEN') {
                      toast.error(cashStatus === 'NOT_OPENED' 
                        ? "Kaunter belum dibuka! Sila buka kaunter terlebih dahulu di Pengurusan Tunai." 
                        : "Kaunter telah ditutup! Urus niaga pesanan meja disekat.");
                      return;
                    }
                    setSelectedTable(t);
                    setTableOrder(o);
                  }}
                />
              )
            })}
          </div>
        );
      })()}

      {activeTab === 'manage' && (
        <div className="bg-white border border-slate-200/90 rounded-3xl p-6 shadow-xs space-y-6">
          
          {/* PHONE CAMERA QR CODE DOMAIN CONFIG */}
          <div className="bg-slate-50 border border-slate-200/80 p-4 rounded-2xl space-y-3 font-mono">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <QrCode className="w-4 h-4 text-orange-500" /> Phone Camera QR Code Domain URL
                </h3>
                <p className="text-[11px] text-slate-500">
                  URL embedded in QR codes: <strong className="text-orange-600">{appBaseUrl || 'https://warungjnj.online'}</strong>
                </p>
              </div>
              
              <div className="flex items-center gap-2 w-full sm:w-auto">
                <input
                  type="text"
                  placeholder="cth: https://warungjnj.online"
                  value={appBaseUrl}
                  onChange={(e) => {
                    const val = e.target.value;
                    setAppBaseUrl(val);
                    localStorage.setItem('warung_custom_qr_domain', val);
                  }}
                  className="bg-white border border-slate-200 text-xs text-slate-900 px-3 py-2 rounded-xl font-mono outline-none focus:ring-1 focus:ring-orange-500 flex-1 sm:w-80 shadow-xs"
                />
                <button
                  type="button"
                  onClick={() => {
                    localStorage.removeItem('warung_custom_qr_domain');
                    const origin = window.location.origin.replace("-preview--", "--");
                    if (origin.includes('localhost')) {
                      setAppBaseUrl(((import.meta as any).env?.VITE_PUBLIC_QR_DOMAIN as string) || 'https://warungjnj.online');
                    } else {
                      setAppBaseUrl(origin);
                    }
                    toast.success("Domain QR ditetapkan semula ke pautan awam.");
                  }}
                  className="bg-white hover:bg-slate-50 text-slate-700 text-xs font-mono px-3 py-2 rounded-xl border border-slate-200 shrink-0 shadow-xs"
                >
                  Reset
                </button>
              </div>
            </div>
            
            {appBaseUrl.includes('localhost') ? (
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-amber-900 text-xs font-sans">
                <strong>Makluman Kamera Telefon:</strong> Pautan kod QR semasa ditetapkan ke <code className="font-mono text-slate-900 bg-amber-100 px-1 py-0.5 rounded">localhost</code>. Telefon pintar tidak boleh mengakses pautan tempatan. Masukkan domain awam (cth. <code className="font-mono text-orange-700 bg-amber-100 px-1 py-0.5 rounded">https://warungjnj.online</code>) di atas.
              </div>
            ) : (
              <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-900 text-xs font-sans flex items-center gap-2">
                <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>Ready for physical phone cameras! Scanned QR codes will connect directly to <strong className="font-mono text-emerald-800">{appBaseUrl}</strong>.</span>
              </div>
            )}
          </div>

          <form onSubmit={handleAddTable} className="flex gap-2 max-w-sm">
            <input
              type="text"
              value={newTableNumber}
              onChange={(e) => setNewTableNumber(e.target.value)}
              placeholder="New table number (e.g. A1)"
              className="bg-slate-50 border border-slate-200 px-4 py-2.5 rounded-2xl flex-1 text-sm font-medium text-slate-900 placeholder-slate-400 focus:bg-white focus:ring-2 focus:ring-orange-500 outline-none transition-all shadow-xs"
              disabled={isAdding}
            />
            <button 
              type="submit" 
              className="bg-orange-500 hover:bg-orange-600 text-white px-6 py-2.5 rounded-2xl text-sm font-black shadow-xs disabled:opacity-50 flex items-center gap-2 active:scale-95 transition-all"
              disabled={isAdding}
            >
              <Plus className="w-4 h-4" />
              Add
            </button>
          </form>

          <div className="space-y-3">
            {tables.map((table) => (
              <div key={table.id} className="flex items-center justify-between p-4 bg-white border border-slate-200/90 rounded-2xl shadow-xs gap-3">
                <div className="flex items-center gap-4">
                  {editingId === table.id ? (
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={editValue}
                        onChange={(e) => setEditValue(e.target.value)}
                        placeholder="Nombor meja"
                        autoFocus
                        className="w-24 bg-slate-50 border border-orange-400 rounded-xl px-3 py-2 text-sm font-black text-slate-900 font-mono outline-none focus:ring-2 focus:ring-orange-500"
                      />
                      <button
                        type="button"
                        onClick={() => handleSaveEdit(table.id)}
                        className="p-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-xl transition-colors cursor-pointer"
                        title="Simpan Nombor Meja"
                      >
                        <Check className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="px-2.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl text-xs font-bold transition-colors cursor-pointer"
                      >
                        Batal
                      </button>
                    </div>
                  ) : (
                    <div className="w-12 h-12 bg-slate-100 border border-slate-200 rounded-xl flex items-center justify-center font-black text-lg text-slate-900 font-mono">
                      {table.table_number}
                    </div>
                  )}
                  <div className="bg-white p-1.5 rounded-xl border border-slate-200 shadow-xs">
                    <QRCodeSVG value={`${appBaseUrl}/t/${table.qr_token}`} size={42} />
                  </div>
                </div>
                
                <div className="flex items-center gap-2">
                  <button 
                    type="button"
                    onClick={() => {
                      setTableToPrint(table);
                      setIsPrintModalOpen(true);
                    }} 
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-orange-50 hover:bg-orange-100 text-orange-800 border border-orange-200 rounded-xl text-xs font-bold transition-all active:scale-95 shadow-2xs cursor-pointer"
                    title={`Cetak Pelekat QR Meja ${table.table_number}`}
                  >
                    <Printer className="w-3.5 h-3.5 text-orange-600" />
                    <span>Cetak Pelekat</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingId(table.id);
                      setEditValue(table.table_number);
                    }}
                    className="p-2 hover:bg-slate-100 rounded-xl text-slate-500 hover:text-slate-800 transition-colors cursor-pointer"
                    title="Ubah Nombor Meja"
                  >
                    <Edit2 className="w-4 h-4" />
                  </button>
                  <button type="button" onClick={() => handleDeleteTable(table)} className="p-2 hover:bg-rose-50 text-rose-600 rounded-xl transition-colors cursor-pointer" title="Padam Meja">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
            {tables.length === 0 && (
              <div className="text-center py-12 text-slate-400 border-2 border-dashed border-slate-200 rounded-2xl">
                <TableIcon className="w-12 h-12 mx-auto mb-4 opacity-30" />
                <p className="font-semibold">No tables configured yet.</p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Table Detail Modal */}
      <Dialog open={!!selectedTable} onOpenChange={(open) => !open && setSelectedTable(null)}>
        <DialogContent className="max-w-md sm:rounded-3xl p-0 overflow-hidden border border-slate-200 bg-white text-slate-900 shadow-2xl">
          {selectedTable && (
            <>
              <div className={cn(
                "p-6 text-white relative overflow-hidden",
                tableOrder ? "bg-gradient-to-br from-amber-500 to-amber-600" : "bg-gradient-to-br from-orange-500 to-orange-600"
              )}>
                <div className="absolute top-0 right-0 p-8 opacity-15">
                  <TableIcon className="w-32 h-32" />
                </div>
                <div className="relative z-10">
                  <h2 className="text-4xl font-black mb-1 font-mono">Table {selectedTable.table_number}</h2>
                  <p className="text-white/95 font-black uppercase tracking-widest text-sm">
                    {tableOrder ? (tableOrder.customer_name || 'Pelanggan') : 'Kosong'}
                  </p>
                </div>
              </div>
              
              <div className="p-6 bg-white text-slate-900">
                {tableOrder ? (
                  <div className="space-y-6">
                    <div className="grid grid-cols-2 gap-4">
                      <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-4">
                        <p className="text-xs text-slate-500 font-bold uppercase mb-1 flex items-center gap-1 font-mono"><Receipt className="w-3 h-3 text-orange-500"/> Order ID</p>
                        <p className="font-mono text-sm font-bold text-slate-900">#{tableOrder.id.slice(0,8).toUpperCase()}</p>
                      </div>
                      <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-4">
                        <p className="text-xs text-slate-500 font-bold uppercase mb-1 flex items-center gap-1 font-mono"><Clock className="w-3 h-3 text-amber-500"/> Wait Time</p>
                        <p className="font-mono text-sm font-bold text-slate-900">{getWaitTime(tableOrder.created_at)} min</p>
                      </div>
                      <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-4">
                        <p className="text-xs text-slate-500 font-bold uppercase mb-1 flex items-center gap-1 font-mono"><Utensils className="w-3 h-3 text-sky-500"/> Status</p>
                        <p className="font-mono text-sm font-black uppercase text-amber-600">{tableOrder.status}</p>
                      </div>
                      <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-4">
                        <p className="text-xs text-slate-500 font-bold uppercase mb-1 font-mono">Total</p>
                        <p className="font-mono text-sm font-black text-orange-600">RM {tableOrder.total_amount.toFixed(2)}</p>
                      </div>
                    </div>
                    
                    <div className="flex flex-col gap-2 pt-4">
                      <a href="/orders" className="w-full text-center bg-slate-100 hover:bg-slate-200 text-slate-800 py-3 rounded-2xl font-bold transition-all shadow-xs">
                        View Orders Page
                      </a>
                      {tableOrder.status !== 'ready' && (
                        <button onClick={() => handleMarkReady(tableOrder.id)} className="w-full bg-amber-500 hover:bg-amber-600 text-white font-black py-3 rounded-2xl transition-all shadow-xs">
                          Mark Ready
                        </button>
                      )}
                      <button onClick={() => handleCloseTable(tableOrder.id)} className="w-full bg-orange-500 hover:bg-orange-600 text-white py-3 rounded-2xl font-black transition-all shadow-md shadow-orange-500/20">
                        Complete Order & Close Table
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4 text-center">
                    <div className="bg-slate-50 border border-slate-200/80 rounded-3xl p-5 flex flex-col items-center">
                      <div className="flex items-center gap-2 mb-3">
                        <img src="/logo.png" alt="Warung J&J" className="w-8 h-8 rounded-full border border-orange-400" />
                        <span className="text-xs font-black text-slate-900 font-mono">Meja {selectedTable.table_number}</span>
                      </div>
                      <div className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-xs mb-3">
                        <QRCodeSVG value={`${appBaseUrl}/t/${selectedTable.qr_token}`} size={160} level="H" />
                      </div>
                      <p className="text-[11px] text-slate-500 font-medium">Imbas untuk pesanan meja Warung J&J</p>
                    </div>
                    
                    <button
                      type="button"
                      onClick={() => {
                        setTableToPrint(selectedTable);
                        setIsPrintModalOpen(true);
                      }}
                      className="w-full flex items-center justify-center gap-2 bg-slate-900 hover:bg-slate-800 text-white py-3 rounded-2xl font-black text-xs transition-colors shadow-xs active:scale-95 cursor-pointer"
                    >
                      <Printer className="w-4 h-4 text-orange-400" />
                      <span>Cetak Pelekat Meja {selectedTable.table_number} (QR Sticker)</span>
                    </button>

                    <a href={`/t/${selectedTable.qr_token}`} target="_blank" rel="noreferrer" className="block w-full bg-orange-500 hover:bg-orange-600 text-white py-3 rounded-2xl font-black text-xs transition-colors shadow-md shadow-orange-500/20 text-center">
                      Buka Menu Digital Meja
                    </a>
                  </div>
                )}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* REOPEN REGISTER MODAL */}
      <ReopenRegisterModal
        isOpen={isReopenModalOpen}
        onClose={() => setIsReopenModalOpen(false)}
        onSuccess={fetchCashStatus}
        closedAt={closedAtTime}
      />

      {/* TABLE QR PRINT STICKER MODAL */}
      <TableQrPrintModal
        isOpen={isPrintModalOpen}
        onClose={() => {
          setIsPrintModalOpen(false);
          setTableToPrint(null);
        }}
        tables={tables}
        selectedTable={tableToPrint}
        appBaseUrl={appBaseUrl}
      />

      {/* CONFIRM DELETE TABLE DIALOG */}
      <Dialog
        open={Boolean(tablePendingDelete)}
        onOpenChange={(open) => {
          if (!open && !isDeletingTable) setTablePendingDelete(null);
        }}
      >
        <DialogContent className="bg-white border border-slate-200 text-slate-900 max-w-sm rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-rose-700">
              Padam Meja {tablePendingDelete?.table_number}?
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-600">
              Meja dan kod QR berkaitan akan dipadamkan secara kekal daripada senarai premis.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-2">
            <button
              type="button"
              disabled={isDeletingTable}
              onClick={() => setTablePendingDelete(null)}
              className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={isDeletingTable}
              onClick={executeDeleteTable}
              className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold"
            >
              {isDeletingTable ? 'Memadam...' : 'Ya, Padam Meja'}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      </div>
    </div>
  );
}
