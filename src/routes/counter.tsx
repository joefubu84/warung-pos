import { createFileRoute, Link } from '@tanstack/react-router';
import { supabase } from '@/integrations/supabase/client';
import { useState, useEffect, useRef, useCallback } from 'react';
import { requireOrderingAuth } from '@/lib/auth-guard';
import { getActiveStaffUser } from '@/lib/staff-access-config';
import { getTodayCashStatus, CashStatus } from '@/lib/cash-guard';
import { ReopenRegisterModal } from '@/components/ReopenRegisterModal';
import { 
  Dialog, 
  DialogContent, 
  DialogHeader, 
  DialogTitle, 
  DialogDescription,
  DialogFooter 
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Plus, Minus, Search, Trash2, ShoppingCart, CheckCircle2, Lock, Unlock, AlertTriangle, Split, Globe, Radio, Bell, Flame, Maximize, Minimize, Volume2 } from "lucide-react";
import { COMMON_MODIFIERS, detectModifierBadges } from "@/lib/kitchen-checklist-config";
import { QuickStockModal } from "@/components/QuickStockModal";
import { Skeleton } from "@/components/ui/skeleton";
import { getFriendlyErrorMessage } from "@/lib/error-utils";
import {
  COUNTER_READY_MP3,
  playKitchenSound,
  unlockAudio,
  primeAlertTracks,
  startLoopingAlertTrack,
  stopLoopingAlertTrack,
} from '@/lib/sounds';
import { toast } from 'sonner';

export const Route = createFileRoute('/counter')({
  ssr: false,
  beforeLoad: async ({ context, location }: any) => {
    return await requireOrderingAuth(location, context.auth);
  },
  component: CounterPage,
});

interface Table {
  id: string;
  table_number: string;
}

interface MenuItem {
  id: string;
  name: string;
  price: number;
  category?: string;
  stock_count?: number | null;
  image_url?: string | null;
}

interface CartItem {
  id: string; // temp id for list rendering
  menuItemId: string;
  name: string;
  price: number;
  quantity: number;
  fulfillmentType: 'dine_in' | 'takeaway';
  containerSize?: 'small' | 'large' | null;
  containerCharge?: number;
  notes?: string;
}

function CounterPage() {
  const [tables, setTables] = useState<Table[]>([]);
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  
  // Pos states
  const [searchMenuQuery, setSearchMenuQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  
  // Cart states
  const [cart, setCart] = useState<CartItem[]>([]);
  const [customerName, setCustomerName] = useState('');
  const [selectedTableId, setSelectedTableId] = useState('');
  const [orderType, setOrderType] = useState<'dine_in' | 'takeaway'>('dine_in');
  
  // Submission
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [isClearCartConfirmOpen, setIsClearCartConfirmOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Phase 2: Discount & Split Payment
  const [discount, setDiscount] = useState<{type: 'fixed'|'percentage', value: number}>({ type: 'fixed', value: 0 });
  const [discountInput, setDiscountInput] = useState<string>('');
  const [splitPayments, setSplitPayments] = useState<{amount: number, method: 'cash'|'card'|'qr'|'bank_transfer'}[]>([]);
  const [paymentMode, setPaymentMode] = useState<'full' | 'split'>('full');

const addSplitPayment = () => {
    setSplitPayments([...splitPayments, { amount: 0, method: 'cash' }]);
  };

  const updateSplitPayment = (index: number, field: 'amount' | 'method', value: any) => {
    const newSplits = [...splitPayments];
    const updated = { ...newSplits[index] };
    if (field === 'amount') updated.amount = Number(value) || 0;
    if (field === 'method') updated.method = value;
    newSplits[index] = updated as { amount: number; method: 'cash' | 'card' | 'qr' | 'bank_transfer' };
    setSplitPayments(newSplits);
  };

  const removeSplitPayment = (index: number) => {
    setSplitPayments(splitPayments.filter((_, i) => i !== index));
  };
  
  const totalSplitAmount = splitPayments.reduce((sum, sp) => sum + (Number(sp.amount) || 0), 0);
  
  const cartTotal = cart.reduce((sum, item) => sum + ((item.price + (item.containerCharge || 0)) * item.quantity), 0);
  
  const rawDiscount = discount.type === 'percentage' 
    ? cartTotal * (discount.value / 100)
    : discount.value;
  const effectiveDiscount = Math.min(Math.max(0, rawDiscount), cartTotal);
  const finalTotal = cartTotal - effectiveDiscount;
  const [passThroughAmount, setPassThroughAmount] = useState<string>('');
  const [passThroughNote, setPassThroughNote] = useState<string>('Gerai Minuman');
  const passThroughVal = Math.max(0, Number.parseFloat(passThroughAmount) || 0);

  // Use cent-math for reliable split payment matching
  const toCents = (n: number) => Math.round(n * 100);
  const finalCents = toCents(finalTotal);
  const splitCents = splitPayments.reduce((s, sp) => s + toCents(Number(sp.amount) || 0), 0);
  const splitDeltaCents = splitCents - finalCents; // >0 over, <0 under, 0 exact
  const isSplitBalanced = splitDeltaCents === 0;

  const beepAudio = useRef<HTMLAudioElement | null>(null);



  const { storeId, cashStatus: initialCashStatus } = Route.useRouteContext() as any;
  const [cashStatus, setCashStatus] = useState<CashStatus>(initialCashStatus?.status || 'NOT_OPENED');
  const [closedAtTime, setClosedAtTime] = useState<string | null>(initialCashStatus?.closedAt || null);
  const [isReopenModalOpen, setIsReopenModalOpen] = useState(false);
  const [showDuitNowModal, setShowDuitNowModal] = useState(false);
  const [adminCompactTab, setAdminCompactTab] = useState<'menu' | 'cart'>('menu');
  const activeStaffUser = typeof window !== 'undefined' ? getActiveStaffUser() : null;
  const isAdminUser = activeStaffUser?.role === 'admin';
  const [isOnlineOrderingEnabled, setIsOnlineOrderingEnabled] = useState<boolean>(true);
  const [isUpdatingOnlineStatus, setIsUpdatingOnlineStatus] = useState<boolean>(false);
  const [isStockModalOpen, setIsStockModalOpen] = useState(false);
  const [soldOutCount, setSoldOutCount] = useState<number>(0);
  
  // Large Table Call Waiter Alert Modal / Banner state
  const [activeWaiterAlert, setActiveWaiterAlert] = useState<{
    id: string;
    tableNumber: string;
    message: string;
    timestamp: string;
  } | null>(null);

  // Ready-to-Serve Order Alert Queue (plays configured Cashier Alert sound continuously until cashier acknowledges)
  const [readyOrderAlerts, setReadyOrderAlerts] = useState<Array<{
    id: string;
    label: string;
    type: string;
    readyAt: string;
  }>>([]);
  const seenReadyOrderIdsRef = useRef<Set<string>>(new Set());
  const [cashierAudioConfig, setCashierAudioConfig] = useState<{ choice: string; url: string | null }>({
    choice: 'custom',
    url: COUNTER_READY_MP3,
  });
  const cashierAudioConfigRef = useRef<{ choice: string; url: string | null }>({
    choice: 'custom',
    url: COUNTER_READY_MP3,
  });

  // Fullscreen state
  const [isFullscreen, setIsFullscreen] = useState<boolean>(() => {
    if (typeof document !== 'undefined') {
      return !!document.fullscreenElement;
    }
    return false;
  });

  const toggleFullscreen = () => {
    try {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen().catch((err) => {
          console.warn('Fullscreen request failed:', err);
        });
      } else {
        if (document.exitFullscreen) {
          document.exitFullscreen().catch((err) => {
            console.warn('Exit fullscreen failed:', err);
          });
        }
      }
    } catch (e) {
      console.warn('Fullscreen toggle error:', e);
    }
  };

  useEffect(() => {
    const handleFsChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  // Try auto fullscreen on user's first click or tap on counter
  useEffect(() => {
    const triggerAutoFullscreen = () => {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen().catch(() => {
          // Browsers require explicit user interaction; if suppressed, ignore safely
        });
      }
    };
    window.addEventListener('click', triggerAutoFullscreen, { once: true });
    window.addEventListener('touchstart', triggerAutoFullscreen, { once: true });
    return () => {
      window.removeEventListener('click', triggerAutoFullscreen);
      window.removeEventListener('touchstart', triggerAutoFullscreen);
    };
  }, []);

  const fetchCashStatus = useCallback(async () => {
    const res = await getTodayCashStatus(storeId);
    setCashStatus(res.status);
    setClosedAtTime(res.closedAt);
  }, [storeId]);

  const fetchStoreSettings = useCallback(async () => {
    try {
      const [{ data }, { data: lpcData }] = await Promise.all([
        supabase
          .from('stores')
          .select('id, settings')
          .eq('id', storeId)
          .maybeSingle(),
        supabase
          .from('landing_page_config')
          .select('config')
          .limit(1)
          .maybeSingle(),
      ]);

      const settings = (data?.settings as any) || {};
      if (data) {
        setIsOnlineOrderingEnabled(settings.online_ordering_enabled !== false);
      }

      let localPrinter: any = null;
      try {
        const raw = localStorage.getItem('warung_printer_settings');
        if (raw) localPrinter = JSON.parse(raw);
      } catch {}

      const cloudPrinter = (lpcData?.config as any)?.printer || {};
      const storePrinter = settings.printer || {};
      const choice =
        cloudPrinter.cashier_sound_choice ||
        cloudPrinter.badge_colors?.__cashier_sound_choice ||
        storePrinter.cashier_sound_choice ||
        storePrinter.badge_colors?.__cashier_sound_choice ||
        localPrinter?.cashier_sound_choice ||
        localPrinter?.badge_colors?.__cashier_sound_choice ||
        'custom';
      const url =
        cloudPrinter.cashier_sound_file_url ??
        cloudPrinter.badge_colors?.__cashier_sound_file_url ??
        storePrinter.cashier_sound_file_url ??
        storePrinter.badge_colors?.__cashier_sound_file_url ??
        localPrinter?.cashier_sound_file_url ??
        localPrinter?.badge_colors?.__cashier_sound_file_url ??
        COUNTER_READY_MP3;

      const nextCfg = { choice, url };
      cashierAudioConfigRef.current = nextCfg;
      setCashierAudioConfig(nextCfg);
    } catch (e) {
      console.warn('Failed to fetch store settings:', e);
    }
  }, [storeId]);

  const handleToggleOnlineOrders = async () => {
    if (!storeId) return;
    setIsUpdatingOnlineStatus(true);
    const newStatus = !isOnlineOrderingEnabled;
    try {
      const { data: currentStore } = await supabase
        .from('stores')
        .select('settings')
        .eq('id', storeId)
        .single();

      const existingSettings = (currentStore?.settings as any) || {};
      const { error } = await supabase
        .from('stores')
        .update({
          settings: {
            ...existingSettings,
            online_ordering_enabled: newStatus
          }
        })
        .eq('id', storeId);

      if (error) throw error;
      setIsOnlineOrderingEnabled(newStatus);
      if (newStatus) {
        toast.success('🟢 Pesanan Online kini DIBUKA (Delivery & Meja QR Aktif)!');
      } else {
        toast.error('🔴 Pesanan Online kini DITUTUP (Pesanan pelanggan disekat).');
      }
    } catch (err: any) {
      console.error('Failed to toggle online ordering status:', err);
      toast.error('Gagal mengemas kini status pesanan online.');
    } finally {
      setIsUpdatingOnlineStatus(false);
    }
  };

  useEffect(() => {
    fetchInitialData();
    fetchCashStatus();
    fetchStoreSettings();
    beepAudio.current = new Audio('https://assets.mixkit.co/active_storage/sfx/2568/2568-preview.mp3');

    const cashChannel = supabase.channel(`counter_cash_guard_${Date.now()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'daily_cash' }, () => {
        fetchCashStatus();
      })
      .subscribe();

    const storeChannel = supabase.channel(`counter_store_settings_${Date.now()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'stores' }, () => {
        fetchStoreSettings();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'landing_page_config' }, () => {
        fetchStoreSettings();
      })
      .subscribe();

    // Table Service Buzzer Channel & Database Status Listener
    const handleBuzzerNotice = (detail: any) => {
      if (detail) {
        playBeep();
        toast.warning(`🛎️ Meja #${detail.table_number}: ${detail.message}`, {
          duration: 8000,
        });
        setActiveWaiterAlert({
          id: `buzzer_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          tableNumber: String(detail.table_number || '?'),
          message: detail.message || 'Panggilan Pelayan',
          timestamp: detail.timestamp || new Date().toISOString()
        });
      }
    };

    const buzzerChannel = supabase.channel('warung_table_buzzer')
      .on('broadcast', { event: 'call_waiter' }, (payload: any) => {
        handleBuzzerNotice(payload?.payload);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tables' }, (payload: any) => {
        const newRow = payload.new as any;
        const oldRow = payload.old as any;
        if (newRow?.status && typeof newRow.status === 'string' && newRow.status.startsWith('BUZZER:')) {
          try {
            const rawJson = newRow.status.slice('BUZZER:'.length);
            const parsed = JSON.parse(rawJson);
            handleBuzzerNotice(parsed);
          } catch (e) {
            console.warn('Error parsing BUZZER status in counter:', e);
          }
        }

        // Keep counter tables in sync
        if (payload.eventType === 'INSERT') {
          if (!newRow?.table_number?.startsWith('_')) {
            setTables(prev => {
              if (prev.some(t => t.id === newRow.id)) return prev;
              return [...prev, newRow as Table].sort((a, b) => a.table_number.localeCompare(b.table_number, undefined, { numeric: true, sensitivity: 'base' }));
            });
          }
        } else if (payload.eventType === 'DELETE') {
          setTables(prev => prev.filter(t => t.id !== oldRow.id));
        } else if (payload.eventType === 'UPDATE') {
          if (!newRow?.table_number?.startsWith('_')) {
            setTables(prev => prev.map(t => t.id === newRow.id ? (newRow as Table) : t).sort((a, b) => a.table_number.localeCompare(b.table_number, undefined, { numeric: true, sensitivity: 'base' })));
          }
        }
      })
      .subscribe();

    const handleLocalBuzzer = (e: any) => {
      handleBuzzerNotice(e?.detail);
    };

    // Prime configured Cashier Ready audio on first cashier tap/click for Android & iOS Safari/Chrome
    const handleUnlockCounterAudio = () => {
      unlockAudio();
      const cfg = cashierAudioConfigRef.current;
      if (cfg.choice === 'custom' && cfg.url) {
        primeAlertTracks([cfg.url]);
      }
    };
    window.addEventListener('pointerdown', handleUnlockCounterAudio, { once: true });
    window.addEventListener('keydown', handleUnlockCounterAudio, { once: true });

    // Listen for kitchen marking orders as READY -> play The Rock MP3 until cashier acknowledges
    const readyOrdersChannel = supabase.channel(`counter_ready_orders_${Date.now()}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'orders' }, (payload: any) => {
        const newRow = payload.new as any;
        const oldRow = payload.old as any;
        if (!newRow || newRow.status !== 'ready') return;
        if (oldRow?.status === 'ready') return;
        if (seenReadyOrderIdsRef.current.has(newRow.id)) return;

        seenReadyOrderIdsRef.current.add(newRow.id);
        const customerLabel = String(newRow.customer_name || '').trim() || `Order #${String(newRow.id).slice(0, 8)}`;
        const orderTypeLabel = newRow.type === 'takeaway' ? 'BUNGKUS' : newRow.type === 'delivery' ? 'DELIVERY' : 'MAKAN SINI';

        setReadyOrderAlerts((prev) => {
          if (prev.some((a) => a.id === newRow.id)) return prev;
          return [
            {
              id: newRow.id,
              label: customerLabel,
              type: orderTypeLabel,
              readyAt: newRow.ready_at || new Date().toISOString(),
            },
            ...prev,
          ];
        });

        const cfg = cashierAudioConfigRef.current;
        if (cfg.choice === 'custom' && cfg.url) {
          startLoopingAlertTrack('counter_ready', cfg.url);
        } else {
          playKitchenSound(cfg.choice || 'kitchen_bell');
        }
        toast.success(`🍽️ Pesanan SIAP: ${customerLabel} (${orderTypeLabel})`, { duration: 8000 });
      })
      .subscribe();

    window.addEventListener('warung_call_waiter_alert', handleLocalBuzzer);

    return () => {
      supabase.removeChannel(cashChannel);
      supabase.removeChannel(storeChannel);
      supabase.removeChannel(buzzerChannel);
      supabase.removeChannel(readyOrdersChannel);
      window.removeEventListener('warung_call_waiter_alert', handleLocalBuzzer);
      window.removeEventListener('pointerdown', handleUnlockCounterAudio);
      window.removeEventListener('keydown', handleUnlockCounterAudio);
      stopLoopingAlertTrack('counter_ready');
    };
  }, [fetchCashStatus, fetchStoreSettings]);

  // Keep playing configured Cashier Alert sound while any ready order alert is unacknowledged; stop immediately once cleared
  useEffect(() => {
    if (readyOrderAlerts.length === 0) {
      stopLoopingAlertTrack('counter_ready');
      return;
    }

    const cfg = cashierAudioConfigRef.current;
    if (cfg.choice === 'custom' && cfg.url) {
      startLoopingAlertTrack('counter_ready', cfg.url);
      return;
    }

    playKitchenSound(cfg.choice || 'kitchen_bell');
    const timer = window.setInterval(() => {
      const latest = cashierAudioConfigRef.current;
      playKitchenSound(latest.choice || 'kitchen_bell');
    }, 3500);

    return () => {
      window.clearInterval(timer);
    };
  }, [readyOrderAlerts, cashierAudioConfig]);

  const fetchInitialData = async () => {
    setIsLoading(true);
    await Promise.all([fetchTables(), fetchMenuItems()]);
    setIsLoading(false);
  };

  const fetchTables = async () => {
    const { data, error } = await supabase
      .from('tables')
      .select('*');
    
    if (!error && data) {
      const filtered = (data as Table[]).filter(t => !t.table_number?.startsWith('_'));
      const sorted = filtered.sort((a, b) => a.table_number.localeCompare(b.table_number, undefined, { numeric: true, sensitivity: 'base' }));
      setTables(sorted);
    }
  };

  const fetchMenuItems = async () => {
    try {
      const [menuRes, soldOutRes] = await Promise.all([
        supabase
          .from('menu_items')
          .select('id, name, price, category, stock_count, image_url')
          .eq('is_available', true)
          .order('name', { ascending: true }),
        supabase
          .from('menu_items')
          .select('id', { count: 'exact', head: true })
          .or('is_available.eq.false,stock_count.eq.0')
      ]);

      if (!menuRes.error && menuRes.data) {
        setMenuItems(menuRes.data as MenuItem[]);
      }
      if (soldOutRes.count !== null && soldOutRes.count !== undefined) {
        setSoldOutCount(soldOutRes.count);
      }
    } catch (err) {
      console.error('Error in fetchMenuItems:', err);
    }
  };

  const playSynthesizedBeep = () => {
    try {
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioContextClass) {
        const ctx = new AudioContextClass();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(900, ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(450, ctx.currentTime + 0.35);
        gain.gain.setValueAtTime(0.35, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.35);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.35);
      }
    } catch (e) {
      console.warn('Audio synthesis warning:', e);
    }
  };

  const playBeep = () => {
    try {
      if (beepAudio.current) {
        beepAudio.current.currentTime = 0;
        beepAudio.current.play().catch(() => {
          playSynthesizedBeep();
        });
      } else {
        playSynthesizedBeep();
      }
    } catch {
      playSynthesizedBeep();
    }
  };

  const handleAddToCart = (item: MenuItem) => {
    if (cashStatus === 'NOT_OPENED') {
      toast.error("Kaunter belum dibuka! Sila buka daftar tunai (masukkan float permulaan) di Pengurusan Tunai terlebih dahulu.");
      return;
    }
    if (cashStatus === 'CLOSED') {
      toast.error("Kaunter telah ditutup untuk hari ini! Urus niaga pesanan baharu disekat.");
      return;
    }
    if (cashStatus !== 'OPEN') {
      toast.error("Sistem POS dikunci kerana daftar tunai tidak aktif.");
      return;
    }
    if (item.stock_count !== undefined && item.stock_count !== null && item.stock_count <= 0) {
      return; // Sold out
    }

    playBeep();

    // Check if item already exists in cart with same fulfillment type
    const existingIndex = cart.findIndex(c => c.menuItemId === item.id && c.fulfillmentType === orderType && c.notes === '');
    
    if (existingIndex >= 0) {
      const newCart = [...cart];
      const itemToUpdate = newCart[existingIndex];
      if (itemToUpdate) {
        itemToUpdate.quantity += 1;
        setCart(newCart);
      }
    } else {
      const newItem: CartItem = {
        id: Math.random().toString(36).substr(2, 9),
        menuItemId: item.id,
        name: item.name,
        price: item.price,
        quantity: 1,
        fulfillmentType: orderType,
        containerCharge: 0,
        notes: ''
      };
      setCart([...cart, newItem]);
    }
  };

  const updateQuantity = (cartItemId: string, delta: number) => {
    if (cashStatus !== 'OPEN') {
      toast.error("Sistem POS dikunci. Kaunter belum dibuka atau telah ditutup.");
      return;
    }
    setCart(cart.map(item => {
      if (item.id === cartItemId) {
        const newQty = Math.max(1, item.quantity + delta);
        return { ...item, quantity: newQty };
      }
      return item;
    }));
  };

  const updateCartItemNotes = (cartItemId: string, notes: string) => {
    setCart(cart.map(item => item.id === cartItemId ? { ...item, notes: notes.slice(0, 100) } : item));
  };

  const toggleQuickModifier = (cartItemId: string, tag: string) => {
    setCart(cart.map(item => {
      if (item.id === cartItemId) {
        const currentNotes = (item.notes || '').trim();
        let newNotes = currentNotes;
        if (currentNotes.toLowerCase().includes(tag.toLowerCase())) {
          newNotes = currentNotes.replace(new RegExp(tag, 'gi'), '').replace(/,\s*,/g, ',').trim();
        } else {
          newNotes = currentNotes ? `${currentNotes}, ${tag}` : tag;
        }
        return { ...item, notes: newNotes.slice(0, 100) };
      }
      return item;
    }));
  };

  const splitCartItem = (cartItemId: string) => {
    const targetItem = cart.find(c => c.id === cartItemId);
    if (!targetItem || targetItem.quantity <= 1) return;

    const qty = targetItem.quantity;
    const itemIndex = cart.findIndex(c => c.id === cartItemId);
    
    const individualItems: CartItem[] = Array.from({ length: qty }).map((_, idx) => ({
      ...targetItem,
      id: Math.random().toString(36).substr(2, 9),
      quantity: 1,
      notes: targetItem.notes ? `${targetItem.notes} (Pek #${idx + 1})` : ''
    }));

    const nextCart = [...cart];
    nextCart.splice(itemIndex, 1, ...individualItems);
    setCart(nextCart);
  };


  const toggleCartItemFulfillment = (cartItemId: string) => {
    setCart(cart.map(item => {
      if (item.id === cartItemId) {
        const isNowTakeaway = item.fulfillmentType === 'dine_in';
        return { 
          ...item, 
          fulfillmentType: isNowTakeaway ? 'takeaway' : 'dine_in',
          containerSize: isNowTakeaway ? 'small' : null,
          containerCharge: isNowTakeaway ? 0 : 0
        };
      }
      return item;
    }));
  };

  const updateCartItemContainerSize = (cartItemId: string, size: 'small' | 'large') => {
    setCart(cart.map(item => item.id === cartItemId ? { 
      ...item, 
      containerSize: size,
      containerCharge: size === 'large' ? 1.00 : 0
    } : item));
  };

  const removeFromCart = (cartItemId: string) => {
    setCart(cart.filter(item => item.id !== cartItemId));
  };

  const clearCart = () => {
    setIsClearCartConfirmOpen(true);
  };

  const confirmClearCart = () => {
    setCart([]);
    setCustomerName('');
    setSelectedTableId('');
    setIsClearCartConfirmOpen(false);
  };


  const getCategoryPriority = (category: string): number => {
    const cat = (category || '').toLowerCase().trim();
    if (cat === 'all') return 0;
    if (cat.includes('chicken') || cat.includes('ayam')) return 1;
    if (cat.includes('fish') || cat.includes('ikan')) return 2;
    if (cat.includes('special') || cat.includes('today')) return 3;
    if (cat.includes('food') || cat.includes('main') || cat.includes('makanan')) return 4;
    if (cat.includes('new') || cat.includes('baru')) return 5;
    if (cat.includes('drink') || cat.includes('minum') || cat.includes('beverage')) return 8;
    if (cat.includes('addon') || cat.includes('add-on') || cat.includes('sampingan') || cat.includes('extra')) return 9;
    return 6;
  };

  const rawCats = Array.from(new Set(menuItems.map(m => m.category || 'Uncategorized'))).sort((a, b) => {
    const prioA = getCategoryPriority(a);
    const prioB = getCategoryPriority(b);
    if (prioA !== prioB) return prioA - prioB;
    return a.localeCompare(b);
  });
  const categories = ['All', ...rawCats];

  const filteredMenu = menuItems.filter(item => {
    if (selectedCategory !== 'All' && (item.category || 'Uncategorized') !== selectedCategory) return false;
    if (searchMenuQuery && !item.name.toLowerCase().includes(searchMenuQuery.toLowerCase())) return false;
    return true;
  }).sort((a, b) => {
    const prioA = getCategoryPriority(a.category || '');
    const prioB = getCategoryPriority(b.category || '');
    if (prioA !== prioB) return prioA - prioB;
    return a.name.localeCompare(b.name);
  });

  const handlePlaceOrderClick = () => {
    if (cashStatus === 'NOT_OPENED') {
      const msg = 'Kaunter belum dibuka! Sila tetapkan wang apungan permulaan dan buka kaunter di Pengurusan Tunai.';
      setError(msg);
      toast.error(msg);
      return;
    }
    if (cashStatus === 'CLOSED') {
      const msg = 'Kaunter telah ditutup untuk hari ini! Urus niaga pesanan baharu disekat.';
      setError(msg);
      toast.error(msg);
      return;
    }
    if (cashStatus !== 'OPEN') {
      setError('Sistem POS dikunci kerana daftar tunai tidak aktif.');
      return;
    }
    if (cart.length === 0) {
      setError('Cart is empty.');
      return;
    }
    if (orderType === 'dine_in' && !selectedTableId && !customerName.trim()) {
      setError('Sila masukkan Nama Pelanggan (atau pilih Meja) untuk pesanan Dine-In.');
      return;
    }
    setError(null);
    setDiscount({ type: 'fixed', value: 0 });
    setDiscountInput('');
    setPaymentMode('full');
    setSplitPayments([]);
    setIsConfirmOpen(true);
  };

  const handleSubmitOrder = async (paymentMethod: 'cash' | 'card' | 'qr' | 'bank_transfer' | 'unpaid' = 'unpaid') => {
    if (cashStatus === 'NOT_OPENED') {
      const msg = 'Kaunter belum dibuka! Sila buka kaunter terlebih dahulu di Pengurusan Tunai.';
      setError(msg);
      toast.error(msg);
      return;
    }
    if (cashStatus === 'CLOSED') {
      const msg = 'Kaunter telah ditutup untuk hari ini! Urus niaga pesanan baharu disekat.';
      setError(msg);
      toast.error(msg);
      return;
    }
    if (cashStatus !== 'OPEN') {
      setError('Sistem POS dikunci kerana daftar tunai tidak aktif.');
      return;
    }
    setIsSubmitting(true);
    setError(null);

    try {
      if (paymentMode === 'split' && paymentMethod !== 'unpaid') {
        if (splitPayments.length === 0) throw new Error('No split payments entered.');
        if (splitCents !== finalCents) throw new Error('Split total does not match final total.');
      }

      const { data: rpcRes, error: rpcError } = await supabase.rpc('place_order', {
        p_order: {
          store_id: storeId,
          type: orderType,
          table_id: selectedTableId || null,
          customer_name: customerName || null,
          discount_type: discount.type,
          discount_value: discount.value,
        },
        p_items: cart.map(item => ({
          menu_item_id: item.menuItemId,
          quantity: item.quantity,
          fulfillment_type: item.fulfillmentType,
          container_size: item.containerSize || null,
          container_charge: item.containerCharge || 0,
          notes: item.notes || ''
        })),
        p_payments:
          paymentMethod === 'unpaid'
            ? []
            : paymentMode === 'full'
              ? [{ amount: Math.round(finalTotal * 100) / 100, payment_method: paymentMethod, paid_by: 'Counter Staff' }]
              : splitPayments.map(sp => ({ amount: Math.round(sp.amount * 100) / 100, payment_method: sp.method, paid_by: 'Counter Staff' })),
      });

      if (rpcError) throw rpcError;
      const resObj = (rpcRes as any);
      if (resObj?.success === false) {
        throw new Error(resObj.message || 'Order failed validation.');
      }

      const newOrderId = resObj?.order_id || resObj?.id || resObj || 'order';

      // Ensure container/tapau charges & customer_name are always persisted on orders
      const totalContainerCharge = cart.reduce(
        (sum, item) => sum + (Number(item.containerCharge) || 0) * item.quantity,
        0
      );
      if (typeof newOrderId === 'string' && newOrderId !== 'order') {
        const orderPatch: {
          total_amount?: number;
          discount_amount?: number;
          discount_type?: string;
          customer_name?: string;
          payment_method?: string;
        } = {};
        if (totalContainerCharge > 0 || effectiveDiscount > 0) {
          orderPatch.total_amount = Math.round(finalTotal * 100) / 100;
        }
        if (effectiveDiscount > 0) {
          orderPatch.discount_amount = Math.round(effectiveDiscount * 100) / 100;
          orderPatch.discount_type = discount.type;
        }
        if (customerName.trim()) {
          orderPatch.customer_name = customerName.trim();
        }
        if (paymentMode === 'full' && paymentMethod !== 'unpaid') {
          orderPatch.payment_method = paymentMethod;
        }
        if (Object.keys(orderPatch).length > 0) {
          await supabase
            .from('orders')
            .update(orderPatch)
            .eq('id', newOrderId);
        }
      }

      // Record pass-through payout (e.g. customer paid RM17 QR for RM15 food + RM2 drink stall)
      if (passThroughVal > 0) {
        try {
          await supabase.from('cash_transactions').insert({
            daily_cash_id: null,
            order_id: typeof newOrderId === 'string' && newOrderId !== 'order' ? newOrderId : null,
            type: 'out',
            amount: Math.round(passThroughVal * 100) / 100,
            notes: `Tumpang Bayar (${passThroughNote.trim() || 'Gerai Lain'}) - Order #${String(newOrderId).slice(0, 8)}`,
          } as any);
        } catch (ptErr) {
          console.warn('Pass-through cash_transactions insert warning:', ptErr);
        }
        setPassThroughAmount('');
      }

      // 4. Success handling
      setIsConfirmOpen(false);
      setSuccessMsg(`Order #${String(newOrderId).slice(0,8)} placed successfully!`);
      
      // Clear cart
      setCart([]);
      setSelectedTableId('');
      setCustomerName('');
      
      // Clear success msg after 3 seconds
      setTimeout(() => setSuccessMsg(null), 3000);

    } catch (err: any) {
      setError(getFriendlyErrorMessage(err, 'Gagal menghantar pesanan. Sila cuba lagi.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoading) return (
    <div className="h-screen w-full bg-[#e6ebf0] flex flex-col overflow-hidden">
      <div className="h-16 bg-white border-b border-slate-200/90 px-5 flex justify-between items-center shrink-0">
        <div className="flex items-center gap-3">
          <Skeleton className="w-9 h-9 rounded-full" />
          <div className="space-y-1.5">
            <Skeleton className="h-4 w-32 rounded" />
            <Skeleton className="h-3 w-44 rounded" />
          </div>
        </div>
        <div className="flex gap-2">
          <Skeleton className="h-8 w-36 rounded-full" />
          <Skeleton className="h-8 w-28 rounded-full" />
        </div>
      </div>
      <div className="flex-1 flex overflow-hidden">
        <div className="w-[60%] p-4 space-y-4">
          <Skeleton className="h-10 w-full rounded-xl" />
          <div className="flex gap-2">
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} className="h-9 w-24 rounded-xl shrink-0" />
            ))}
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-3.5">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="bg-white border border-slate-200/90 rounded-2xl p-3 space-y-3">
                <Skeleton className="h-36 w-full rounded-xl" />
                <Skeleton className="h-5 w-3/4 rounded" />
                <div className="flex justify-between items-center">
                  <Skeleton className="h-6 w-20 rounded" />
                  <Skeleton className="h-7 w-20 rounded-xl" />
                </div>
              </div>
            ))}
          </div>
        </div>
        <div className="w-[40%] bg-white border-l border-slate-200/90 p-4 flex flex-col justify-between">
          <div className="space-y-3">
            <Skeleton className="h-10 w-full rounded-xl" />
            <div className="flex gap-2">
              <Skeleton className="h-10 flex-1 rounded-xl" />
              <Skeleton className="h-10 flex-1 rounded-xl" />
            </div>
            <Skeleton className="h-24 w-full rounded-2xl" />
            <Skeleton className="h-24 w-full rounded-2xl" />
          </div>
          <div className="space-y-3 pt-4 border-t border-slate-200">
            <Skeleton className="h-8 w-full rounded-lg" />
            <Skeleton className="h-14 w-full rounded-2xl" />
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="h-screen w-full bg-[#e6ebf0] text-slate-900 overflow-hidden flex flex-col font-sans selection:bg-orange-500 selection:text-white">
      
      {/* MOBILE WARNING OVERLAY (Non-Admin Only) */}
      {!isAdminUser && (
        <div className="md:hidden fixed inset-0 bg-white/95 backdrop-blur-md text-slate-900 z-50 flex flex-col items-center justify-center p-8 text-center">
          <div className="w-16 h-16 rounded-3xl bg-orange-500/20 border border-orange-500/40 flex items-center justify-center mb-4 text-orange-600">
            <ShoppingCart className="w-8 h-8" />
          </div>
          <h1 className="text-2xl font-black mb-2 tracking-tight text-slate-900 font-heading">Peranti Tablet Diperlukan</h1>
          <p className="text-sm text-slate-600 mb-8 max-w-xs leading-relaxed font-medium">Antaramuka POS Kaunter memerlukan skrin bersaiz 8 inci ke atas dalam mod melintang (landscape) bagi operasi pantas juruwang.</p>
          <a href="/orders" className="bg-orange-500 hover:bg-orange-600 text-white px-6 py-3 rounded-2xl font-black text-sm shadow-lg shadow-orange-500/30 transition-all font-heading">
            Buka Pengurusan Pesanan (/orders)
          </a>
        </div>
      )}

      {/* PORTRAIT WARNING (Non-Admin Only) */}
      {!isAdminUser && (
        <>
          <style dangerouslySetInnerHTML={{__html: `
            @media screen and (orientation: portrait) and (min-width: 768px) {
              #portrait-blocker { display: flex !important; }
              #pos-layout { display: none !important; }
            }
          `}} />

          <div id="portrait-blocker" className="hidden fixed inset-0 bg-white/95 backdrop-blur-md text-slate-900 z-50 flex-col items-center justify-center p-8 text-center">
            <div className="w-16 h-16 rounded-3xl bg-orange-500/20 border border-orange-500/40 flex items-center justify-center mb-4 text-orange-600">
              <Radio className="w-8 h-8 animate-pulse" />
            </div>
            <h1 className="text-2xl font-black mb-2 tracking-tight text-slate-900 font-heading">Sila Putar Peranti (Landscape)</h1>
            <p className="text-sm text-slate-600 font-medium">Sistem POS Kaunter direka khas untuk paparan melintang.</p>
          </div>
        </>
      )}

      {/* POS LAYOUT (LANDSCAPE ONLY) */}
      <div id="pos-layout" className="flex-1 flex flex-col h-full overflow-hidden relative">
        
        {/* COUNTER NOT OPENED BANNER */}
        {cashStatus === 'NOT_OPENED' && (
          <div className="bg-amber-50 border-b border-amber-200 p-4 shrink-0 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 shadow-xs z-30">
            <div className="flex items-center gap-3">
              <div className="p-2.5 bg-amber-500 rounded-2xl text-white shadow-xs">
                <Lock className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-sm sm:text-base font-black text-amber-950 flex items-center gap-2">
                  ⛔ KAUNTER BELUM DIBUKA (REGISTER NOT OPENED)
                  <span className="text-xs font-mono bg-amber-100 text-amber-800 px-2.5 py-0.5 rounded-full border border-amber-300 font-bold">
                    Perlu Wang Apungan
                  </span>
                </h2>
                <p className="text-xs text-amber-800 font-medium">
                  Sesi daftar tunai hari ini belum dimulakan. Anda mesti menetapkan wang apungan permulaan di Pengurusan Tunai sebelum memulakan urus niaga.
                </p>
              </div>
            </div>
            
            <Link
              to="/cash"
              search={{ reason: 'not_opened' }}
              className="bg-orange-500 hover:bg-orange-600 text-white font-black px-4 py-2 rounded-xl shadow-xs flex items-center gap-2 text-xs whitespace-nowrap active:scale-95 transition-all cursor-pointer"
            >
              <Unlock className="w-4 h-4" /> Buka Kaunter Sekarang 💵
            </Link>
          </div>
        )}

        {/* COUNTER CLOSED BANNER */}
        {cashStatus === 'CLOSED' && (
          <div className="bg-rose-50 border-b border-rose-200 p-4 shrink-0 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 shadow-xs z-30">
            <div className="flex items-center gap-3">
              <div className="p-2.5 bg-rose-500 rounded-2xl text-white shadow-xs">
                <Lock className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-sm sm:text-base font-black text-rose-950 flex items-center gap-2">
                  ⛔ KAUNTER DITUTUP HARI INI (COUNTER CLOSED)
                  {closedAtTime && (
                    <span className="text-xs font-mono bg-rose-100 text-rose-700 px-2.5 py-0.5 rounded-full border border-rose-200 font-bold">
                      Ditutup jam {new Date(closedAtTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  )}
                </h2>
                <p className="text-xs text-rose-700 font-medium">
                  Sif daftar tunai hari ini telah ditutup. Pesanan baharu dikunci untuk mengelakkan ralat imbangan tunai.
                </p>
              </div>
            </div>
            
            <div className="flex items-center gap-2">
              <Link
                to="/cash"
                className="bg-slate-800 hover:bg-slate-900 text-white font-black px-4 py-2 rounded-xl shadow-xs flex items-center gap-2 text-xs whitespace-nowrap active:scale-95 transition-all cursor-pointer"
              >
                Lihat Pengurusan Tunai
              </Link>
              <button
                onClick={() => setIsReopenModalOpen(true)}
                className="bg-orange-500 hover:bg-orange-600 text-white font-black px-4 py-2 rounded-xl shadow-xs flex items-center gap-2 text-xs whitespace-nowrap active:scale-95 transition-all cursor-pointer"
              >
                <Unlock className="w-4 h-4" /> Buka Semula Daftar Tunai
              </button>
            </div>
          </div>
        )}

        {/* STRICT POS LOCK OVERLAY WHEN NOT OPENED OR CLOSED */}
        {cashStatus !== 'OPEN' && (
          <div className="absolute inset-0 z-40 bg-slate-900/60 backdrop-blur-md flex flex-col items-center justify-center p-6 text-center animate-in fade-in duration-300">
            {cashStatus === 'NOT_OPENED' ? (
              <div className="bg-white rounded-3xl p-8 max-w-lg w-full shadow-2xl border border-amber-200/80 flex flex-col items-center">
                <div className="w-16 h-16 rounded-3xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600 mb-4 shadow-sm">
                  <Lock className="w-8 h-8" />
                </div>
                <span className="text-xs font-mono font-bold uppercase tracking-wider text-amber-700 bg-amber-50 px-3 py-1 rounded-full border border-amber-200 mb-2">
                  Daftar Tunai Belum Dibuka
                </span>
                <h2 className="text-2xl font-black text-slate-900 font-heading mb-2">
                  Sesi Perniagaan Belum Bermula
                </h2>
                <p className="text-sm text-slate-600 mb-6 leading-relaxed">
                  Sistem POS Warung J&J dikunci. Mengikut peraturan pengurusan tunai yang ketat, anda <strong>wajib menetapkan wang apungan permulaan (morning float)</strong> di Pengurusan Tunai sebelum sebarang pesanan pelanggan boleh diambil.
                </p>
                <div className="flex flex-col gap-3 w-full">
                  <Link
                    to="/cash"
                    search={{ reason: 'not_opened' }}
                    className="w-full bg-orange-500 hover:bg-orange-600 active:scale-95 text-white font-black py-3.5 px-6 rounded-2xl shadow-md transition-all flex items-center justify-center gap-2 text-base cursor-pointer"
                  >
                    <Unlock className="w-5 h-5" /> Buka Kaunter Sekarang (RM) 💵
                  </Link>
                  <Link
                    to="/dashboard"
                    className="w-full bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold py-2.5 px-4 rounded-xl transition-all text-xs flex items-center justify-center"
                  >
                    Kembali ke Papan Pemuka (Dashboard)
                  </Link>
                </div>
              </div>
            ) : (
              <div className="bg-white rounded-3xl p-8 max-w-lg w-full shadow-2xl border border-rose-200/80 flex flex-col items-center">
                <div className="w-16 h-16 rounded-3xl bg-rose-50 border border-rose-200 flex items-center justify-center text-rose-600 mb-4 shadow-sm">
                  <Lock className="w-8 h-8" />
                </div>
                <span className="text-xs font-mono font-bold uppercase tracking-wider text-rose-600 bg-rose-50 px-3 py-1 rounded-full border border-rose-200 mb-2">
                  Sif Selesai & Ditutup
                </span>
                <h2 className="text-2xl font-black text-slate-900 font-heading mb-2">
                  Kaunter Telah Ditutup
                </h2>
                <p className="text-sm text-slate-600 mb-2 leading-relaxed">
                  Sif daftar tunai hari ini telah selesai dan ditutup
                  {closedAtTime && <span className="font-bold text-slate-900"> pada jam {new Date(closedAtTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>}.
                </p>
                <p className="text-xs text-rose-600 font-semibold mb-6">
                  Semua urus niaga sistem POS dikunci untuk mengelakkan ketirisan dan rekod tunai tidak seimbang.
                </p>
                <div className="flex flex-col gap-3 w-full">
                  <button
                    onClick={() => setIsReopenModalOpen(true)}
                    className="w-full bg-orange-500 hover:bg-orange-600 active:scale-95 text-white font-black py-3.5 px-6 rounded-2xl shadow-md transition-all flex items-center justify-center gap-2 text-sm cursor-pointer"
                  >
                    <Unlock className="w-4 h-4" /> Buka Semula Kaunter (Kebenaran Khas)
                  </button>
                  <Link
                    to="/cash"
                    className="w-full bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold py-2.5 px-4 rounded-xl transition-all text-xs flex items-center justify-center"
                  >
                    Lihat Laporan Sif & Pengurusan Tunai
                  </Link>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TOP ACTION BAR */}
        <div className={`min-h-14 py-2 px-3 sm:px-5 bg-white/95 backdrop-blur-md border-b border-slate-200/90 flex flex-wrap justify-between items-center gap-2 shadow-2xs z-20 shrink-0 ${cashStatus !== 'OPEN' ? 'opacity-50 pointer-events-none' : ''}`}>
          <div className="hidden md:flex items-center gap-3">
            <img src="/logo.png" alt="Warung J&J Logo" className="w-9 h-9 rounded-full object-cover border-2 border-orange-500 shadow-2xs" />
            <div>
              <h1 className="text-lg font-black text-slate-900 tracking-tight leading-none">Warung J&J POS</h1>
              <span className="text-[11px] text-slate-400 font-semibold">Sistem Kaunter & Daftar Pesanan</span>
            </div>
          </div>
          <div className="flex items-center gap-1.5 sm:gap-3 flex-wrap w-full md:w-auto justify-between md:justify-end">
            {/* ONLINE ORDERS LIVE TOGGLE */}
            <button
              type="button"
              onClick={handleToggleOnlineOrders}
              disabled={isUpdatingOnlineStatus}
              className={`flex items-center gap-1.5 px-2.5 sm:px-3.5 py-1.5 rounded-full text-[11px] sm:text-xs font-black whitespace-nowrap shrink-0 transition-all border shadow-2xs active:scale-95 cursor-pointer ${
                isOnlineOrderingEnabled
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-300 hover:bg-emerald-100'
                  : 'bg-rose-50 text-rose-800 border-rose-300 hover:bg-rose-100 ring-2 ring-rose-300/50'
              }`}
              title="Klik untuk Buka atau Tutup Pesanan Online (Delivery & QR Order)"
            >
              <span className={`w-2 h-2 rounded-full shrink-0 ${isOnlineOrderingEnabled ? 'bg-emerald-500' : 'bg-rose-500'}`} />
              <span className="tracking-tight hidden sm:inline">
                {isOnlineOrderingEnabled ? '🟢 Pesanan Online: BUKA' : '🔴 Pesanan Online: TUTUP'}
              </span>
              <span className="tracking-tight sm:hidden">
                {isOnlineOrderingEnabled ? 'Online: BUKA' : 'Online: TUTUP'}
              </span>
            </button>

            {/* PANTU STOK PANTAS (86 / SOLD OUT) TRIGGER */}
            <button
              type="button"
              onClick={() => setIsStockModalOpen(true)}
              className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-full text-[11px] sm:text-xs font-black whitespace-nowrap shrink-0 transition-all border shadow-2xs active:scale-95 cursor-pointer ${
                soldOutCount > 0
                  ? 'bg-rose-50 text-rose-800 border-rose-300 hover:bg-rose-100 ring-1 ring-rose-200'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-white hover:border-orange-300'
              }`}
              title="Klik untuk Pantau & Tukar Status Stok Pantas (86 / Sold Out)"
            >
              <Flame className={`w-3.5 h-3.5 shrink-0 ${soldOutCount > 0 ? 'text-rose-600 animate-pulse' : 'text-orange-500'}`} />
              <span className="tracking-tight hidden sm:inline">Urus Stok (86)</span>
              <span className="tracking-tight sm:hidden">Stok</span>
              {soldOutCount > 0 ? (
                <span className="px-1.5 py-0.5 rounded-full text-[10px] font-black bg-rose-600 text-white">
                  {soldOutCount} Habis
                </span>
              ) : (
                <span className="px-1.5 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800">
                  Ada
                </span>
              )}
            </button>

            {/* FULLSCREEN AUTO/MANUAL TOGGLE */}
            <button
              type="button"
              onClick={toggleFullscreen}
              className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-full text-[11px] sm:text-xs font-black whitespace-nowrap shrink-0 transition-all border shadow-2xs active:scale-95 cursor-pointer ${
                isFullscreen
                  ? 'bg-orange-50 text-orange-800 border-orange-300 hover:bg-orange-100'
                  : 'bg-slate-900 text-white border-slate-800 hover:bg-slate-800'
              }`}
              title={isFullscreen ? 'Keluar Mod Skrin Penuh' : 'Buka Mod Skrin Penuh (Kiosk POS)'}
            >
              {isFullscreen ? (
                <>
                  <Minimize className="w-3.5 h-3.5 text-orange-600 shrink-0" />
                  <span className="tracking-tight hidden sm:inline">Keluar Skrin Penuh</span>
                </>
              ) : (
                <>
                  <Maximize className="w-3.5 h-3.5 text-orange-400 shrink-0" />
                  <span className="tracking-tight hidden sm:inline">Skrin Penuh (Kiosk)</span>
                </>
              )}
            </button>

            <button 
              onClick={clearCart}
              disabled={cart.length === 0}
              className="flex items-center gap-1 px-2.5 sm:px-3.5 py-1.5 text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-full text-[11px] sm:text-xs font-extrabold whitespace-nowrap shrink-0 transition-colors disabled:opacity-40 disabled:cursor-not-allowed shadow-2xs cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">Kosongkan Bakul</span>
              <span className="sm:hidden">Kosong</span>
            </button>
          </div>
        </div>

        {/* MAIN SPLIT VIEW */}
        <div className={`flex-1 flex overflow-hidden ${cashStatus !== 'OPEN' ? 'opacity-40 pointer-events-none select-none' : ''}`}>
          
          {/* LEFT: MENU GRID (60% on desktop/landscape, full width on compact admin) */}
          <div className={`${isAdminUser && adminCompactTab === 'cart' ? 'hidden lg:flex' : 'flex'} w-full lg:w-[60%] bg-[#e6ebf0] flex-col border-r border-slate-200/90 relative`}>
            
            {/* STICKY SEARCH BAR CONTAINER */}
            <div className="sticky top-0 z-10 bg-white/95 backdrop-blur-md border-b border-slate-200/90 p-3 shrink-0 shadow-2xs">
              <div className="relative w-full">
                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 w-4 h-4" />
                <input 
                  placeholder="Cari hidangan (cth: Ayam Penyet, Ikan Tausi, Kopi...)"
                  value={searchMenuQuery}
                  onChange={(e) => setSearchMenuQuery(e.target.value)}
                  className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 text-slate-900 placeholder:text-slate-400 rounded-xl text-sm font-medium focus:border-orange-500 focus:bg-white focus:ring-1 focus:ring-orange-500 outline-none transition-all shadow-2xs"
                />
              </div>
            </div>

            {/* Category Tabs */}
            <div className="flex gap-2 overflow-x-auto p-3 scrollbar-hide shrink-0 border-b border-slate-200/80 bg-white/80 backdrop-blur-xs">
              {categories.map(cat => (
                <button
                  key={cat}
                  onClick={() => setSelectedCategory(cat)}
                  className={`whitespace-nowrap px-4 py-2 rounded-xl text-xs font-black uppercase tracking-wider transition-all cursor-pointer ${
                    selectedCategory === cat 
                      ? 'bg-[#fed7aa] text-orange-900 shadow-2xs border border-orange-300' 
                      : 'bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900 border border-slate-200/90'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            {/* Menu Grid Scrollable */}
            <div className="flex-1 overflow-y-auto p-4 content-start">
              {successMsg && (
                <div className="bg-emerald-50 border-l-4 border-emerald-500 text-emerald-800 p-4 mb-4 rounded-2xl shadow-2xs flex items-center gap-2 font-bold text-sm">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                  <span>{successMsg}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-2 lg:grid-cols-2 xl:grid-cols-3 gap-3.5 pb-24">
                {filteredMenu.map(item => {
                  const isSoldOut = item.stock_count !== undefined && item.stock_count !== null && item.stock_count <= 0;
                  return (
                    <button
                      key={item.id}
                      onClick={() => handleAddToCart(item)}
                      disabled={isSoldOut}
                      className={`group relative flex flex-col rounded-2xl border transition-all active:scale-[0.98] text-left overflow-hidden shadow-2xs hover:shadow-md cursor-pointer ${
                        isSoldOut 
                          ? 'border-slate-200 bg-slate-100/60 opacity-50 cursor-not-allowed' 
                          : 'border-slate-200/90 bg-white hover:border-orange-300 hover:shadow-orange-500/5'
                      }`}
                    >
                      {/* BRIGHT FULL UNCROPPED DISH IMAGE */}
                      {item.image_url ? (
                        <div className="w-full h-44 sm:h-48 bg-slate-50 relative overflow-hidden flex items-center justify-center p-2.5 border-b border-slate-100">
                          <img 
                            src={item.image_url} 
                            alt={item.name} 
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300 rounded-xl"
                          />
                          {isSoldOut && (
                            <div className="absolute inset-0 bg-white/60 flex items-center justify-center backdrop-blur-xs">
                              <span className="text-xs font-black bg-rose-600 text-white px-3 py-1.5 rounded-full shadow-lg tracking-wider uppercase font-mono">HABIS (86)</span>
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="w-full h-36 bg-slate-100 flex items-center justify-center text-slate-400 font-medium text-xs border-b border-slate-100">
                          TIADA GAMBAR HIDANGAN
                        </div>
                      )}

                      {/* DISH TITLE & ORANGE PRICE */}
                      <div className="p-3.5 flex flex-col justify-between flex-1 space-y-2.5 bg-white">
                        <span className="font-extrabold text-slate-900 text-sm sm:text-base leading-snug line-clamp-2">{item.name}</span>
                        <div className="flex justify-between items-center pt-2 border-t border-slate-100">
                          <span className="font-black text-orange-600 font-mono text-lg sm:text-xl">RM {item.price.toFixed(2)}</span>
                          <span className="text-xs font-black bg-orange-50 text-orange-600 border border-orange-200 group-hover:bg-orange-500 group-hover:text-white group-hover:border-orange-500 px-3 py-1 rounded-xl uppercase font-mono shadow-2xs transition-colors">
                            + TAMBAH
                          </span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* RIGHT: CART & ACTIONS (40% on desktop/landscape, full width on compact admin) */}
          <div className={`${isAdminUser && adminCompactTab === 'menu' ? 'hidden lg:flex' : 'flex'} w-full lg:w-[40%] bg-white flex-col h-full overflow-hidden border-l border-slate-200/90 shadow-xl`}>
            
            {/* Order Configuration */}
            <div className="p-4 border-b border-slate-200/90 bg-[#fafaf9] shrink-0">
              <div className="flex bg-slate-200/80 p-1 rounded-xl mb-3 gap-1">
                <button
                  onClick={() => {
                    setOrderType('dine_in');
                    setCart(prev => prev.map(item => ({
                      ...item,
                      fulfillmentType: 'dine_in',
                      containerSize: null,
                      containerCharge: 0,
                    })));
                  }}
                  className={`flex-1 py-2 text-xs sm:text-sm font-black rounded-lg transition-all cursor-pointer ${orderType === 'dine_in' ? 'bg-sky-600 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}
                >
                  🍽️ Makan Sini (Dine-in)
                </button>
                <button
                  onClick={() => {
                    setOrderType('takeaway');
                    setCart(prev => prev.map(item => ({
                      ...item,
                      fulfillmentType: 'takeaway',
                      containerSize: item.containerSize ?? 'small',
                      containerCharge: item.containerCharge ?? 0,
                    })));
                  }}
                  className={`flex-1 py-2 text-xs sm:text-sm font-black rounded-lg transition-all cursor-pointer ${orderType === 'takeaway' ? 'bg-orange-500 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}
                >
                  🥡 Bungkus (Takeaway)
                </button>
              </div>

              <div className="flex gap-2">
                <input 
                  placeholder={orderType === 'dine_in' ? 'Nama Pelanggan (Untuk Panggil) *' : 'Nama Pelanggan (Pilihan)'}
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  className="flex-1 bg-white border border-slate-200 text-slate-900 placeholder:text-slate-400 rounded-xl px-3 py-2 text-sm font-semibold outline-none focus:border-orange-500 focus:ring-1 focus:ring-orange-500 shadow-2xs"
                />
                {orderType === 'dine_in' && (
                  <select 
                    value={selectedTableId}
                    onChange={(e) => setSelectedTableId(e.target.value)}
                    className="w-36 bg-white border border-slate-200 text-slate-700 rounded-xl px-2.5 py-2 text-xs font-semibold outline-none focus:border-orange-500 focus:ring-1 focus:ring-orange-500 shadow-2xs"
                  >
                    <option value="">Meja (Pilihan)</option>
                    {tables.map(t => <option key={t.id} value={t.id}>Meja {t.table_number}</option>)}
                  </select>
                )}
              </div>
            </div>

            {/* Cart Items List */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#e6ebf0]/50">
              {cart.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-slate-400 space-y-3">
                  <div className="w-16 h-16 rounded-full bg-orange-50 border border-orange-100 flex items-center justify-center text-orange-300">
                    <ShoppingCart className="w-8 h-8" />
                  </div>
                  <p className="text-sm font-extrabold text-slate-600">Bakul pesanan kosong</p>
                  <p className="text-xs text-slate-400">Pilih hidangan dari menu di sebelah kiri</p>
                </div>
              ) : (
                cart.map(item => (
                  <div key={item.id} className="bg-white border border-slate-200/90 rounded-2xl p-3.5 shadow-2xs flex flex-col gap-2.5 hover:border-orange-200 transition-colors">
                    <div className="flex justify-between items-start">
                      <div className="pr-2">
                        <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 mb-1">
                          <h4 className="font-extrabold text-slate-900 leading-tight text-sm">{item.name}</h4>
                          <button 
                            onClick={() => toggleCartItemFulfillment(item.id)}
                            className={`text-[10px] px-2.5 py-0.5 rounded-full font-black uppercase transition-colors self-start sm:self-auto active:scale-95 cursor-pointer ${
                              item.fulfillmentType === 'takeaway' 
                                ? 'bg-orange-50 text-orange-700 border border-orange-200' 
                                : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            }`}
                          >
                            {item.fulfillmentType === 'takeaway' ? '🥡 Bungkus' : '🍽️ Makan Sini'}
                          </button>
                        </div>
                        <p className="text-sm font-black text-orange-600 font-mono">RM {((item.price + (item.containerCharge || 0)) * item.quantity).toFixed(2)}</p>
                      </div>
                      
                      {/* Qty Controls */}
                      <div className="flex items-center bg-slate-100 border border-slate-200 rounded-xl p-0.5 shrink-0 shadow-2xs">
                        <button 
                          onClick={() => updateQuantity(item.id, -1)}
                          className="w-7 h-7 flex items-center justify-center bg-white text-slate-700 hover:text-orange-600 rounded-lg shadow-2xs active:scale-95 font-bold cursor-pointer"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="w-8 text-center font-black text-slate-900 font-mono text-sm">{item.quantity}</span>
                        <button 
                          onClick={() => updateQuantity(item.id, 1)}
                          className="w-7 h-7 flex items-center justify-center bg-white text-slate-700 hover:text-orange-600 rounded-lg shadow-2xs active:scale-95 font-bold cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="flex gap-2 items-center">
                      <input 
                        placeholder="Nota pinggan (cth: Kurang manis, kuah asing...)"
                        value={item.notes || ''}
                        onChange={(e) => updateCartItemNotes(item.id, e.target.value)}
                        className="flex-1 bg-slate-50 border border-slate-200 rounded-xl p-2 text-xs text-slate-900 placeholder:text-slate-400 outline-none focus:border-orange-500 focus:bg-white font-medium transition-all shadow-2xs"
                      />
                      {item.quantity > 1 && (
                        <button
                          type="button"
                          onClick={() => splitCartItem(item.id)}
                          className="px-2.5 py-1.5 bg-sky-50 text-sky-700 hover:bg-sky-100 border border-sky-200 rounded-xl text-[10px] font-black flex items-center gap-1 shrink-0 active:scale-95 transition-all shadow-2xs cursor-pointer"
                          title="Pecahkan kepada pinggan berasingan untuk letak nota berbeza"
                        >
                          <Split className="w-3 h-3" />
                          <span>Pecah Pinggan</span>
                        </button>
                      )}
                      <button 
                        onClick={() => removeFromCart(item.id)}
                        className="w-8 h-8 flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-colors shrink-0 cursor-pointer"
                        title="Padam item"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    {/* QUICK MODIFIER CHIPS (TAK NAK LADA, PEDAS, TIMUN, KANGKUNG) */}
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      {COMMON_MODIFIERS.slice(0, 5).map(mod => {
                        const isSelected = (item.notes || '').toLowerCase().includes(mod.tag);
                        return (
                          <button
                            key={mod.id}
                            type="button"
                            onClick={() => toggleQuickModifier(item.id, mod.tag)}
                            className={`text-[10px] px-2.5 py-1 rounded-lg font-bold transition-all border shadow-2xs active:scale-95 cursor-pointer ${
                              isSelected 
                                ? 'bg-amber-100 text-amber-900 border-amber-300 font-black shadow-xs' 
                                : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-white hover:text-slate-900 hover:border-slate-300'
                            }`}
                          >
                            {mod.icon} {(mod.label.split('/')[0] ?? mod.label).trim()}
                          </button>
                        );
                      })}
                    </div>

                    {item.fulfillmentType === 'takeaway' && (
                      <div className="flex bg-slate-100 p-1 rounded-xl border border-slate-200">
                        <button
                          onClick={() => updateCartItemContainerSize(item.id, 'small')}
                          className={`flex-1 text-[10px] py-1 rounded-lg font-black transition-all cursor-pointer ${item.containerSize !== 'large' ? 'bg-white text-orange-600 shadow-xs' : 'text-slate-600 hover:text-slate-900'}`}
                        >
                          Bekas Kecil (+RM0)
                        </button>
                        <button
                          onClick={() => updateCartItemContainerSize(item.id, 'large')}
                          className={`flex-1 text-[10px] py-1 rounded-lg font-black transition-all cursor-pointer ${item.containerSize === 'large' ? 'bg-white text-orange-600 shadow-xs' : 'text-slate-600 hover:text-slate-900'}`}
                        >
                          Bekas Besar (+RM1)
                        </button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>

            {/* Total & Checkout Area */}
            <div className="p-5 bg-white border-t border-slate-200/90 text-slate-900 shadow-[0_-8px_30px_rgba(0,0,0,0.03)] shrink-0 z-20 space-y-3">
              {error && <p className="text-rose-600 text-xs font-bold bg-rose-50 border border-rose-200 p-2.5 rounded-xl">{error}</p>}
              
              {/* Tumpang Bayar Gerai Lain (Pass-Through) */}
              <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-slate-600">
                    🥤 Tumpang Bayar Gerai Lain (Pilihan)
                  </span>
                  {passThroughVal > 0 && (
                    <span className="text-[10px] font-bold text-amber-700 bg-amber-100 px-2 py-0.5 rounded-md">
                      +RM {passThroughVal.toFixed(2)} (Ditolak di /cash)
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    min="0"
                    step="0.10"
                    placeholder="RM 0.00"
                    value={passThroughAmount}
                    onChange={(e) => setPassThroughAmount(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs font-mono font-bold bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-orange-500"
                  />
                  <input
                    type="text"
                    placeholder="Gerai Minuman"
                    value={passThroughNote}
                    onChange={(e) => setPassThroughNote(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:border-orange-500"
                  />
                </div>
              </div>

              <div className="flex justify-between items-center">
                <div>
                  <span className="text-slate-400 text-xs font-extrabold uppercase tracking-wider block">Jumlah Keseluruhan</span>
                  <span className="text-slate-500 text-sm font-medium">{cart.reduce((s, i) => s + i.quantity, 0)} item dipilih</span>
                </div>
                <span className="text-3xl font-black text-slate-900 font-mono">RM {(cartTotal + passThroughVal).toFixed(2)}</span>
              </div>
              
              <button
                onClick={handlePlaceOrderClick}
                disabled={cart.length === 0 || cashStatus !== 'OPEN'}
                className="w-full h-14 bg-orange-500 hover:bg-orange-600 active:scale-98 disabled:bg-slate-200 disabled:text-slate-400 text-white rounded-2xl text-base sm:text-lg font-black tracking-wide transition-all flex items-center justify-center gap-2.5 shadow-lg shadow-orange-500/25 cursor-pointer disabled:cursor-not-allowed"
              >
                {cashStatus === 'NOT_OPENED' ? (
                  <>
                    <Lock className="w-5 h-5 text-amber-500" /> KAUNTER BELUM BUKA
                  </>
                ) : cashStatus === 'CLOSED' ? (
                  <>
                    <Lock className="w-5 h-5 text-rose-500" /> KAUNTER DITUTUP
                  </>
                ) : (
                  <>
                    <ShoppingCart className="w-5 h-5" /> HANTAR PESANAN & BAYAR →
                  </>
                )}
              </button>
            </div>

          </div>
        </div>

        {/* ADMIN MOBILE / PORTRAIT BOTTOM SWITCHER */}
        {isAdminUser && (
          <div className="lg:hidden shrink-0 bg-white border-t border-slate-200 p-2 flex gap-2 shadow-lg z-30">
            <button
              type="button"
              onClick={() => setAdminCompactTab('menu')}
              className={`flex-1 py-2.5 rounded-xl font-black text-xs sm:text-sm transition-all cursor-pointer ${
                adminCompactTab === 'menu'
                  ? 'bg-orange-500 text-white shadow-sm'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              🍽️ Menu
            </button>
            <button
              type="button"
              onClick={() => setAdminCompactTab('cart')}
              className={`flex-1 py-2.5 rounded-xl font-black text-xs sm:text-sm transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                adminCompactTab === 'cart'
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <ShoppingCart className="w-4 h-4" />
              Bakul ({cart.reduce((s, i) => s + i.quantity, 0)}) · RM {(cartTotal + passThroughVal).toFixed(2)}
            </button>
          </div>
        )}
      </div>

      
      {/* CONFIRMATION DIALOG */}
      <Dialog open={isConfirmOpen} onOpenChange={setIsConfirmOpen}>
        <DialogContent className="sm:max-w-xl font-sans max-h-[90vh] overflow-y-auto bg-white border border-slate-200 text-slate-900 rounded-3xl p-6 shadow-2xl">
          <DialogHeader>
            <DialogTitle className="text-2xl font-black text-slate-900 tracking-tight">Pengesahan Pesanan & Bayaran</DialogTitle>
          </DialogHeader>
          
          <div className="py-2 space-y-4">
            
            {/* 1. ORDER SUMMARY */}
            <div className="bg-slate-50 border border-slate-200/90 rounded-2xl p-4">
              <h3 className="font-extrabold text-slate-900 text-sm mb-3">Ringkasan Pesanan</h3>
              <div className="max-h-[25vh] overflow-y-auto mb-3 pr-2 space-y-2">
                {cart.map(item => (
                  <div key={item.id} className="flex justify-between items-start text-sm">
                    <div>
                      <span className="font-extrabold text-slate-800">{item.name}</span> <span className="text-slate-400 font-bold">x{item.quantity}</span>
                      {item.containerSize && <span className="ml-1 text-[10px] px-1.5 py-0.5 bg-orange-100 text-orange-800 font-black rounded-md">🥡 {item.containerSize} (+RM{item.containerCharge})</span>}
                      {item.notes && <p className="text-xs text-orange-600 italic mt-0.5 font-medium">Nota: {item.notes}</p>}
                    </div>
                    <span className="font-mono font-black text-slate-900">RM {((item.price + (item.containerCharge || 0)) * item.quantity).toFixed(2)}</span>
                  </div>
                ))}
              </div>
              
              <div className="border-t border-slate-200 pt-2 flex justify-between items-center text-sm">
                <span className="text-slate-500 font-medium">Jumlah Kasar (Subtotal):</span>
                <span className="font-mono font-bold text-slate-700">RM {cartTotal.toFixed(2)}</span>
              </div>
              
              {/* 2. DISCOUNT MODULE */}
              <div className="border-t border-slate-200 mt-2 pt-2 pb-1">
                <div className="flex items-center gap-2 mb-2">
                  <span className="text-slate-500 text-xs font-bold w-20">Diskaun:</span>
                  <div className="flex rounded-xl border border-slate-200 bg-slate-100 p-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setDiscount(prev => ({ ...prev, type: 'fixed' }))}
                      className={`px-3 py-1 rounded-lg text-xs font-black transition-all cursor-pointer ${
                        discount.type === 'fixed'
                          ? 'bg-orange-500 text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      RM
                    </button>
                    <button
                      type="button"
                      onClick={() => setDiscount(prev => ({ ...prev, type: 'percentage' }))}
                      className={`px-3 py-1 rounded-lg text-xs font-black transition-all cursor-pointer ${
                        discount.type === 'percentage'
                          ? 'bg-orange-500 text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      %
                    </button>
                  </div>
                  <Input
                    type="text"
                    inputMode="decimal"
                    placeholder="0.00"
                    className="h-8 w-28 text-right bg-white border-slate-200 font-mono font-bold"
                    value={discountInput}
                    onChange={(e) => {
                      const raw = e.target.value.replace(/[^0-9.]/g, '');
                      if ((raw.match(/\./g) || []).length > 1) return;
                      setDiscountInput(raw);
                      const parsed = parseFloat(raw);
                      setDiscount(prev => ({
                        ...prev,
                        value: Number.isFinite(parsed) && parsed >= 0 ? parsed : 0,
                      }));
                    }}
                  />
                  {discount.value > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setDiscount(prev => ({ ...prev, value: 0 }));
                        setDiscountInput('');
                      }}
                      className="text-xs font-bold text-rose-500 hover:text-rose-700 px-1.5 cursor-pointer"
                      title="Buang diskaun"
                    >
                      ✕
                    </button>
                  )}
                </div>
                {effectiveDiscount > 0 && (
                  <div className="flex justify-between items-center text-emerald-600 text-sm font-bold">
                    <span>Diskaun Ditolak:</span>
                    <span className="font-mono">- RM {effectiveDiscount.toFixed(2)}</span>
                  </div>
                )}
              </div>

              <div className="border-t-2 border-slate-200 mt-3 pt-3 flex justify-between items-center text-lg">
                <span className="font-black text-slate-900">JUMLAH PERLU BAYAR:</span>
                <span className="font-black text-orange-600 font-mono text-2xl">RM {finalTotal.toFixed(2)}</span>
              </div>
            </div>

            {/* 3. PAYMENT TYPE TABS */}
            <Tabs value={paymentMode} onValueChange={(v) => {
              setPaymentMode(v as 'full'|'split');
              if (v === 'full') setSplitPayments([]);
            }} className="w-full">
              <TabsList className="w-full grid grid-cols-2 bg-slate-100 p-1 rounded-xl">
                <TabsTrigger value="full" className="font-black text-xs sm:text-sm data-[state=active]:bg-white data-[state=active]:text-orange-600 data-[state=active]:shadow-xs rounded-lg">Bayaran Penuh</TabsTrigger>
                <TabsTrigger value="split" className="font-black text-xs sm:text-sm data-[state=active]:bg-white data-[state=active]:text-orange-600 data-[state=active]:shadow-xs rounded-lg">Bayaran Asing (Split)</TabsTrigger>
              </TabsList>

              <TabsContent value="full" className="mt-4 space-y-3">
                <p className="font-extrabold text-slate-900 text-xs uppercase tracking-wider">Pilih Kaedah Pembayaran:</p>
                <div className="grid grid-cols-2 gap-2.5">
                  <Button 
                    variant="outline" 
                    className="h-14 font-black border-2 border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 hover:text-emerald-900 rounded-2xl shadow-2xs active:scale-95 transition-all cursor-pointer"
                    onClick={() => handleSubmitOrder('cash')}
                    disabled={isSubmitting}
                  >
                    💵 TUNAI (CASH)
                  </Button>
                  <Button 
                    variant="outline" 
                    className="h-14 font-black border-2 border-rose-200 bg-rose-50 text-rose-800 hover:bg-rose-100 hover:text-rose-900 rounded-2xl shadow-2xs active:scale-95 transition-all cursor-pointer"
                    onClick={() => setShowDuitNowModal(true)}
                    disabled={isSubmitting}
                  >
                    📱 DUITNOW QR
                  </Button>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <Button 
                    variant="outline" 
                    className="h-12 font-black border border-sky-200 bg-sky-50 text-sky-800 hover:bg-sky-100 rounded-2xl shadow-2xs active:scale-95 transition-all cursor-pointer"
                    onClick={() => handleSubmitOrder('card')}
                    disabled={isSubmitting}
                  >
                    💳 KAD (DEBIT/CREDIT)
                  </Button>
                  <Button 
                    variant="outline" 
                    className="h-12 font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-2xl shadow-2xs active:scale-95 transition-all cursor-pointer"
                    onClick={() => handleSubmitOrder('unpaid')}
                    disabled={isSubmitting}
                  >
                    BAYAR NANTI (Belum Bayar)
                  </Button>
                </div>
              </TabsContent>

              <TabsContent value="split" className="mt-4">
                <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4">
                  <div className="flex justify-between items-center mb-3">
                    <span className="font-extrabold text-slate-900 text-sm">Pecahan Bayaran (Split)</span>
                    <Button variant="outline" size="sm" onClick={addSplitPayment} className="rounded-xl font-bold text-xs bg-white">+ Tambah Individu</Button>
                  </div>
                  
                  {splitPayments.length === 0 && (
                    <p className="text-xs text-slate-400 italic text-center py-3">Tekan butang tambah untuk memulakan pecahan bayaran.</p>
                  )}

                  <div className="space-y-2 mb-4">
                    {splitPayments.map((sp, idx) => (
                      <div key={idx} className="flex gap-2 items-center">
                        <span className="font-bold text-slate-500 text-xs w-6">{idx + 1}.</span>
                        <div className="flex-1">
                          <Input 
                            type="number" 
                            step="0.01" 
                            min="0"
                            placeholder="Jumlah (RM)" 
                            value={sp.amount || ''}
                            onChange={(e) => updateSplitPayment(idx, 'amount', parseFloat(e.target.value) || 0)}
                            className="bg-white border-slate-200 rounded-xl font-mono font-bold text-sm"
                          />
                        </div>
                        <div className="w-[110px]">
                          <Select 
                            value={sp.method} 
                            onValueChange={(val: 'cash'|'card'|'qr'|'bank_transfer') => updateSplitPayment(idx, 'method', val)}
                          >
                            <SelectTrigger className="bg-white border-slate-200 rounded-xl text-xs font-bold">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="cash">Tunai</SelectItem>
                              <SelectItem value="card">Kad</SelectItem>
                              <SelectItem value="qr">QR Pay</SelectItem>
                              <SelectItem value="bank_transfer">Transfer</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                        <Button variant="ghost" size="icon" className="text-rose-500 hover:bg-rose-50 rounded-xl h-10 w-10 shrink-0" onClick={() => removeSplitPayment(idx)}>
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      </div>
                    ))}
                  </div>

                  <div className="border-t border-slate-200 pt-3 flex justify-between items-center text-sm">
                    <span className="text-slate-500 font-medium">Baki Perbezaan:</span>
                    <span className={`font-mono font-black ${splitDeltaCents !== 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                      {splitDeltaCents > 0 ? 'Lebih bayar RM ' : splitDeltaCents < 0 ? 'Kurang bayar RM ' : '✓ Tepat Sepenuhnya'}
                      {splitDeltaCents !== 0 && (Math.abs(splitDeltaCents) / 100).toFixed(2)}
                    </span>
                  </div>
                  
                  <div className="mt-4 space-y-2">
                    <Button 
                      className="w-full h-12 font-black bg-orange-500 hover:bg-orange-600 text-white rounded-2xl shadow-md cursor-pointer"
                      onClick={() => handleSubmitOrder('cash')}
                      disabled={isSubmitting || splitPayments.length === 0 || !isSplitBalanced}
                    >
                      HANTAR BAYARAN ASING (SPLIT)
                    </Button>
                    <Button 
                      variant="outline" 
                      className="w-full h-11 font-bold bg-white hover:bg-slate-100 text-slate-700 rounded-2xl shadow-2xs active:scale-95 transition-all cursor-pointer"
                      onClick={() => handleSubmitOrder('unpaid')}
                      disabled={isSubmitting}
                    >
                      BAYAR NANTI (Belum Bayar)
                    </Button>
                  </div>
                </div>
              </TabsContent>
            </Tabs>

          </div>

          <DialogFooter className="flex gap-2 sm:justify-start pt-2">
            <Button variant="ghost" onClick={() => setIsConfirmOpen(false)} disabled={isSubmitting} className="text-slate-500 hover:text-slate-800 font-bold rounded-xl text-xs">
              ← Kembali Ubah Pesanan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* DUITNOW QR PAYMENT MODAL */}
      <Dialog open={showDuitNowModal} onOpenChange={setShowDuitNowModal}>
        <DialogContent className="w-[94vw] max-w-sm landscape:max-w-2xl sm:max-w-xl max-h-[92dvh] overflow-y-auto bg-white border border-slate-200 text-slate-900 font-sans rounded-3xl p-4 sm:p-6 text-center shadow-2xl">
          <DialogHeader className="p-0">
            <DialogTitle className="text-lg sm:text-xl font-black text-[#a6192e] flex items-center justify-center gap-2">
              📱 Alliance Bank DuitNow QR
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500 font-medium mt-0.5">
              Imbas untuk bayar ke J&J Cafe & Catering melalui DuitNow FPX / eWallet
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col landscape:flex-row sm:flex-row items-center justify-center gap-4 py-2">
            <div className="relative inline-block shrink-0 bg-white p-3 rounded-3xl border-4 border-[#a6192e] shadow-xl text-center">
              {/* DuitNow Header */}
              <div className="bg-[#a6192e] text-white text-[11px] font-black py-1 px-3 rounded-t-xl tracking-wider uppercase flex items-center justify-between gap-2 mb-2">
                <span className="flex items-center gap-1 font-sans">💳 DuitNow QR</span>
                <span className="text-[9px] font-mono bg-white/20 px-1.5 py-0.5 rounded-full">Alliance Bank</span>
              </div>

              {/* QR Code Container with Centered Warung J&J Logo */}
              <div className="relative inline-block">
                <img src="/duitnow-qr.png" alt="Alliance Bank DuitNow QR" className="w-48 sm:w-52 landscape:w-44 max-h-[44dvh] object-contain mx-auto rounded-lg" />
                
                {/* Centered Warung J&J Logo */}
                <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                  <div className="bg-white p-1 rounded-xl shadow-md border-2 border-[#a6192e]">
                    <img src="/warung-logo.png" alt="Warung J&J Logo" className="w-9 h-9 object-contain rounded-lg" />
                  </div>
                </div>
              </div>

              {/* Merchant Details Footer */}
              <div className="mt-2 pt-1.5 border-t border-gray-100 font-mono text-center">
                <p className="text-[11px] font-black text-[#a6192e] uppercase tracking-wide">J&J CAFE & CATERING</p>
                <p className="text-[9px] text-gray-500 font-bold">Alliance Bank Malaysia Berhad</p>
              </div>
            </div>

            <div className="flex-1 w-full space-y-3">
              <div className="bg-slate-50 border border-slate-200 p-3 rounded-2xl font-mono text-center">
                <span className="text-xs text-slate-400 uppercase tracking-wider block font-sans font-bold">Jumlah Tepat Pesanan</span>
                <p className="text-2xl font-black text-slate-900 mt-0.5">RM {(finalTotal + passThroughVal).toFixed(2)}</p>
                {passThroughVal > 0 && (
                  <p className="text-[11px] text-amber-700 font-sans font-bold mt-0.5">
                    (Makanan RM {finalTotal.toFixed(2)} + Tumpang RM {passThroughVal.toFixed(2)})
                  </p>
                )}
              </div>

              <div className="bg-amber-50 border border-amber-200 p-3 rounded-2xl text-left">
                <p className="text-xs text-amber-900 font-extrabold flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                  PERATURAN PENGESAHAN STAF:
                </p>
                <p className="text-[11px] text-amber-800/90 mt-1 leading-relaxed">
                  Sahkan kemasukan RM {(finalTotal + passThroughVal).toFixed(2)} di aplikasi BizSmart Alliance Bank J&J sebelum tekan sah bayar.
                </p>
              </div>

              <div className="flex flex-col gap-2 pt-1">
                <Button
                  onClick={() => {
                    setShowDuitNowModal(false);
                    handleSubmitOrder('qr');
                  }}
                  className="bg-emerald-600 hover:bg-emerald-500 text-white font-black py-3 rounded-2xl w-full text-sm shadow-md active:scale-95 transition-all cursor-pointer"
                >
                  ✅ SAHKAN BAYARAN DUITNOW QR
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => setShowDuitNowModal(false)}
                  className="text-slate-400 hover:text-slate-700 text-xs font-bold"
                >
                  Batal
                </Button>
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* REOPEN REGISTER MODAL */}
      <ReopenRegisterModal
        isOpen={isReopenModalOpen}
        onClose={() => setIsReopenModalOpen(false)}
        onSuccess={fetchCashStatus}
        closedAt={closedAtTime}
      />

      {/* QUICK STOCK 86 / INVENTORY MODAL */}
      <QuickStockModal
        isOpen={isStockModalOpen}
        onClose={() => setIsStockModalOpen(false)}
        onItemUpdated={fetchMenuItems}
      />

      {/* PROMINENT READY-TO-SERVE ORDER ALERT MODAL (THE ROCK MP3) */}
      <Dialog
        open={readyOrderAlerts.length > 0}
        onOpenChange={(open) => {
          if (!open) {
            setReadyOrderAlerts([]);
            stopLoopingAlertTrack('counter_ready');
          }
        }}
      >
        <DialogContent className="bg-white border-4 border-emerald-500 max-w-lg rounded-3xl p-6 sm:p-8 text-center shadow-2xl z-50 animate-in fade-in zoom-in-95 duration-200">
          <div className="flex flex-col items-center space-y-4">
            <div className="relative">
              <div className="w-24 h-24 rounded-3xl bg-emerald-600 text-white flex items-center justify-center shadow-xl shadow-emerald-600/40 animate-bounce text-5xl">
                🍽️
              </div>
              <span className="absolute -top-2 -right-2 flex h-7 w-7">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-orange-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-7 w-7 bg-orange-500 text-white text-xs font-black items-center justify-center">
                  {readyOrderAlerts.length}
                </span>
              </span>
            </div>

            <div className="space-y-2 w-full">
              <span className="inline-block px-3.5 py-1 rounded-full bg-emerald-100 text-emerald-900 border border-emerald-300 text-xs font-black uppercase tracking-wider font-mono">
                🔥 PESANAN SIAP UNTUK DIHANTAR!
              </span>

              <div className="space-y-2 max-h-52 overflow-y-auto pt-1">
                {readyOrderAlerts.map((alert) => (
                  <div
                    key={alert.id}
                    className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-2 text-left"
                  >
                    <div className="min-w-0">
                      <p className="font-black text-lg text-slate-900 truncate">👤 {alert.label}</p>
                      <p className="text-xs text-emerald-700 font-mono font-bold">
                        {alert.type} · #{alert.id.slice(0, 8)}
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => {
                        setReadyOrderAlerts((prev) => prev.filter((a) => a.id !== alert.id));
                      }}
                      className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs shrink-0"
                    >
                      ✓ Selesai
                    </Button>
                  </div>
                ))}
              </div>
            </div>

            <div className="w-full pt-1">
              <Button
                type="button"
                onClick={() => {
                  setReadyOrderAlerts([]);
                  stopLoopingAlertTrack('counter_ready');
                }}
                className="w-full bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white font-black py-4 rounded-2xl text-base shadow-lg shadow-emerald-600/30 transition-all cursor-pointer"
              >
                ✓ SAHKAN &amp; HANTAR (HENTIKAN ALERT)
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* PROMINENT HIGH-IMPACT TABLE WAITER CALL ALERT MODAL */}
      <Dialog 
        open={!!activeWaiterAlert} 
        onOpenChange={(open) => {
          if (!open) setActiveWaiterAlert(null);
        }}
      >
        <DialogContent className="bg-white border-4 border-amber-500 max-w-lg rounded-3xl p-6 sm:p-8 text-center shadow-2xl z-50 animate-in fade-in zoom-in-95 duration-200">
          <div className="flex flex-col items-center space-y-4">
            {/* GIANT ANIMATED BELL ICON */}
            <div className="relative">
              <div className="w-24 h-24 rounded-3xl bg-amber-500 text-white flex items-center justify-center shadow-xl shadow-amber-500/40 animate-bounce">
                <Bell className="w-14 h-14 stroke-[2.5]" />
              </div>
              <span className="absolute -top-2 -right-2 flex h-6 w-6">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-6 w-6 bg-rose-500 text-white text-[11px] font-black items-center justify-center">!</span>
              </span>
            </div>

            <div className="space-y-2">
              <span className="inline-block px-3.5 py-1 rounded-full bg-amber-100 text-amber-900 border border-amber-300 text-xs font-black uppercase tracking-wider font-mono">
                🔔 PANGGILAN PELAYAN SEGERA
              </span>
              <h2 className="text-3xl sm:text-4xl font-black text-slate-900 tracking-tight">
                MEJA #{activeWaiterAlert?.tableNumber}
              </h2>
              <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-slate-900 font-bold text-base sm:text-lg">
                "{activeWaiterAlert?.message}"
              </div>
              <p className="text-xs text-slate-400 font-mono">
                Masa: {activeWaiterAlert?.timestamp ? new Date(activeWaiterAlert.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : ''}
              </p>
            </div>

            <div className="w-full pt-2 flex flex-col gap-2">
              <Button
                type="button"
                onClick={() => {
                  playBeep();
                  setActiveWaiterAlert(null);
                }}
                className="w-full bg-amber-500 hover:bg-amber-600 active:scale-95 text-white font-black py-4 rounded-2xl text-base shadow-lg shadow-amber-500/30 transition-all cursor-pointer"
              >
                ✓ SAYA PERGI KE MEJA INI (SELESAI)
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* CLEAR CART CONFIRMATION DIALOG */}
      <Dialog open={isClearCartConfirmOpen} onOpenChange={setIsClearCartConfirmOpen}>
        <DialogContent className="bg-white border border-slate-200 text-slate-900 max-w-sm rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-slate-900">
              Kosongkan Troli Pesanan?
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-600">
              Semua item dalam pesanan semasa akan dipadamkan.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsClearCartConfirmOpen(false)}
              className="border-slate-200 text-slate-700 rounded-xl text-xs"
            >
              Batal
            </Button>
            <Button
              type="button"
              onClick={confirmClearCart}
              className="bg-rose-600 hover:bg-rose-500 text-white font-bold rounded-xl text-xs"
            >
              Ya, Kosongkan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
