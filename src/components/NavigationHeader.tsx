import React, { useState, useEffect } from 'react';
import { Link, useLocation } from '@tanstack/react-router';
import { getNavOrderConfig, NavItemConfig } from '@/lib/addons-config';
import { SlidersHorizontal, LogOut, UserCheck, Menu, X } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { clearStaffPinSession } from '@/lib/auth-state';
import { NavCustomizerModal } from './NavCustomizerModal';
import { NAV_LABELS, useAppLang } from '@/lib/i18n';
import { 
  getActiveStaffUser, 
  setActiveStaffUser, 
  isPageAllowedForUser, 
  StaffUser 
} from '@/lib/staff-access-config';

export function NavigationHeader() {
  const location = useLocation();
  const [navItems, setNavItems] = useState<NavItemConfig[]>(getNavOrderConfig());
  const [activeStaff, setActiveStaff] = useState<StaffUser | null>(getActiveStaffUser());
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [lang, setLang] = useAppLang();

  useEffect(() => {
    setIsMobileMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const handleNavUpdate = () => setNavItems(getNavOrderConfig());
    const handleStaffUpdate = () => {
      setActiveStaff(getActiveStaffUser());
      setNavItems(getNavOrderConfig());
    };

    window.addEventListener('warung_nav_order_updated', handleNavUpdate);
    window.addEventListener('warung_staff_permissions_updated', handleStaffUpdate);
    window.addEventListener('warung_active_staff_updated', handleStaffUpdate);

    return () => {
      window.removeEventListener('warung_nav_order_updated', handleNavUpdate);
      window.removeEventListener('warung_staff_permissions_updated', handleStaffUpdate);
      window.removeEventListener('warung_active_staff_updated', handleStaffUpdate);
    };
  }, []);

  // Hide navigation on auth, customer digital menu, userlogin, and rider portal pages
  if (
    location.pathname.startsWith('/auth') || 
    location.pathname.startsWith('/userlogin') || 
    location.pathname.startsWith('/authrider') || 
    location.pathname.startsWith('/t/') || 
    location.pathname.startsWith('/rider')
  ) {
    return null;
  }

  // Filter visible items: must be visible AND allowed for the active staff/role
  const visibleItems = navItems.filter(item => {
    if (!item.visible) return false;
    return isPageAllowedForUser(item.path, activeStaff?.role || 'admin', activeStaff);
  });

  const isSettingsPage = location.pathname.startsWith('/settings');

  return (
    <>
      <header className="sticky top-0 z-50 bg-white/95 backdrop-blur-md border-b border-slate-200/90 text-slate-900 shadow-xs shrink-0">
        <div className="max-w-7xl mx-auto px-2 sm:px-4 py-1.5 md:py-2 flex items-center justify-between gap-1.5 sm:gap-3">
          
          {/* BRANDING: LOGO ONLY */}
          <Link 
            to={activeStaff?.role === 'chef' ? '/kitchen' : '/counter'} 
            className="flex items-center shrink-0 pr-2 sm:pr-3 border-r border-slate-200/90 hover:opacity-90 active:scale-95 transition-all"
            title="Warung J&J POS"
          >
            <img src="/logo.png" alt="Warung J&J Logo" className="w-8 h-8 sm:w-9 sm:h-9 rounded-full object-cover border-2 border-orange-500 shadow-xs shrink-0" />
          </Link>

          {/* MOBILE HAMBURGER TRIGGER (< md) */}
          <div className="flex-1 min-w-0 flex md:hidden items-center gap-2">
            <button
              type="button"
              onClick={() => setIsMobileMenuOpen(prev => !prev)}
              className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-orange-500 text-white text-xs font-black shadow-xs active:scale-95 transition-all cursor-pointer"
              aria-label="Toggle Menu"
            >
              {isMobileMenuOpen ? <X className="w-4 h-4 shrink-0" /> : <Menu className="w-4 h-4 shrink-0" />}
              <span className="truncate max-w-[130px]">
                {(() => {
                  const curr = visibleItems.find(i => i.path === location.pathname);
                  return curr ? `${curr.emoji} ${NAV_LABELS[curr.path]?.[lang] || curr.label}` : 'Menu';
                })()}
              </span>
            </button>
          </div>

          {/* DESKTOP/TABLET TOP NAVIGATION LINKS (>= md) */}
          <nav className="hidden md:flex flex-1 min-w-0 items-center gap-1.5 overflow-x-auto scrollbar-none py-0.5">
            {visibleItems.map((item) => {
              const isActive = location.pathname === item.path;

              return (
                <Link
                  key={item.path}
                  to={item.path}
                  className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-sm font-bold transition-all duration-150 whitespace-nowrap active:scale-95 touch-manipulation shrink-0 ${
                    isActive
                      ? 'bg-orange-500 text-white shadow-xs ring-1 ring-orange-400 font-black'
                      : 'text-slate-600 hover:bg-orange-50 hover:text-orange-600'
                  }`}
                >
                  <span className="text-base leading-none">{item.emoji}</span>
                  <span>{NAV_LABELS[item.path]?.[lang] || item.label}</span>
                </Link>
              );
            })}
          </nav>

          {/* RIGHT ACTIONS: ALWAYS ANCHORED & NEVER PUSHED OFF-SCREEN */}
          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0 pl-1.5 border-l border-slate-200/90">
            <button
              type="button"
              onClick={() => setLang(lang === 'ms' ? 'en' : 'ms')}
              title={lang === 'ms' ? 'Switch to English' : 'Tukar ke Bahasa Melayu'}
              className="px-2 py-1.5 rounded-xl text-[11px] font-black bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 transition-all shrink-0 cursor-pointer"
            >
              {lang === 'ms' ? '🇲🇾 BM' : '🇬🇧 EN'}
            </button>
            {/* ACTIVE STAFF BADGE */}
            {activeStaff && (
              <div 
                title={`Staf Semasa: ${activeStaff.name} (${activeStaff.role.toUpperCase()})`}
                className="hidden sm:flex items-center gap-1 px-2 py-1 rounded-xl text-[11px] font-black border bg-slate-50 border-slate-200 text-slate-700 shrink-0"
              >
                <UserCheck className="w-3.5 h-3.5 text-orange-500 shrink-0" />
                <span className="truncate max-w-[100px]">{activeStaff.name.split(' ')[0]}</span>
              </div>
            )}

            {/* REARRANGE BUTTON — ONLY VISIBLE ON SETTINGS PAGE */}
            {isSettingsPage && (
              <button
                onClick={() => setIsModalOpen(true)}
                title="Susun Semula Bar Navigasi"
                className="flex items-center gap-1.5 px-2.5 py-1.5 sm:py-2 rounded-xl text-xs font-bold text-amber-800 hover:bg-amber-100 hover:text-amber-900 border border-amber-200 bg-amber-50 transition-all shrink-0 shadow-xs active:scale-95"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-600" />
                <span className="hidden lg:inline font-mono">Reorder</span>
              </button>
            )}

            {/* STAFF LOGOUT BUTTON */}
            <button
              onClick={async () => {
                try {
                  setActiveStaffUser(null);
                  clearStaffPinSession();
                } catch {}
                await supabase.auth.signOut();
                window.location.href = '/auth';
              }}
              title="Log Keluar Kakitangan"
              className="flex items-center gap-1.5 px-2.5 py-1.5 sm:py-2 rounded-xl text-xs font-bold text-rose-700 hover:bg-rose-100 hover:text-rose-800 border border-rose-200 bg-rose-50 transition-all shrink-0 shadow-xs active:scale-95"
            >
              <LogOut className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-rose-600" />
              <span className="hidden sm:inline font-mono">Keluar</span>
            </button>
          </div>
        </div>
      </header>

      {/* MOBILE SCROLLABLE HAMBURGER DROPDOWN */}
      {isMobileMenuOpen && (
        <div className="md:hidden fixed inset-x-0 top-[52px] z-50 bg-white/98 backdrop-blur-md border-b border-slate-200 shadow-2xl max-h-[72dvh] overflow-y-auto p-3 space-y-1.5">
          {visibleItems.map((item) => {
            const isActive = location.pathname === item.path;
            return (
              <Link
                key={item.path}
                to={item.path}
                onClick={() => setIsMobileMenuOpen(false)}
                className={`flex items-center gap-3 px-4 py-3 rounded-2xl text-sm font-bold transition-all ${
                  isActive
                    ? 'bg-orange-500 text-white font-black shadow-xs'
                    : 'bg-slate-50 text-slate-800 hover:bg-orange-50 hover:text-orange-700'
                }`}
              >
                <span className="text-lg leading-none">{item.emoji}</span>
                <span>{NAV_LABELS[item.path]?.[lang] || item.label}</span>
              </Link>
            );
          })}
        </div>
      )}

      {/* DRAG & DROP CUSTOMIZER MODAL */}
      <NavCustomizerModal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} />
    </>
  );
}
