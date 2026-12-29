import React, { useState, useEffect, useRef, useCallback, memo } from 'react';
import { createFileRoute } from '@tanstack/react-router';
import { supabase } from '@/integrations/supabase/client';
import { requireChefAuth } from '@/lib/auth-guard';
import {
  playKitchenSound,
  unlockAudio,
  primeAlertTracks,
  playAlertPreview,
  startLoopingAlertTrack,
  stopLoopingAlertTrack,
  stopAllAlertAudio,
  subscribeAlertPlayingState,
} from '@/lib/sounds';
import { resolveDishComponents, detectModifierBadges } from '@/lib/kitchen-checklist-config';
import { getFriendlyErrorMessage } from '@/lib/error-utils';
import { toast } from 'sonner';
import { Skeleton } from '@/components/ui/skeleton';
import { 
  Dialog, 
  DialogContent, 
  DialogHeader, 
  DialogTitle, 
  DialogDescription,
  DialogFooter 
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Bell, Maximize, Minimize } from 'lucide-react';

export const Route = createFileRoute('/kitchen')({
  ssr: false,
  beforeLoad: async ({ context, location }) => {
    return await requireChefAuth(location, context.auth);
  },
  component: KitchenPage,
});

type OrderStatus = 'pending' | 'preparing' | 'ready' | 'completed' | 'cancelled' | 'pending_payment' | 'pending_verification';

interface OrderItem {
  id: string;
  quantity: number;
  fulfillment_type: 'dine_in' | 'takeaway';
  container_size: 'small' | 'large' | null;
  menu_items: {
    name: string;
  };
  notes?: string;
}

interface Order {
  id: string;
  status: OrderStatus;
  type: 'dine_in' | 'takeaway' | 'delivery';
  delivery_service?: 'jnj' | 'grabfood' | 'shopeefood' | 'custom' | null;
  customer_name: string | null;
  table_id: string | null;
  paid?: boolean;
  payment_status?: string | null;
  payment_method: string | null;
  tables: {
    table_number: string;
  } | null;
  order_items: OrderItem[];
  order_edit_logs?: { id: string }[];
  customer_phone?: string | null;
  delivery_address?: string | null;
  created_at: string;
  preparing_at?: string | null;
  started_at?: string | null;
  ready_at?: string | null;
}

const COOKING_START_STORAGE_KEY = 'warung_kitchen_cooking_started_at';

function getCookingStartMap(): Record<string, string> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(COOKING_START_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveCookingStartTime(orderId: string, isoTime: string) {
  if (typeof window === 'undefined') return;
  try {
    const map = getCookingStartMap();
    map[orderId] = isoTime;
    const keys = Object.keys(map);
    if (keys.length > 200) {
      keys.slice(0, keys.length - 200).forEach((k) => { delete map[k]; });
    }
    localStorage.setItem(COOKING_START_STORAGE_KEY, JSON.stringify(map));
  } catch {}
}

const WaitTimer = ({ orderId, status, startedAt }: { orderId: string; status: OrderStatus; startedAt?: string | null }) => {
  const [elapsed, setElapsed] = useState('0m 00s');

  useEffect(() => {
    // Timer ONLY runs after chef clicks "MULA MASAK (START PREPARING)" (status === 'preparing')
    if (status !== 'preparing') {
      setElapsed('0m 00s');
      return;
    }

    const storedMap = getCookingStartMap();
    let effectiveStart = startedAt || storedMap[orderId];
    if (!effectiveStart) {
      effectiveStart = new Date().toISOString();
      saveCookingStartTime(orderId, effectiveStart);
    }

    const startMs = new Date(effectiveStart).getTime();
    const updateTimer = () => {
      const diffMs = Math.max(0, Date.now() - startMs);
      const mins = Math.floor(diffMs / 60000);
      const secs = Math.floor((diffMs % 60000) / 1000);
      setElapsed(`${mins}m ${secs.toString().padStart(2, '0')}s`);
    };
    updateTimer();
    const interval = setInterval(updateTimer, 1000);
    return () => clearInterval(interval);
  }, [orderId, status, startedAt]);

  if (status !== 'preparing') {
    return (
      <span className="text-slate-500 font-bold ml-auto tabular-nums font-mono text-xs bg-slate-100 px-2 py-0.5 rounded-full border border-slate-200">
        ⏱️ 0m 00s (Belum Mula)
      </span>
    );
  }

  return <span className="text-amber-700 font-bold ml-auto tabular-nums font-mono text-xs bg-amber-50 px-2 py-0.5 rounded-full border border-amber-200">⏱️ {elapsed}</span>;
};

const OrderCard = memo(({ 
  order, 
  highlight, 
  highlightedItems, 
  badgeColors, 
  deliveryServiceColors, 
  deliveryServiceNames, 
  tablesMap,
  menuMap,
  onAcknowledge, 
  onAdvanceStatus 
}: any) => {
  const isModified = highlight?.type === 'updated';
  const [checkedComponents, setCheckedComponents] = useState<Record<string, boolean>>({});
  const [showFinalCheckModal, setShowFinalCheckModal] = useState(false);

  const toggleComponentCheck = (itemId: string, compKey: string) => {
    const key = `${itemId}_${compKey}`;
    setCheckedComponents(prev => ({
      ...prev,
      [key]: !prev[key]
    }));
  };

  const toggleAllForDish = (itemId: string, components: { key: string }[]) => {
    const allChecked = components.every(c => checkedComponents[`${itemId}_${c.key}`]);
    setCheckedComponents(prev => {
      const next = { ...prev };
      components.forEach(c => {
        next[`${itemId}_${c.key}`] = !allChecked;
      });
      return next;
    });
  };

  // Calculate granular components across all items dynamically using user settings
  const itemComponentsMap = React.useMemo(() => {
    const map: Record<string, ReturnType<typeof resolveDishComponents>> = {};
    (order.order_items || []).forEach((item: any) => {
      const name = item.menu_items?.name || (item.menu_item_id && menuMap?.[item.menu_item_id]) || 'Menu';
      map[item.id] = resolveDishComponents(item.menu_item_id, name, item.notes);
    });
    return map;
  }, [order.order_items, menuMap]);

  let totalComponents = 0;
  let checkedComponentsCount = 0;
  (order.order_items || []).forEach((item: any) => {
    const comps = itemComponentsMap[item.id] || [];
    totalComponents += comps.length;
    comps.forEach(c => {
      if (checkedComponents[`${item.id}_${c.key}`]) {
        checkedComponentsCount++;
      }
    });
  });

  const isAllComponentsChecked = totalComponents > 0 && checkedComponentsCount === totalComponents;

  let cardClasses = "border p-4 rounded-2xl shadow-xs flex flex-col justify-between transition-all duration-300 ease-in-out relative overflow-hidden ";
  let cardStyle: React.CSSProperties | undefined;
  
  if (highlight?.type === 'new') {
    cardClasses += "border-2 border-emerald-500 bg-emerald-50/90 shadow-[0_4px_20px_rgba(16,185,129,0.2)] animate-pulse";
  } else if (isModified) {
    cardClasses += "border-2 border-rose-500 bg-rose-50/90 shadow-[0_4px_25px_rgba(244,63,94,0.3)] animate-pulse ring-4 ring-rose-400/30";
  } else if (isAllComponentsChecked && order.status === 'preparing') {
    cardClasses += "border-2 border-emerald-500/80 bg-emerald-50/40 shadow-[0_4px_15px_rgba(16,185,129,0.15)]";
  } else if (order.type === 'dine_in') {
    cardClasses += "border-2 border-sky-300";
    cardStyle = { backgroundColor: badgeColors.dineInCardBg || '#F0F9FF' };
  } else {
    cardClasses += "border-2 border-amber-300";
    cardStyle = { backgroundColor: badgeColors.takeawayCardBg || '#FFFBEB' };
  }

  const tableNumber = order.tables?.table_number || (order.table_id && tablesMap?.[order.table_id]) || null;
  const customerName = String(order.customer_name || '').trim();
  const orderDisplayLabel =
    order.type === 'dine_in'
      ? customerName && tableNumber
        ? `👤 ${customerName} · Meja ${tableNumber}`
        : customerName
          ? `👤 ${customerName}`
          : tableNumber
            ? `Meja ${tableNumber}`
            : 'Pelanggan Makan Sini'
      : customerName
        ? `👤 ${customerName}`
        : 'Pelanggan Walk-In';

  return (
    <div className={cardClasses} style={cardStyle}>
      <div>
        {/* FLASHING RED & WHITE MODIFICATION ALERT BANNER */}
        {isModified && (
          <div className="bg-rose-600 border-2 border-white text-white font-black text-xs px-3 py-2 rounded-xl flex items-center justify-between shadow-xl animate-bounce mb-3">
            <span className="flex items-center gap-1.5 uppercase tracking-wider">
              🚨 PERUBAHAN PESANAN / MODIFIED!
            </span>
            <span className="bg-black/50 text-[10px] px-2 py-0.5 rounded text-white font-mono font-bold">
              SEMAK ITEM BARU
            </span>
          </div>
        )}

        <div className="flex flex-col gap-1 mb-2">
          <div className="flex justify-between items-start">
            <div className="flex flex-col gap-2">
              <div className="flex gap-2 items-center flex-wrap">
                <span 
                  className="text-[10px] font-bold uppercase tracking-wider text-white px-2 py-0.5 rounded-full"
                  style={{ 
                    backgroundColor: order.type === 'dine_in' ? badgeColors.dineIn : 
                                     order.type === 'takeaway' ? badgeColors.takeaway : 
                                     badgeColors.delivery 
                  }}
                >
                  {order.type === 'dine_in' ? 'DINE-IN' : order.type === 'takeaway' ? 'TAKEAWAY' : 'DELIVERY'}
                </span>
                
                {order.type === 'delivery' && order.delivery_service && (
                  <span 
                    className="text-[10px] font-bold uppercase tracking-wider text-white px-2 py-0.5 rounded-full"
                    style={{ backgroundColor: deliveryServiceColors[order.delivery_service] || deliveryServiceColors.custom }}
                  >
                    🚚 {deliveryServiceNames[order.delivery_service] || 'DELIVERY'}
                  </span>
                )}

                {highlight?.type === 'new' && (
                  <span className="text-[10px] bg-emerald-600 text-white px-2.5 py-0.5 rounded-full uppercase tracking-wider font-black animate-bounce shadow">
                    🆕 PESANAN BARU
                  </span>
                )}
                {isModified && (
                  <span className="text-[10px] bg-rose-600 text-white px-2.5 py-0.5 rounded-full uppercase tracking-wider font-black animate-pulse shadow-md border border-white">
                    🚨 PERUBAHAN PESANAN
                  </span>
                )}
                {order.order_edit_logs && order.order_edit_logs.length > 0 && !highlight && (
                  <span className="text-[10px] bg-amber-600 text-white px-2 py-0.5 rounded-full uppercase tracking-wider font-bold shadow-sm">
                    ✏️ PERNAH DIUBAH
                  </span>
                )}
              </div>
              
              <h2 className="text-lg font-black leading-tight flex items-center gap-2 text-slate-900 flex-wrap w-full">
                <span>{orderDisplayLabel}</span>
                
                {order.paid || order.payment_status === 'paid' ? (
                  <span className="text-[10px] bg-emerald-50 text-emerald-700 px-2 py-0.5 rounded-md border border-emerald-200 whitespace-nowrap font-bold">
                    ✓ DAH BAYAR {order.payment_method === 'card' ? '💳' : '📱/💵'}
                  </span>
                ) : (
                  <span className="text-[10px] bg-rose-50 text-rose-700 px-2 py-0.5 rounded-md border border-rose-200 whitespace-nowrap font-bold">
                    ❌ BELUM BAYAR
                  </span>
                )}
                <WaitTimer orderId={order.id} status={order.status} startedAt={order.started_at || order.preparing_at} />
              </h2>
              {order.type === 'delivery' && (order.customer_phone || order.delivery_address) && (
                <div className="bg-slate-50 p-2.5 rounded-xl text-xs text-slate-700 mt-1 border border-slate-200 w-full space-y-0.5 font-mono">
                  {order.customer_phone && <p><span className="opacity-70">📞</span> {order.customer_phone}</p>}
                  {order.delivery_address && <p className="text-emerald-700 font-semibold"><span className="opacity-70">📍</span> {order.delivery_address}</p>}
                </div>
              )}
            </div>
            
            <div className="flex flex-col gap-2 items-end">
              <span className={`px-2.5 py-1 text-[10px] font-bold rounded-lg uppercase tracking-wider ${
                order.status === 'pending' ? 'bg-amber-100 text-amber-800 border border-amber-300' : 'bg-sky-100 text-sky-800 border border-sky-300'
              }`}>
                {order.status}
              </span>
              
              {highlight && (
                <button 
                  onClick={() => onAcknowledge(order.id)}
                  className={`${isModified ? 'bg-rose-600 hover:bg-rose-700 text-white animate-pulse border-2 border-white' : 'bg-orange-500 hover:bg-orange-600 text-white shadow-sm'} text-xs font-black px-3.5 py-1.5 rounded-xl transition-all active:scale-95 whitespace-nowrap`}
                >
                  {isModified ? '🚨 SAHKAN PERUBAHAN' : '✅ TERIMA ORDER'}
                </button>
              )}
            </div>
          </div>
        </div>

        {/* GRANULAR PACKING & COMPONENT PROGRESS BAR */}
        <div className="my-2.5 p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-col gap-1.5">
          <div className="flex justify-between items-center text-[11px] font-mono">
            <span className="text-slate-700 font-bold flex items-center gap-1.5">
              <span>🍱</span>
              <span>Semakan Lauk, Nasi & Sambal:</span>
            </span>
            <span className={`font-bold ${isAllComponentsChecked ? 'text-emerald-700' : 'text-amber-700'}`}>
              {checkedComponentsCount}/{totalComponents} Komponen {isAllComponentsChecked && '✓ Lengkap'}
            </span>
          </div>
          <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
            <div 
              className={`h-full transition-all duration-300 ${isAllComponentsChecked ? 'bg-emerald-500' : 'bg-amber-500'}`}
              style={{ width: `${totalComponents > 0 ? (checkedComponentsCount / totalComponents) * 100 : 0}%` }}
            />
          </div>
        </div>
        
        {/* ORDER ITEMS LIST WITH GRANULAR COMPONENT CHECKLIST */}
        <div className="space-y-3 mb-4 mt-2">
          {isModified && (
            <div className="text-xs font-black text-rose-200 bg-rose-600/30 border border-rose-500/50 p-2 rounded-xl text-center mb-2 shadow-inner flex items-center justify-center gap-1.5">
              <span>⚠️ Perhatian Dapur: Semak hidangan yang dikemas kini di bawah:</span>
            </div>
          )}

          {order.order_items.map((item: any, itemIndex: number) => {
            const isNewItem = highlightedItems[item.id];
            const itemName = item.menu_items?.name || (item.menu_item_id && menuMap?.[item.menu_item_id]) || 'Hidangan Makanan';
            const components = itemComponentsMap[item.id] || [];
            const dishAllDone = components.length > 0 && components.every(c => checkedComponents[`${item.id}_${c.key}`]);
            const modifierBadges = detectModifierBadges(item.notes);
            const totalPlates = order.order_items.length;
            
            return (
              <div 
                key={item.id}
                className={`flex flex-col p-3.5 rounded-2xl border transition-all duration-200 ${
                  dishAllDone 
                    ? 'bg-emerald-50/70 border-emerald-300 shadow-2xs' 
                    : isNewItem
                      ? 'bg-rose-50 text-rose-800 border-2 border-rose-400 font-black shadow-[0_2px_10px_rgba(244,63,94,0.15)] scale-[1.01]'
                      : item.fulfillment_type === 'dine_in'
                        ? 'bg-sky-100/90 text-slate-900 border-2 border-sky-400'
                        : 'bg-amber-100/90 text-slate-900 border-2 border-amber-400'
                }`}
              >
                {/* DISH TITLE BAR WITH INDIVIDUAL PLATE/PACK INDEXING */}
                <div className="flex justify-between items-center text-sm gap-2 pb-2.5 border-b border-slate-200">
                  <div className="flex items-center gap-2 flex-wrap">
                    {/* PLATE NUMBER BADGE */}
                    <span className="text-sm sm:text-base font-black px-3 py-1.5 rounded-lg bg-sky-100 text-sky-800 border border-sky-200 uppercase tracking-wider font-mono">
                      {order.type === 'dine_in' ? `🍽️ Pinggan #${itemIndex + 1}` : `🥡 Pek #${itemIndex + 1}`}
                      {totalPlates > 1 && <span className="opacity-70 ml-1">({itemIndex + 1}/{totalPlates})</span>}
                    </span>

                    <span className={`font-black text-xl sm:text-2xl portrait:text-2xl portrait:sm:text-3xl leading-snug ${dishAllDone ? 'line-through text-slate-400' : 'text-slate-900'}`}>
                      {itemName}
                    </span>

                    {isNewItem && (
                      <span className="text-xs bg-rose-600 text-white px-2.5 py-1 rounded-md font-black uppercase tracking-wider">
                        BARU / DIUBAH
                      </span>
                    )}
                    {dishAllDone && (
                      <span className="text-xs bg-emerald-100 text-emerald-800 border border-emerald-300 px-2.5 py-1 rounded-md font-bold">
                        ✓ Siap Dibungkus
                      </span>
                    )}
                    {item.fulfillment_type === 'dine_in' ? (
                      <span className="text-xs sm:text-sm px-2.5 py-1 rounded-md bg-sky-600 text-white font-black uppercase">
                        🍽️ Makan Sini
                      </span>
                    ) : (
                      <span className="text-xs sm:text-sm px-2.5 py-1 rounded-md bg-amber-600 text-white font-black uppercase">
                        🥡 BUNGKUS {item.container_size ? `[${item.container_size.toUpperCase()}]` : ''}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span className={`font-black text-2xl sm:text-3xl portrait:text-3xl portrait:sm:text-4xl font-mono px-2.5 py-0.5 rounded-lg ${dishAllDone ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-800'}`}>
                      x{item.quantity}
                    </span>
                    <button
                      type="button"
                      onClick={() => toggleAllForDish(item.id, components)}
                      className={`text-[10px] font-bold px-2 py-1 rounded-lg border transition-all ${
                        dishAllDone 
                          ? 'bg-slate-100 border-slate-300 text-slate-600 hover:text-slate-900' 
                          : 'bg-amber-100 border-amber-300 text-amber-800 hover:bg-amber-200'
                      }`}
                      title="Tandakan semua komponen hidangan ini"
                    >
                      {dishAllDone ? 'Batal Semua' : '✓ Siap Semua'}
                    </button>
                  </div>
                </div>

                {/* HIGH-CONTRAST MODIFIER BADGES (TAK NAK LADA, PEDAS, TANPA TIMUN, KANGKUNG) */}
                {modifierBadges.length > 0 && (
                  <div className="my-2.5 p-2 rounded-xl bg-amber-100 border border-amber-300 flex items-center gap-2 flex-wrap">
                    <span className="text-[11px] font-bold text-amber-800 uppercase font-mono">⚠️ PERHATIAN CHEF:</span>
                    {modifierBadges.map((badge) => (
                      <span key={badge.id} className={`text-xs px-2.5 py-1 rounded-lg tracking-wider ${badge.colorClass}`}>
                        {badge.icon} {badge.label}
                      </span>
                    ))}
                  </div>
                )}

                {/* INDIVIDUAL CLICKABLE COMPONENT PILLS (NASI / LAUK / SAMBAL / KUAH / ULAM) */}
                <div className="mt-2">
                  <p className="text-[10px] text-slate-500 font-mono mb-1.5">
                    Tekan setiap komponen semasa membungkus:
                  </p>
                  <div className="flex items-center gap-2 flex-wrap">
                    {components.map((comp) => {
                      const isCompChecked = !!checkedComponents[`${item.id}_${comp.key}`];
                      return (
                        <button
                          key={comp.key}
                          type="button"
                          onClick={() => toggleComponentCheck(item.id, comp.key)}
                          className={`px-3.5 py-2 portrait:px-4 portrait:py-2.5 rounded-xl text-sm sm:text-base portrait:text-base font-bold transition-all flex items-center gap-2 active:scale-95 border cursor-pointer ${
                            isCompChecked
                              ? 'bg-emerald-600 border-emerald-600 text-white shadow-xs'
                              : 'bg-white border-slate-200 hover:border-amber-400 text-slate-700 shadow-xs'
                          }`}
                        >
                          <span className={`text-xs ${isCompChecked ? 'font-black' : 'opacity-60'}`}>
                            {isCompChecked ? '✓' : '○'}
                          </span>
                          <span>{comp.icon}</span>
                          <span>{comp.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {item.notes && (
                  <div 
                    className="text-xs text-amber-950 font-bold py-1.5 px-2.5 mt-2.5 rounded-lg border border-amber-300 bg-amber-100/90 flex items-start gap-1 shadow-2xs"
                  >
                    <span>⚠️ PERMINTAAN KHAS PELANGGAN:</span>
                    <span>{item.notes}</span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* CARD FOOTER WITH HARD-LOCKED & GUIDED READY BUTTON */}
      <div className="border-t border-slate-200 pt-3 mt-2">
        <p className="text-[11px] text-slate-500 mb-2 font-mono flex justify-between items-center">
          <span>Masa Pesanan: {new Date(order.created_at).toLocaleTimeString()}</span>
          {isAllComponentsChecked ? (
            <span className="text-emerald-700 font-bold">✓ 100% Lengkap Ditanda</span>
          ) : (
            <span className="text-amber-700 font-bold">🔒 {checkedComponentsCount}/{totalComponents} Diperiksa</span>
          )}
        </p>
        
        {order.status !== 'ready' && (
          <div>
            {order.status === 'pending' ? (
              <button
                onClick={() => onAdvanceStatus(order.id, 'pending')}
                className="w-full py-2.5 font-black text-xs rounded-xl shadow bg-orange-600 hover:bg-orange-500 text-white transition-all active:scale-98 uppercase tracking-wider flex items-center justify-center gap-2"
              >
                <span>🍳 MULA MASAK (START PREPARING)</span>
              </button>
            ) : (
              /* PREPARING STATE: HARD-LOCKED UNTIL 100% COMPLETE */
              <button
                disabled={!isAllComponentsChecked}
                onClick={() => {
                  if (!isAllComponentsChecked) return;
                  setShowFinalCheckModal(true);
                }}
                className={`w-full py-3 font-black text-xs rounded-xl shadow transition-all uppercase tracking-wider flex items-center justify-center gap-2 ${
                  isAllComponentsChecked
                    ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-emerald-600/30 ring-2 ring-emerald-400 animate-pulse active:scale-98 cursor-pointer'
                    : 'bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed select-none'
                }`}
              >
                {isAllComponentsChecked ? (
                  <>
                    <span>🔍 100% LENGKAP — SEMAK AKHIR & SERAH ✓</span>
                  </>
                ) : (
                  <>
                    <span>🔒 KUNCI: TANDA SEMUA KOMPONEN DAHULU ({checkedComponentsCount}/{totalComponents})</span>
                  </>
                )}
              </button>
            )}

            {order.status === 'preparing' && !isAllComponentsChecked && (
              <p className="text-[10px] text-center text-amber-700 font-mono mt-1.5">
                ⚠️ Butang dikunci. Sila tekan semua butang Nasi, Lauk, Sambal & Sup di atas sebelum boleh disahkan siap.
              </p>
            )}
          </div>
        )}
      </div>

      {/* 🔍 FINAL QUALITY CHECK VERIFICATION MODAL (APPEARS AT 100%) */}
      {showFinalCheckModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="bg-white border border-slate-200 rounded-3xl p-6 max-w-lg w-full shadow-2xl text-slate-900 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between border-b border-slate-100 pb-3">
              <div>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200 uppercase tracking-wider">
                  Kawalan Kualiti Makanan
                </span>
                <h3 className="text-xl font-black text-slate-900 mt-1 flex items-center gap-2">
                  <span>🔍 Semakan Akhir Bungkusan</span>
                </h3>
                <p className="text-xs text-slate-500 font-mono">
                  {orderDisplayLabel} | {order.type?.toUpperCase()}
                </p>
              </div>
              <span className="text-2xl">🍱</span>
            </div>

            {/* SUMMARY CHECKLIST OF DISHES */}
            <div className="space-y-2 bg-slate-50 p-4 rounded-2xl border border-slate-200 text-xs">
              <p className="text-slate-700 font-bold mb-2">Pastikan semua komponen di bawah berada di dalam beg/dulang:</p>
              {order.order_items.map((item: any) => {
                const name = item.menu_items?.name || (item.menu_item_id && menuMap?.[item.menu_item_id]) || 'Menu';
                const comps = itemComponentsMap[item.id] || [];
                return (
                  <div key={item.id} className="p-2.5 rounded-xl bg-white border border-slate-200 space-y-1">
                    <div className="flex justify-between font-bold text-slate-900">
                      <span>• {name}</span>
                      <span className="text-emerald-700 font-mono">x{item.quantity}</span>
                    </div>
                    <div className="flex flex-wrap gap-1 text-[11px] text-emerald-700">
                      {comps.map((c) => (
                        <span key={c.key} className="bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md">
                          ✓ {c.icon} {c.label}
                        </span>
                      ))}
                    </div>
                    {item.notes && (
                      <p className="text-[11px] text-amber-800 font-black mt-1 bg-amber-50 p-1.5 rounded-lg border border-amber-300">
                        ⚠️ Nota Khas: {item.notes}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>

            {/* IMPORTANT FINAL REMINDER BOX */}
            <div className="bg-rose-50 border border-rose-200 p-3.5 rounded-2xl text-xs text-rose-900 space-y-1">
              <p className="font-black flex items-center gap-1.5 text-rose-700">
                <span>⚠️ PERINGATAN KESILAPAN SIFAR (0%):</span>
              </p>
              <ul className="list-disc list-inside space-y-0.5 text-[11px] text-rose-800 font-mono">
                <li>Adakah beg bungkusan telah diikat kemas?</li>
                <li>Adakah sambal belacan / kuah sup sudah dimasukkan?</li>
                <li>Adakah minuman sejuk/panas dan straw sudah lengkap?</li>
              </ul>
            </div>

            {/* ACTION BUTTONS */}
            <div className="grid grid-cols-2 gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowFinalCheckModal(false)}
                className="w-full py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl border border-slate-300 transition-all active:scale-95 uppercase tracking-wider"
              >
                🔙 Semak Semula
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowFinalCheckModal(false);
                  onAdvanceStatus(order.id, 'preparing');
                }}
                className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs rounded-xl shadow shadow-emerald-600/30 transition-all active:scale-95 uppercase tracking-wider flex items-center justify-center gap-1.5"
              >
                <span>✅ Sahkan 100% Sempurna & Serah</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}, (prevProps: any, nextProps: any) => {
  return prevProps.order.status === nextProps.order.status &&
         prevProps.order.customer_name === nextProps.order.customer_name &&
         prevProps.order.paid === nextProps.order.paid &&
         prevProps.order.order_items.length === nextProps.order.order_items.length &&
         prevProps.highlight?.type === nextProps.highlight?.type &&
         prevProps.highlight?.timestamp === nextProps.highlight?.timestamp &&
         prevProps.tablesMap?.[prevProps.order.table_id] === nextProps.tablesMap?.[nextProps.order.table_id] &&
         prevProps.tablesMap === nextProps.tablesMap &&
         prevProps.menuMap === nextProps.menuMap;
});

function KitchenPage() {
  const { storeId } = Route.useRouteContext();
  const [orders, setOrders] = useState<Order[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  
  const [printerSettings, setPrinterSettings] = useState<any>(null);
  const settingsRef = useRef<any>(null);

  // Real-time highlight states
  const [highlightedOrders, setHighlightedOrders] = useState<Record<string, { type: 'new' | 'updated', timestamp: number }>>({});
  const [highlightedItems, setHighlightedItems] = useState<Record<string, number>>({});
  const [isAudioUnlocked, setIsAudioUnlocked] = useState<boolean>(false);
  const [isAlertSoundPlaying, setIsAlertSoundPlaying] = useState<boolean>(false);

  useEffect(() => {
    return subscribeAlertPlayingState(setIsAlertSoundPlaying);
  }, []);
  
  const ordersRef = useRef<Order[]>([]);
  const isInitialLoad = useRef(true);

  // Auto-unlock Web Audio API & prime configured custom audio on first user gesture anywhere on screen
  useEffect(() => {
    const handleGesture = async () => {
      const unlocked = await unlockAudio();
      const s = settingsRef.current;
      if (s?.sound_choice === 'custom' && s?.sound_file_url) {
        primeAlertTracks([s.sound_file_url]);
      }
      if (unlocked) {
        setIsAudioUnlocked(true);
      }
    };
    window.addEventListener('click', handleGesture, { once: true });
    window.addEventListener('touchstart', handleGesture, { once: true });
    window.addEventListener('keydown', handleGesture, { once: true });
    return () => {
      window.removeEventListener('click', handleGesture);
      window.removeEventListener('touchstart', handleGesture);
      window.removeEventListener('keydown', handleGesture);
    };
  }, []);

  const fetchPrinterSettings = useCallback(async () => {
    const DEFAULT_STORE_ID = '1094d737-8104-4a55-b678-0fe9097beba0';
    const activeStoreId = storeId || DEFAULT_STORE_ID;
    const [{ data }, { data: storeData }, { data: lpcData }] = await Promise.all([
      supabase
        .from('printer_settings')
        .select('*')
        .eq('store_id', activeStoreId)
        .maybeSingle(),
      supabase
        .from('stores')
        .select('settings')
        .eq('id', activeStoreId)
        .maybeSingle(),
      supabase
        .from('landing_page_config')
        .select('config')
        .limit(1)
        .maybeSingle(),
    ]);

    let localSettings: any = null;
    try {
      const raw = localStorage.getItem('warung_printer_settings');
      if (raw) localSettings = JSON.parse(raw);
    } catch {}

    const storePrinter = (storeData?.settings as any)?.printer || {};
    const cloudPrinter = (lpcData?.config as any)?.printer || {};
    const merged = {
      ...(data || {}),
      ...storePrinter,
      ...(localSettings || {}),
      ...cloudPrinter,
      sound_choice: cloudPrinter.sound_choice || storePrinter.sound_choice || localSettings?.sound_choice || data?.sound_choice || 'kitchen_bell',
      sound_file_url: cloudPrinter.sound_file_url ?? storePrinter.sound_file_url ?? localSettings?.sound_file_url ?? data?.sound_file_url ?? null,
      badge_colors: {
        ...((data?.badge_colors as Record<string, any>) || {}),
        ...((storePrinter?.badge_colors as Record<string, any>) || {}),
        ...((localSettings?.badge_colors as Record<string, any>) || {}),
        ...((cloudPrinter?.badge_colors as Record<string, any>) || {}),
      },
    };
    setPrinterSettings(merged);
    settingsRef.current = merged;
  }, [storeId]);

  const [fetchError, setFetchError] = useState<string | null>(null);
  const [tablesMap, setTablesMap] = useState<Record<string, string>>({});
  const [menuMap, setMenuMap] = useState<Record<string, string>>({});
  
  // Active waiter calls / table buzzer alerts for kitchen display
  const [activeWaiterCalls, setActiveWaiterCalls] = useState<Array<{
    id: string;
    tableNumber: string;
    message: string;
    timestamp: string;
  }>>([]);

  const [activeModalAlert, setActiveModalAlert] = useState<{
    id: string;
    tableNumber: string;
    message: string;
    timestamp: string;
  } | null>(null);

  const dismissWaiterCall = useCallback((callId: string) => {
    setActiveWaiterCalls(prev => prev.filter(c => c.id !== callId));
  }, []);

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

  // Try auto fullscreen on user's first click or tap on kitchen screen
  useEffect(() => {
    const triggerAutoFullscreen = () => {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen().catch(() => {});
      }
    };
    window.addEventListener('click', triggerAutoFullscreen, { once: true });
    window.addEventListener('touchstart', triggerAutoFullscreen, { once: true });
    return () => {
      window.removeEventListener('click', triggerAutoFullscreen);
      window.removeEventListener('touchstart', triggerAutoFullscreen);
    };
  }, []);

  const fetchLookupData = useCallback(async () => {
    try {
      const [{ data: tablesData }, { data: menuData }] = await Promise.all([
        supabase.from('tables').select('id, table_number'),
        supabase.from('menu_items').select('id, name')
      ]);
      if (tablesData) {
        const tMap: Record<string, string> = {};
        tablesData.forEach((t: any) => { tMap[t.id] = t.table_number; });
        setTablesMap(tMap);
      }
      if (menuData) {
        const mMap: Record<string, string> = {};
        menuData.forEach((m: any) => { mMap[m.id] = m.name; });
        setMenuMap(mMap);
      }
    } catch (e) {
      console.warn('Lookup data warning:', e);
    }
  }, []);

  const acknowledgeOrder = useCallback((orderId: string) => {
    setHighlightedOrders(prev => {
      const next = { ...prev };
      delete next[orderId];
      if (Object.keys(next).length === 0) {
        stopAllAlertAudio();
      }
      return next;
    });
    
    const order = ordersRef.current.find(o => o.id === orderId);
    if (order) {
      setHighlightedItems(prev => {
        const next = { ...prev };
        order.order_items.forEach(item => {
          delete next[item.id];
        });
        return next;
      });
    }
  }, []);

  // Play the sound chosen in Settings continuously while any order is unacknowledged; stop immediately once chef acknowledges all
  useEffect(() => {
    const hasUnacknowledged = Object.keys(highlightedOrders).length > 0;
    if (!hasUnacknowledged) {
      stopLoopingAlertTrack('kitchen');
      return;
    }

    const s = settingsRef.current;
    const choice = s?.sound_choice || 'kitchen_bell';
    const customUrl = s?.sound_file_url || null;

    if (choice === 'custom' && customUrl) {
      startLoopingAlertTrack('kitchen', customUrl).then((started) => {
        if (!started && isAudioUnlocked) {
          playKitchenSound('kitchen_bell');
        }
      });
      return;
    }

    // Built-in synthesized sound (kitchen_bell, beep_alert, ding_dong, whistle, buzzer): repeat every 3.5s until acknowledged
    playKitchenSound(choice);
    const timer = window.setInterval(() => {
      const latest = settingsRef.current;
      playKitchenSound(latest?.sound_choice || 'kitchen_bell');
    }, 3500);

    return () => {
      window.clearInterval(timer);
    };
  }, [highlightedOrders, isAudioUnlocked, printerSettings]);

  useEffect(() => {
    return () => {
      stopAllAlertAudio();
    };
  }, []);

  const fetchActiveOrders = useCallback(async (isSilent = false) => {
    if (!isSilent) setIsLoading(true);
    setFetchError(null);

    const DEFAULT_STORE_ID = '1094d737-8104-4a55-b678-0fe9097beba0';
    const activeStoreId = storeId || DEFAULT_STORE_ID;

    try {
      let ordersData: any = null;

      // 1. Try atomic get_kitchen_orders RPC first (SECURITY DEFINER - bypasses RLS)
      try {
        const { data: rpcData, error: rpcErr } = await supabase.rpc('get_kitchen_orders', {
          p_store_id: activeStoreId
        });
        if (!rpcErr && Array.isArray(rpcData)) {
          ordersData = rpcData;
        }
      } catch (rpcCatch) {
        console.warn('RPC get_kitchen_orders fallback to direct query:', rpcCatch);
      }

      // 2. Direct orders table query fallback
      if (!ordersData) {
        let query = supabase
          .from('orders')
          .select(`
            id,
            store_id,
            status,
            type,
            delivery_service,
            customer_name,
            table_id,
            paid,
            payment_status,
            payment_method,
            customer_phone,
            delivery_address,
            created_at,
            ready_at,
            order_items (
              id,
              menu_item_id,
              quantity,
              fulfillment_type,
              notes,
              menu_items (name)
            )
          `)
          .in('status', ['pending', 'preparing'])
          .order('created_at', { ascending: true });

        // Retrieve orders matching active store_id or with null store_id to prevent any dropped orders
        query = query.or(`store_id.eq.${activeStoreId},store_id.is.null`);

        const { data, error } = await query;
        if (error) {
          console.error('Error fetching kitchen orders:', error);
          setFetchError(getFriendlyErrorMessage(error, 'Ralat memuatkan pesanan dapur.'));
        } else if (data) {
          // Delivery orders are ONLY sent to kitchen once verified and paid by cashier!
          ordersData = data.filter((o: any) => {
            if (o.type === 'delivery') {
              return (o.paid === true || o.payment_status === 'paid') && o.status === 'preparing';
            }
            return true;
          });
        }
      }

      if (ordersData) {
        // Also ensure RPC data filters unverified delivery orders
        const filteredList = (ordersData as any[]).filter((o: any) => {
          if (o.type === 'delivery') {
            return (o.paid === true || o.payment_status === 'paid') && o.status === 'preparing';
          }
          return true;
        });

        const newOrdersData = filteredList as unknown as Order[];
        const now = Date.now();
        let hasNewOrder = false;
        let hasUpdatedOrder = false;
        const newHighlights: Record<string, any> = {};
        const newItemHighlights: Record<string, number> = {};
        
        if (!isInitialLoad.current) {
          newOrdersData.forEach(newOrder => {
            const oldOrder = ordersRef.current.find(o => o.id === newOrder.id);
            
            if (!oldOrder) {
              newHighlights[newOrder.id] = { type: 'new', timestamp: now };
              hasNewOrder = true;
            } 
            else {
              // Check for modified items via ID map
              let isModified = false;
              if (newOrder.order_items.length !== oldOrder.order_items.length) {
                isModified = true;
              } else {
                const oldItemsMap = new Map(oldOrder.order_items.map((i: any) => [i.id, i]));
                for (const newItem of newOrder.order_items as any[]) {
                  const oldItem = oldItemsMap.get(newItem.id);
                  if (!oldItem || 
                      oldItem.quantity !== newItem.quantity || 
                      oldItem.notes !== newItem.notes) {
                    isModified = true;
                    newItemHighlights[newItem.id] = now;
                  }
                }
              }
              if (isModified) {
                newHighlights[newOrder.id] = { type: 'updated', timestamp: now };
                hasUpdatedOrder = true;
              }
            }
          });
        }

        const hasChanges = hasNewOrder || hasUpdatedOrder;

        if (hasChanges) {
          setHighlightedOrders(prev => ({ ...prev, ...newHighlights }));
          setHighlightedItems(prev => ({ ...prev, ...newItemHighlights }));
          
          // Trigger configured sound from Settings immediately
          const s = settingsRef.current;
          const choice = s?.sound_choice || 'kitchen_bell';
          const customUrl = s?.sound_file_url || null;
          if (choice === 'custom' && customUrl) {
            startLoopingAlertTrack('kitchen', customUrl).then((started) => {
              if (!started) playKitchenSound('kitchen_bell');
            });
          } else {
            playKitchenSound(choice);
          }
        }
        
        const hasContentChanged = JSON.stringify(newOrdersData) !== JSON.stringify(ordersRef.current);
        
        if (hasContentChanged || hasChanges) {
          ordersRef.current = newOrdersData;
          setOrders(newOrdersData);
        }
        
        isInitialLoad.current = false;
      }
    } catch (err: any) {
      console.error('Kitchen fetch fatal error:', err);
      setFetchError(getFriendlyErrorMessage(err, 'Ralat memuatkan pesanan dapur.'));
    } finally {
      setIsLoading(false);
    }
  }, [storeId]);

  useEffect(() => {
    fetchLookupData();
    fetchPrinterSettings();
    fetchActiveOrders();

    const handleBuzzerTrigger = (detail: any) => {
      if (!detail) return;
      const s = settingsRef.current;
      playKitchenSound(s?.sound_choice || 'kitchen_bell', s?.sound_file_url);
      toast.warning(`🛎️ Meja #${detail.table_number}: ${detail.message}`, { duration: 8000 });
      
      const alertObj = {
        id: `call_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        tableNumber: String(detail.table_number || '?'),
        message: detail.message || 'Panggilan Pelayan',
        timestamp: detail.timestamp || new Date().toISOString()
      };

      setActiveModalAlert(alertObj);

      setActiveWaiterCalls(prev => {
        // avoid duplicate alerts within 10 seconds
        const exists = prev.some(c => c.tableNumber === detail.table_number && (Date.now() - new Date(c.timestamp).getTime() < 10000));
        if (exists) return prev;
        return [alertObj, ...prev];
      });
    };

    const channelName = `kitchen_orders_${Date.now()}`;
    const channel = supabase.channel(channelName)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, (payload) => {
        console.log('Realtime event received: orders table', payload);
        const newRow = payload.new as any;
        // Don't ring kitchen bell if it's an unverified/unpaid delivery order!
        if (newRow?.type === 'delivery') {
          const isVerified = (newRow.paid === true || newRow.payment_status === 'paid') && newRow.status === 'preparing';
          if (!isVerified) {
            return;
          }
        }
        fetchActiveOrders(true);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'order_items' }, (payload) => {
        console.log('Realtime event received: order_items table', payload);
        fetchActiveOrders(true);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'printer_settings' }, () => {
        fetchPrinterSettings();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'stores' }, () => {
        fetchPrinterSettings();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'landing_page_config' }, () => {
        fetchPrinterSettings();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tables' }, (payload) => {
        const newRow = payload.new as any;
        if (newRow?.status && typeof newRow.status === 'string' && newRow.status.startsWith('BUZZER:')) {
          try {
            const rawJson = newRow.status.slice('BUZZER:'.length);
            const parsed = JSON.parse(rawJson);
            handleBuzzerTrigger(parsed);
          } catch (e) {
            console.warn('Error parsing BUZZER status in kitchen:', e);
          }
        }
      })
      .subscribe((status, err) => {
        console.log('📡 Kitchen Realtime Status:', status, err);
      });

    // Table Service Buzzer Channel for Kitchen Display
    const buzzerChannel = supabase.channel('kitchen_table_buzzer')
      .on('broadcast', { event: 'call_waiter' }, (payload: any) => {
        handleBuzzerTrigger(payload?.payload);
      })
      .subscribe();

    const warungBuzzerChannel = supabase.channel('warung_table_buzzer')
      .on('broadcast', { event: 'call_waiter' }, (payload: any) => {
        handleBuzzerTrigger(payload?.payload);
      })
      .subscribe();

    const handleLocalKitchenBuzzer = (e: any) => {
      handleBuzzerTrigger(e?.detail);
    };
    window.addEventListener('warung_call_waiter_alert', handleLocalKitchenBuzzer);

    // Instant Customer Order Broadcast Channel for Zero-Delay Notification
    const broadcastChannel = supabase.channel('kitchen_realtime_broadcast')
      .on('broadcast', { event: 'new_order_placed' }, (msg) => {
        console.log('Instant Kitchen broadcast received: new order placed!', msg);
        fetchActiveOrders(true);
        const s = settingsRef.current;
        playKitchenSound(s?.sound_choice || 'kitchen_bell', s?.sound_file_url);
        toast.info('🔔 Pesanan Baru Diterima Dari Meja!', { duration: 4000 });
      })
      .subscribe();

    // 4-second high-reliability background synchronization
    const intervalId = setInterval(() => {
      fetchActiveOrders(true);
    }, 4000);

    return () => {
      supabase.removeChannel(channel);
      supabase.removeChannel(buzzerChannel);
      supabase.removeChannel(warungBuzzerChannel);
      supabase.removeChannel(broadcastChannel);
      window.removeEventListener('warung_call_waiter_alert', handleLocalKitchenBuzzer);
      clearInterval(intervalId);
    };
  }, [fetchPrinterSettings, fetchActiveOrders, fetchLookupData]);


  const advanceStatus = useCallback(async (orderId: string, currentStatus: OrderStatus) => {
    let nextStatus: OrderStatus;
    if (currentStatus === 'pending') {
      nextStatus = 'preparing';
    } else if (currentStatus === 'preparing') {
      nextStatus = 'ready';
    } else {
      return; 
    }

    // Also clear any active highlight & stop alert audio when chef starts/advances this order
    setHighlightedOrders(prev => {
      if (!prev[orderId]) return prev;
      const next = { ...prev };
      delete next[orderId];
      if (Object.keys(next).length === 0) {
        stopAllAlertAudio();
      }
      return next;
    });

    const startedAtIso = nextStatus === 'preparing' ? new Date().toISOString() : undefined;
    if (nextStatus === 'preparing' && startedAtIso) {
      saveCookingStartTime(orderId, startedAtIso);
    }

    // Optimistically update UI to prevent flicker and layout shifts
    setOrders(prevOrders => {
      const newOrders = prevOrders.map(order => 
        order.id === orderId
          ? { ...order, status: nextStatus, ...(startedAtIso ? { started_at: startedAtIso } : {}) }
          : order
      );
      ordersRef.current = newOrders;
      return newOrders;
    });

    // When food status reaches 'ready', play the chime/bell: MAKANAN SIAP DIHIDANG (Ready to Serve)
    if (nextStatus === 'ready') {
      const s = settingsRef.current;
      playKitchenSound(s?.sound_choice || 'kitchen_bell', s?.sound_file_url);
      toast.success('🛎️ Makanan Siap Dihidang! Loceng dibunyikan untuk pelayan & pelanggan.', { duration: 5000 });
    }

    let updateSuccess = false;
    try {
      const { data: rpcRes, error: rpcErr } = await supabase.rpc('update_kitchen_order_status', {
        p_order_id: orderId,
        p_status: nextStatus
      });
      if (!rpcErr && (rpcRes as any)?.success) {
        updateSuccess = true;
      }
    } catch (rpcCatch) {
      console.warn('update_kitchen_order_status fallback to direct table update:', rpcCatch);
    }

    if (!updateSuccess) {
      const payload: any = { status: nextStatus };
      if (nextStatus === 'ready') payload.ready_at = new Date().toISOString();
      if (nextStatus === ('completed' as any)) payload.completed_at = new Date().toISOString();

      const { error } = await supabase
        .from('orders')
        .update(payload)
        .eq('id', orderId);

      if (error) {
        console.error('Error updating status:', error);
        toast.error(getFriendlyErrorMessage(error, 'Gagal mengemas kini status pesanan.'));
        // Revert optimistic update by fully fetching
        fetchActiveOrders(true);
      }
    }
  }, [fetchActiveOrders]);

  if (isLoading) {
    return (
      <div className="p-4 md:p-8 min-h-screen bg-[#e6ebf0]">
        <div className="max-w-7xl mx-auto space-y-6">
          <div className="bg-white border border-slate-200/90 p-6 rounded-3xl flex flex-col md:flex-row justify-between gap-4">
            <div className="space-y-2">
              <Skeleton className="h-8 w-72 rounded-xl" />
              <Skeleton className="h-4 w-96 max-w-full rounded-lg" />
            </div>
            <div className="flex gap-2">
              <Skeleton className="h-9 w-36 rounded-xl" />
              <Skeleton className="h-9 w-28 rounded-xl" />
            </div>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 portrait:grid-cols-1 gap-6">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="bg-white border border-slate-200/90 p-5 rounded-2xl space-y-4">
                <div className="flex justify-between items-start">
                  <div className="space-y-2">
                    <Skeleton className="h-4 w-20 rounded-full" />
                    <Skeleton className="h-6 w-36 rounded-lg" />
                  </div>
                  <Skeleton className="h-6 w-20 rounded-lg" />
                </div>
                <Skeleton className="h-10 w-full rounded-xl" />
                <div className="space-y-2">
                  <Skeleton className="h-14 w-full rounded-xl" />
                  <Skeleton className="h-14 w-full rounded-xl" />
                </div>
                <Skeleton className="h-10 w-full rounded-xl" />
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  const badgeColors = printerSettings?.badge_colors || {
    dineIn: '#3B82F6',
    takeaway: '#F97316',
    delivery: '#0EA5E9',
    specialRequests: '#EC4899'
  };

  const deliveryServiceColors: Record<string, string> = {
    'jnj': '#22C55E',
    'grabfood': '#EF4444',
    'shopeefood': '#FBBF24',
    'custom': '#6B7280'
  };
  
  const deliveryServiceNames: Record<string, string> = {
    'jnj': 'J&J Delivery',
    'grabfood': 'GrabFood',
    'shopeefood': 'ShopeeFood',
    'custom': 'Custom Delivery'
  };

  return (
    <div className="p-4 md:p-8 font-sans min-h-screen bg-[#e6ebf0] text-slate-900">
      <div className="max-w-7xl mx-auto space-y-6">

      {/* KITCHEN HEADER CARD */}
      <div className="bg-white border border-slate-200/90 p-6 rounded-3xl shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-black text-slate-900 flex items-center gap-3">
            <span>👨‍🍳</span>
            <span>Paparan Dapur (Kitchen Display)</span>
            <span className="text-xs px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300 flex items-center gap-1 font-mono font-bold">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-ping inline-block" />
              LIVE REALTIME
            </span>
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Pesanan aktif masuk secara automatik. Skrin akan berbunyi dan berkelip merah jika ada pesanan diubah.
          </p>
        </div>

        <div className="flex items-center gap-3 flex-wrap">
          {isAlertSoundPlaying && (
            <button
              type="button"
              onClick={() => {
                setHighlightedOrders({});
                stopAllAlertAudio();
              }}
              className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white border border-rose-700 rounded-xl text-xs font-black transition-all flex items-center gap-2 shadow-md animate-pulse cursor-pointer active:scale-95"
              title="Hentikan semua bunyi alert dapur serta-merta"
            >
              <span>🔇</span>
              <span>HENTIKAN BUNYI</span>
            </button>
          )}

          {!isAudioUnlocked ? (
            <button
              onClick={async () => {
                const unlocked = await unlockAudio();
                const s = settingsRef.current;
                const choice = s?.sound_choice || 'kitchen_bell';
                const customUrl = s?.sound_file_url || null;
                if (choice === 'custom' && customUrl) {
                  primeAlertTracks([customUrl]);
                  await playAlertPreview(customUrl, 6000);
                } else {
                  await playKitchenSound(choice);
                }
                setIsAudioUnlocked(unlocked);
              }}
              className="px-4 py-2 bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-white font-bold rounded-xl text-xs flex items-center gap-2 shadow-md animate-pulse cursor-pointer active:scale-95 transition-all"
              title="Klik sekali untuk menghidupkan audio penggera dapur di pelayar ini"
            >
              <span>🔊</span>
              <span>KLIK UNTUK HIDUPKAN BUNYI</span>
            </button>
          ) : (
            <button
              onClick={async () => {
                await unlockAudio();
                const s = settingsRef.current;
                const choice = s?.sound_choice || 'kitchen_bell';
                const customUrl = s?.sound_file_url || null;
                if (choice === 'custom' && customUrl) {
                  await playAlertPreview(customUrl, 6000);
                } else {
                  await playKitchenSound(choice);
                }
              }}
              className="px-3.5 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 rounded-xl text-xs font-bold transition-all flex items-center gap-2 shadow-xs cursor-pointer active:scale-95"
              title="Bunyi Dapur Aktif! Klik untuk uji bunyi penggera yang dipilih dalam Tetapan."
            >
              <span>🔔</span>
              <span>Bunyi Aktif (Uji Alert)</span>
            </button>
          )}

          {/* FULLSCREEN TOGGLE */}
          <button
            type="button"
            onClick={toggleFullscreen}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shadow-xs cursor-pointer active:scale-95 border ${
              isFullscreen
                ? 'bg-orange-50 text-orange-800 border-orange-300 hover:bg-orange-100'
                : 'bg-slate-900 text-white border-slate-800 hover:bg-slate-800'
            }`}
            title={isFullscreen ? 'Keluar Skrin Penuh' : 'Buka Paparan Skrin Penuh (Kitchen Display)'}
          >
            {isFullscreen ? (
              <>
                <Minimize className="w-3.5 h-3.5 text-orange-600" />
                <span className="font-mono hidden sm:inline">Keluar Skrin Penuh</span>
              </>
            ) : (
              <>
                <Maximize className="w-3.5 h-3.5 text-orange-400" />
                <span className="font-mono hidden sm:inline">Skrin Penuh</span>
              </>
            )}
          </button>

          <button
            onClick={() => {
              fetchActiveOrders();
              fetchLookupData();
            }}
            className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 rounded-xl text-xs font-bold transition-all flex items-center gap-2 shadow-xs active:scale-95 cursor-pointer"
          >
            <span>🔄</span>
            <span>Muat Semula (Refresh)</span>
          </button>
        </div>
      </div>

      {/* ACTIVE WAITER CALLS BANNER (PANGGIL PELAYAN MEJA) */}
      {activeWaiterCalls.length > 0 && (
        <div className="space-y-2">
          {activeWaiterCalls.map((call) => (
            <div 
              key={call.id}
              className="p-4 rounded-2xl bg-amber-500 text-white shadow-lg flex items-center justify-between gap-4 animate-bounce"
            >
              <div className="flex items-center gap-3">
                <span className="text-3xl">🛎️</span>
                <div>
                  <h3 className="font-black text-base text-white tracking-wide">
                    PANGGILAN DARI MEJA #{call.tableNumber}
                  </h3>
                  <p className="text-xs text-amber-100 font-medium">
                    Tujuan: <span className="font-bold underline text-white">{call.message}</span>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => dismissWaiterCall(call.id)}
                className="px-4 py-2 bg-white text-amber-900 hover:bg-amber-100 font-black text-xs rounded-xl shadow-xs transition-all cursor-pointer active:scale-95"
              >
                ✓ Selesai / Tutup
              </button>
            </div>
          ))}
        </div>
      )}

      {/* ERROR BANNER IF OCCURRED */}
      {fetchError && (
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-300 text-rose-800 flex items-center justify-between gap-3 shadow-xs">
          <div>
            <p className="font-bold text-sm">⚠️ Ralat Mendapatkan Pesanan:</p>
            <p className="text-xs opacity-90 font-mono mt-0.5">{fetchError}</p>
          </div>
          <button
            onClick={() => fetchActiveOrders()}
            className="px-3 py-1.5 bg-rose-600 hover:bg-rose-500 text-white rounded-lg text-xs font-bold"
          >
            Cuba Semula
          </button>
        </div>
      )}
      
      {orders.length === 0 ? (
        <div className="py-24 text-center border-2 border-dashed border-slate-300 rounded-3xl bg-white shadow-xs my-4">
          <p className="text-4xl mb-3">🍳</p>
          <h3 className="text-lg font-bold text-slate-900 mb-1">Tiada Pesanan Aktif Buat Masa Ini</h3>
          <p className="text-xs text-slate-500 max-w-sm mx-auto">
            Sistem sedia menerima pesanan. Sebarang pesanan baru dari kaunter atau penghantaran akan muncul secara automatik di sini.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 portrait:grid-cols-1 gap-6">
          {orders.map((order) => (
            <OrderCard
              key={order.id}
              order={order}
              highlight={highlightedOrders[order.id]}
              highlightedItems={highlightedItems}
              badgeColors={badgeColors}
              deliveryServiceColors={deliveryServiceColors}
              deliveryServiceNames={deliveryServiceNames}
              tablesMap={tablesMap}
              menuMap={menuMap}
              onAcknowledge={acknowledgeOrder}
              onAdvanceStatus={advanceStatus}
            />
          ))}
        </div>
      )}

      {/* Kitchen Stats Footer */}
      <div className="mt-8 pt-4 border-t border-slate-200">
        <KitchenStats activeOrders={orders} />
      </div>
      </div>

      {/* PROMINENT HIGH-IMPACT TABLE WAITER CALL ALERT MODAL FOR KITCHEN */}
      <Dialog 
        open={!!activeModalAlert} 
        onOpenChange={(open) => {
          if (!open) setActiveModalAlert(null);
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
                🔔 PANGGILAN PELAYAN MEJA
              </span>
              <h2 className="text-3xl sm:text-4xl font-black text-slate-900 tracking-tight">
                MEJA #{activeModalAlert?.tableNumber}
              </h2>
              <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-slate-900 font-bold text-base sm:text-lg">
                "{activeModalAlert?.message}"
              </div>
              <p className="text-xs text-slate-400 font-mono">
                Masa: {activeModalAlert?.timestamp ? new Date(activeModalAlert.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : ''}
              </p>
            </div>

            <div className="w-full pt-2 flex flex-col gap-2">
              <Button
                type="button"
                onClick={() => {
                  const s = settingsRef.current;
                  playKitchenSound(s?.sound_choice || 'kitchen_bell', s?.sound_file_url);
                  setActiveModalAlert(null);
                }}
                className="w-full bg-amber-500 hover:bg-amber-600 active:scale-95 text-white font-black py-4 rounded-2xl text-base shadow-lg shadow-amber-500/30 transition-all cursor-pointer"
              >
                ✓ SAHKAN PANGGILAN (SELESAI)
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

const KitchenStats = ({ activeOrders }: { activeOrders: Order[] }) => {
  const [stats, setStats] = useState({ avg: 0, fast: 0, slow: 0, count: 0 });

  useEffect(() => {
    const fetchTodayStats = async () => {
      const today = new Date();
      today.setHours(0,0,0,0);
      
      const { data } = await supabase
        .from('orders')
        .select('created_at, ready_at, status')
        .gte('created_at', today.toISOString())
        .not('ready_at', 'is', null);

      if (data && data.length > 0) {
        let total = 0;
        let fast = Infinity;
        let slow = 0;
        
        data.forEach(order => {
          if (order.ready_at) {
            const diff = (new Date(order.ready_at).getTime() - new Date(order.created_at).getTime()) / 60000;
            total += diff;
            if (diff < fast) fast = diff;
            if (diff > slow) slow = diff;
          }
        });
        
        setStats({
          avg: total / data.length,
          fast: fast === Infinity ? 0 : fast,
          slow,
          count: data.length
        });
      }
    };
    
    fetchTodayStats();
    
    // Subscribe to realtime orders that become 'ready' to update stats without polling
    const statsChannel = supabase.channel('kitchen_stats')
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'orders', filter: 'status=eq.ready' }, () => {
        fetchTodayStats();
      })
      .subscribe();

    return () => {
      supabase.removeChannel(statsChannel);
    };
  }, []); // Run on mount only

  const readyCount = activeOrders.filter(o => o.status === 'ready').length;

  return (
    <div className="flex flex-wrap gap-4 text-xs font-mono justify-center">
      <div className="bg-white px-3.5 py-2.5 rounded-xl border border-slate-200 shadow-xs">
        <span className="text-slate-500">Currently Ready:</span> <span className="text-slate-900 font-bold ml-1">{readyCount}</span>
      </div>
      <div className="bg-white px-3.5 py-2.5 rounded-xl border border-slate-200 shadow-xs">
        <span className="text-slate-500">Today's Avg Prep:</span> <span className="text-slate-900 font-bold ml-1">{stats.avg.toFixed(1)}m</span>
      </div>
      <div className="bg-white px-3.5 py-2.5 rounded-xl border border-slate-200 shadow-xs">
        <span className="text-slate-500">Fastest:</span> <span className="text-emerald-700 font-bold ml-1">{stats.fast.toFixed(1)}m</span>
      </div>
      <div className="bg-white px-3.5 py-2.5 rounded-xl border border-slate-200 shadow-xs">
        <span className="text-slate-500">Slowest:</span> <span className="text-rose-700 font-bold ml-1">{stats.slow.toFixed(1)}m</span>
      </div>
      <div className="bg-white px-3.5 py-2.5 rounded-xl border border-slate-200 shadow-xs">
        <span className="text-slate-500">Total Prepped:</span> <span className="text-slate-900 font-bold ml-1">{stats.count}</span>
      </div>
    </div>
  );
};
