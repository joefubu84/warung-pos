import { createFileRoute, Link } from "@tanstack/react-router";
import { useState, useEffect, useMemo } from "react";
import { supabase } from "@/integrations/supabase/client";
import { getDishBadgesMap } from "@/lib/addons-config";
import { getActiveMalaysiaSeason } from "@/lib/malaysia-seasons";
import { MalaysiaSeasonalOverlay, SeasonalGreetingBanner } from "@/components/MalaysiaSeasonalOverlay";
import { motion } from "framer-motion";
import { 
  UtensilsCrossed, 
  ArrowRight,
  Clock,
  MapPin,
  Phone,
  Flame,
  Star,
  ChefHat,
  Leaf,
  Bike,
  QrCode,
  ShoppingBag,
  Image as ImageIcon,
  Search,
  Store
} from "lucide-react";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/")({
  component: LandingPage,
});

const container = {
  hidden: { opacity: 0 },
  show: {
    opacity: 1,
    transition: { staggerChildren: 0.12 }
  }
};

const item: any = {
  hidden: { y: 20, opacity: 0 },
  show: { 
    y: 0, 
    opacity: 1, 
    transition: { duration: 0.4, ease: "easeOut" } 
  }
};

function LandingPage() {
  const [featuredItems, setFeaturedItems] = useState<any[]>([]);
  const [allMenuItems, setAllMenuItems] = useState<any[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string>("Semua");
  const [menuSearch, setMenuSearch] = useState<string>("");
  const [badgesMap, setBadgesMap] = useState<Record<string, any>>({});
  const [homepageSettings, setHomepageSettings] = useState<any>(null);
  const [storeInfo, setStoreInfo] = useState<any>(null);
  const [allMenuImages, setAllMenuImages] = useState<Record<string, string>>({});

  useEffect(() => {
    const fetchFeatured = async () => {
      // Fetch data from landing_page_config with stores.settings fallback
      let configData: any = null;
      try {
        const { data: tableData, error: tableErr } = await supabase
          .from("landing_page_config")
          .select("*")
          .limit(1)
          .maybeSingle();
        if (!tableErr && tableData) {
          const fromConfig = (tableData.config as any)?.landing_page || (tableData.config as any)?.landing_page_config;
          if (fromConfig) {
            configData = fromConfig;
          } else if (tableData.hero_section) {
            configData = tableData;
          }
        }
      } catch (e) {}

      if (!configData) {
        try {
          const { data: storeData } = await supabase
            .from("stores")
            .select("settings")
            .limit(1)
            .maybeSingle();
          if ((storeData?.settings as any)?.landing_page_config) {
            configData = (storeData?.settings as any).landing_page_config;
          }
        } catch (e) {}
      }

      if (!configData) {
        try {
          const cached = localStorage.getItem('warung_landing_page_config');
          if (cached) configData = JSON.parse(cached);
        } catch (e) {}
      }

      if (configData) {
        setHomepageSettings(configData);
      }

      // Fetch Featured Items / Popular Dishes
      try {
        let itemsQuery = supabase
          .from("menu_items")
          .select("*")
          .eq("is_available", true);

        if (configData?.popular_dishes && Array.isArray(configData.popular_dishes) && configData.popular_dishes.length > 0) {
          itemsQuery = itemsQuery.in("id", configData.popular_dishes);
        } else {
          itemsQuery = itemsQuery
            .not("image_url", "is", null)
            .neq("image_url", "")
            .order("name")
            .limit(6);
        }

        const { data } = await itemsQuery;
        if (data && data.length > 0) {
          setFeaturedItems(data);
          setBadgesMap(getDishBadgesMap());
        } else {
          const { data: fallbackData } = await supabase
            .from("menu_items")
            .select("*")
            .eq("is_available", true)
            .not("image_url", "is", null)
            .neq("image_url", "")
            .order("name")
            .limit(6);
          if (fallbackData) {
            setFeaturedItems(fallbackData);
            setBadgesMap(getDishBadgesMap());
          }
        }
      } catch (e) {}

      // Fetch all menu items for live read-only catalog + image_urls map
      const { data: allMenuData } = await supabase
        .from("menu_items")
        .select("*")
        .order("category", { ascending: true })
        .order("name", { ascending: true });
      
      if (allMenuData) {
        setAllMenuItems(allMenuData);
        const imageMap: Record<string, string> = {};
        allMenuData.forEach(menuItem => {
          if (menuItem.image_url) {
            imageMap[menuItem.id] = menuItem.image_url;
          }
        });
        setAllMenuImages(imageMap);
      }
    };

    fetchFeatured();

    // Realtime subscription for instant homepage & live menu availability updates
    const channel = supabase
      .channel('homepage_landing_page_changes')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'landing_page_config' }, payload => {
        const newRow = payload.new as any;
        const fromConfig = (newRow?.config as any)?.landing_page || (newRow?.config as any)?.landing_page_config;
        if (fromConfig) {
          setHomepageSettings(fromConfig);
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'menu_items' }, () => {
        fetchFeatured();
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  // Delivery & QR Meja belum dibuka lagi — paksa mod kaunter sahaja di halaman utama
  const isDeliveryActive = false;

  // Auto-detect Malaysian & Sabah festive season (Krismas, CNY, Raya, Kaamatan, Merdeka, Deepavali, Tahun Baru)
  const activeSeason = useMemo(() => getActiveMalaysiaSeason(), []);
  const isSeasonalAnimationEnabled = homepageSettings?.hero_section?.seasonal_animation_enabled !== false;

  const getCategorySortPriority = (category: string) => {
    const c = String(category || "").toLowerCase().trim();
    if (
      c.includes("add-on") ||
      c.includes("addon") ||
      c.includes("sampingan") ||
      c.includes("tambahan") ||
      c.includes("extra") ||
      c.includes("side")
    ) {
      return 3; // Menu sampingan / add-ons sentiasa di akhir
    }
    if (c.includes("minuman") || c.includes("drink") || c.includes("air") || c.includes("dessert")) {
      return 2;
    }
    if (
      c.includes("utama") ||
      c.includes("main") ||
      c.includes("set") ||
      c.includes("signature") ||
      c.includes("nasi") ||
      c.includes("ayam") ||
      c.includes("ikan") ||
      c.includes("sup") ||
      c.includes("mee")
    ) {
      return 0; // Menu utama sentiasa di hadapan
    }
    return 1;
  };

  const menuCategories = [
    "Semua",
    ...Array.from(
      new Set(
        allMenuItems
          .map((m) => (m.category ? String(m.category).trim() : ""))
          .filter(Boolean)
      )
    ).sort((a, b) => {
      const pa = getCategorySortPriority(a);
      const pb = getCategorySortPriority(b);
      if (pa !== pb) return pa - pb;
      return a.localeCompare(b);
    }),
  ];

  const filteredMenuItems = allMenuItems
    .filter((m) => {
      const matchesCat =
        selectedCategory === "Semua" ||
        String(m.category || "").trim() === selectedCategory;
      const q = menuSearch.trim().toLowerCase();
      const matchesSearch =
        !q ||
        String(m.name || "").toLowerCase().includes(q) ||
        String(m.description || "").toLowerCase().includes(q) ||
        String(m.category || "").toLowerCase().includes(q);
      return matchesCat && matchesSearch;
    })
    .sort((a, b) => {
      const pa = getCategorySortPriority(a.category || "");
      const pb = getCategorySortPriority(b.category || "");
      if (pa !== pb) return pa - pb;

      const aSoldOut = a.is_available === false || (a.stock_count !== null && a.stock_count !== undefined && Number(a.stock_count) <= 0);
      const bSoldOut = b.is_available === false || (b.stock_count !== null && b.stock_count !== undefined && Number(b.stock_count) <= 0);
      if (aSoldOut !== bSoldOut) return aSoldOut ? 1 : -1;

      const aHasImg = Boolean(a.image_url);
      const bHasImg = Boolean(b.image_url);
      if (aHasImg !== bHasImg) return aHasImg ? -1 : 1;

      return String(a.name || "").localeCompare(String(b.name || ""));
    });

  return (
    <div className="min-h-screen bg-[#f8fafc] text-slate-900 selection:bg-orange-500/20 selection:text-orange-950 overflow-x-hidden font-sans">
      {activeSeason && isSeasonalAnimationEnabled && <MalaysiaSeasonalOverlay season={activeSeason} />}
      
      {/* Navigation (Floating Island) */}
      <div className="fixed top-5 w-full z-50 px-4 pointer-events-none flex justify-center">
        <motion.nav 
          initial={{ y: -40, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ duration: 0.4, ease: "easeOut" }}
          className="pointer-events-auto flex items-center justify-between gap-4 md:gap-8 px-3 py-2 rounded-full bg-white/90 backdrop-blur-xl border border-slate-200 shadow-sm"
        >
          {/* Brand */}
          <Link to="/" className="flex items-center gap-2.5 pl-2 pr-1">
            <div className="w-9 h-9 rounded-full flex items-center justify-center overflow-hidden border border-orange-200 shadow-inner shrink-0">
              <img src="/logo.png" alt="Warung J&J Logo" className="w-full h-full object-cover" />
            </div>
            <div className="hidden sm:block text-left">
              <span className="text-[15px] font-bold text-slate-900 block leading-none font-heading">Warung J&J</span>
              <span className="text-[10px] text-orange-600 font-bold">Penampang, Sabah</span>
            </div>
          </Link>
          
          {/* Links Box */}
          <div className="hidden md:flex items-center gap-1 bg-slate-100 p-1 rounded-full border border-slate-200">
            <a href="#menu" className="px-4 py-1.5 rounded-full text-xs font-bold text-slate-600 hover:text-slate-900 hover:bg-white transition-all">Menu</a>
            <a href="#keistimewaan" className="px-4 py-1.5 rounded-full text-xs font-bold text-slate-600 hover:text-slate-900 hover:bg-white transition-all">Keistimewaan</a>
            <a href="#location" className="px-4 py-1.5 rounded-full text-xs font-bold text-slate-600 hover:text-slate-900 hover:bg-white transition-all">Lokasi & Waktu</a>
          </div>

          {/* CTAs */}
          <div className="flex items-center gap-2 pr-1">
            <a href="#menu">
              <Button className="rounded-full px-5 h-9 bg-orange-500 hover:bg-orange-600 text-white font-bold text-xs tracking-tight transition-all shadow-sm flex items-center gap-1.5 font-heading">
                <UtensilsCrossed className="w-3.5 h-3.5" />
                <span>Lihat Menu</span>
              </Button>
            </a>
          </div>
        </motion.nav>
      </div>

      {/* Hero Section */}
      <section className="relative pt-32 pb-16 md:pt-44 md:pb-28 px-6">
        <div className="absolute inset-0 bg-[#f8fafc] -z-10" />
        
        <div className="max-w-7xl mx-auto flex flex-col-reverse lg:flex-row items-center gap-10 lg:gap-16">
          
          {/* Text Content */}
          <motion.div 
            variants={container}
            initial="hidden"
            animate="show"
            className="flex-1 space-y-6 text-center lg:text-left z-10"
          >
            {/* Service & Smart Malaysia Seasonal Badges */}
            <motion.div variants={item} className="flex flex-wrap items-center justify-center lg:justify-start gap-2">
              {activeSeason && isSeasonalAnimationEnabled && <SeasonalGreetingBanner season={activeSeason} />}
              <div className="inline-flex items-center gap-1.5 py-1 px-3.5 rounded-full bg-orange-100 border border-orange-200 text-xs font-bold text-orange-700">
                <Flame className="w-3.5 h-3.5" />
                <span>
                  {isDeliveryActive
                    ? (homepageSettings?.hero_section?.badge_text || 'Buka Untuk Delivery & Kaunter')
                    : 'Buka Hari Ini · Pesan di Kaunter'}
                </span>
              </div>
            </motion.div>

            {/* Main Headline */}
            <motion.h1 variants={item} className="text-4xl sm:text-5xl md:text-6xl font-black tracking-tight leading-[1.15] text-slate-900 font-heading">
              {homepageSettings?.hero_section?.headline || (
                <>
                  Rasa Asli, Sambal Padu — <br className="hidden sm:inline" />
                  <span className="text-transparent bg-clip-text bg-gradient-to-r from-orange-500 to-amber-600">
                    Dapur Warung J&J
                  </span>
                </>
              )}
            </motion.h1>

            {/* Subtitle */}
            <motion.p variants={item} className="text-base md:text-lg text-slate-600 max-w-xl mx-auto lg:mx-0 leading-relaxed font-medium">
              {homepageSettings?.hero_section?.subheadline || 'Nikmati hidangan Ayam Penyet, Ayam Geprek rangup, Ikan Talapia berlada, dan aneka lauk sampingan panas-panas. Disediakan segar setiap hari.'}
            </motion.p>

            {/* Call to Actions */}
            <motion.div variants={item} className="flex flex-col sm:flex-row items-center justify-center lg:justify-start gap-3 pt-2">
              <a href="#menu" className="w-full sm:w-auto">
                <Button size="lg" className="h-13 px-7 rounded-full text-base font-semibold bg-orange-500 hover:bg-orange-600 text-white shadow-sm transition-all w-full flex items-center justify-center gap-2">
                  <UtensilsCrossed className="w-5 h-5" />
                  <span>Lihat Menu Penuh</span>
                  <ArrowRight className="w-4 h-4 ml-1" />
                </Button>
              </a>
              {isDeliveryActive ? (
                <Link to="/delivery" className="w-full sm:w-auto">
                  <Button size="lg" variant="outline" className="h-13 px-7 rounded-full text-base font-semibold bg-white border border-slate-200 text-slate-800 hover:bg-slate-50 shadow-sm transition-all w-full flex items-center justify-center gap-2">
                    <Bike className="w-4 h-4 mr-2 text-slate-500" />
                    <span>Pesan Delivery 🛵</span>
                  </Button>
                </Link>
              ) : (
                <a href="#location" className="w-full sm:w-auto">
                  <Button size="lg" variant="outline" className="h-13 px-7 rounded-full text-base font-semibold bg-white border border-slate-200 text-slate-800 hover:bg-slate-50 shadow-sm transition-all w-full flex items-center justify-center gap-2">
                    <MapPin className="w-4 h-4 text-orange-500" />
                    <span>Lokasi & Waktu Operasi</span>
                  </Button>
                </a>
              )}
            </motion.div>

            {/* 3 Core Services Cards */}
            <motion.div variants={item} className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-4 border-t border-slate-200 max-w-xl mx-auto lg:mx-0 text-left">
              <div className="p-3 rounded-xl bg-white border border-emerald-200 shadow-xs">
                <div className="flex items-center justify-between gap-1 mb-1">
                  <span className="text-emerald-700 font-bold text-xs flex items-center gap-1">
                    <Store className="w-3.5 h-3.5" /> Makan Sini
                  </span>
                  <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-700">
                    Aktif
                  </span>
                </div>
                <div className="text-[11px] text-slate-600 leading-tight">Pesan terus di kaunter gerai</div>
              </div>

              <div className="p-3 rounded-xl bg-white border border-sky-200 shadow-xs">
                <div className="flex items-center justify-between gap-1 mb-1">
                  <span className="text-sky-700 font-bold text-xs flex items-center gap-1">
                    <ShoppingBag className="w-3.5 h-3.5" /> Bungkus
                  </span>
                  <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded-full bg-sky-100 text-sky-700">
                    Aktif
                  </span>
                </div>
                <div className="text-[11px] text-slate-600 leading-tight">Pesan &amp; ambil di kaunter</div>
              </div>

              {isDeliveryActive ? (
                <Link to="/delivery" className="p-3 rounded-xl bg-white border border-orange-200 shadow-xs hover:border-orange-400 transition-colors">
                  <div className="flex items-center justify-between gap-1 mb-1">
                    <span className="text-orange-600 font-bold text-xs flex items-center gap-1">
                      <Bike className="w-3.5 h-3.5" /> Delivery
                    </span>
                    <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded-full bg-orange-100 text-orange-700">
                      Aktif
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-600 leading-tight">Hantar terus ke pintu rumah</div>
                </Link>
              ) : (
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/90 opacity-85">
                  <div className="flex items-center justify-between gap-1 mb-1">
                    <span className="text-slate-600 font-bold text-xs flex items-center gap-1">
                      <Bike className="w-3.5 h-3.5" /> Delivery &amp; QR
                    </span>
                    <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 whitespace-nowrap">
                      Akan Datang
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 leading-tight">Belum dibuka · Pesan di kaunter</div>
                </div>
              )}
            </motion.div>
          </motion.div>

          {/* Hero Image */}
          <motion.div 
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.6, ease: "easeOut" }}
            className="flex-1 w-full max-w-xl lg:max-w-none"
          >
            <div className="relative aspect-[4/3] rounded-3xl overflow-hidden shadow-xl border border-slate-200 bg-slate-100">
              <img 
                src={homepageSettings?.hero_section?.hero_image_url && homepageSettings.hero_section.hero_image_url !== '/logo.png'
                  ? homepageSettings.hero_section.hero_image_url
                  : (homepageSettings?.hero_item_id && allMenuImages[homepageSettings.hero_item_id] 
                    ? allMenuImages[homepageSettings.hero_item_id] 
                    : (featuredItems.length > 0 && featuredItems[0]?.image_url ? featuredItems[0].image_url : "/logo.png"))} 
                alt="Hidangan Warung J&J Penampang"
                className="w-full h-full object-cover hover:scale-105 transition-transform duration-700"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent pointer-events-none" />
              
              {/* Floating Badge */}
              <div className="absolute bottom-4 left-4 right-4 sm:right-auto bg-white/95 backdrop-blur-md p-3.5 rounded-2xl border border-slate-200 shadow-lg flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-orange-50 border border-orange-200 flex items-center justify-center shrink-0">
                  <Flame className="w-5 h-5 text-orange-600" />
                </div>
                <div>
                  <p className="font-bold text-sm text-slate-900 font-heading">Warung J&J Penampang</p>
                  <p className="text-xs text-orange-600 font-bold">⭐ Pilihan No. 1 Penduduk Setempat</p>
                </div>
              </div>
            </div>
          </motion.div>

        </div>
      </section>

      {/* Keistimewaan Warung J&J */}
      <section id="keistimewaan" className="py-20 px-6 bg-slate-50/70 border-y border-slate-200">
        <div className="max-w-7xl mx-auto space-y-12">
          <div className="text-center space-y-3 max-w-2xl mx-auto">
            <span className="text-xs font-bold uppercase tracking-wider text-orange-600 font-mono">Keistimewaan Dapur Kami</span>
            <h2 className="text-3xl md:text-4xl font-bold tracking-tight text-slate-900 font-heading">Kenapa Warung J&J Menjadi Pilihan</h2>
            <p className="text-sm md:text-base text-slate-600 font-medium">Kualiti rasa asli dan kesegaran ramuan tempatan yang dihidangkan panas setiap hari.</p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5 auto-rows-[280px]">
            {/* Card 1: Suasana Santai */}
            <div className="md:col-span-2 relative rounded-3xl overflow-hidden group bg-white border border-slate-200 shadow-sm">
              <img 
                src={homepageSettings?.highlights_section?.[0]?.image_url && homepageSettings.highlights_section[0].image_url !== '/logo.png'
                  ? homepageSettings.highlights_section[0].image_url
                  : (homepageSettings?.bento_1_item_id && allMenuImages[homepageSettings.bento_1_item_id] 
                    ? allMenuImages[homepageSettings.bento_1_item_id] 
                    : (featuredItems.length > 1 && featuredItems[1]?.image_url ? featuredItems[1].image_url : (featuredItems[0]?.image_url || "/logo.png")))} 
                alt="Suasana Warung J&J"
                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/30 to-transparent" />
              <div className="absolute bottom-0 left-0 p-6 md:p-8">
                <h3 className="text-xl md:text-2xl font-bold text-white mb-1.5 font-heading">
                  {homepageSettings?.highlights_section?.[0]?.title || homepageSettings?.bento_1_title || 'Ruang Santai & Mesra Keluarga'}
                </h3>
                <p className="text-xs md:text-sm text-slate-200 font-medium">
                  {homepageSettings?.highlights_section?.[0]?.description || 'Sesuai untuk makan tengah hari bersama rakan sekerja mahupun makan malam santai bersama seisi keluarga di Penampang.'}
                </p>
              </div>
            </div>

            {/* Card 2: Sambal Gesek Asli */}
            <div className="relative rounded-3xl overflow-hidden bg-white p-6 flex flex-col justify-between border border-slate-200 shadow-sm hover:border-orange-500/40 transition-colors">
              <div className="w-11 h-11 bg-orange-50 border border-orange-200 rounded-2xl flex items-center justify-center">
                <Flame className="w-5 h-5 text-orange-600" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-slate-900 mb-1 font-heading">
                  {homepageSettings?.highlights_section?.[1]?.title || 'Sambal Gesek & Belacan Padu'}
                </h3>
                <p className="text-xs text-slate-600 leading-relaxed font-medium">
                  {homepageSettings?.highlights_section?.[1]?.description || 'Dilecek segar setiap pagi menggunakan cili padi kampung berkualiti tinggi dan perahan limau segar.'}
                </p>
              </div>
            </div>

            {/* Card 3: Ayam & Ikan Segar */}
            <div className="relative rounded-3xl overflow-hidden bg-white p-6 flex flex-col justify-between border border-slate-200 shadow-sm hover:border-emerald-500/40 transition-colors">
              <div className="w-11 h-11 bg-emerald-50 border border-emerald-200 rounded-2xl flex items-center justify-center">
                <Leaf className="w-5 h-5 text-emerald-600" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-slate-900 mb-1 font-heading">
                  {homepageSettings?.highlights_section?.[2]?.title || 'Bahan Mentah Segar Harian'}
                </h3>
                <p className="text-xs text-slate-600 leading-relaxed font-medium">
                  {homepageSettings?.highlights_section?.[2]?.description || 'Ayam dan ikan segar dari pasar tempatan diperap dengan adunan kunyit dan rempah istimewa sebelum digoreng rangup.'}
                </p>
              </div>
            </div>

            {/* Card 4: Aneka Add-ons & Sampingan */}
            <div className="md:col-span-2 relative rounded-3xl overflow-hidden group bg-white border border-slate-200 shadow-sm">
              <img 
                src={homepageSettings?.highlights_section?.[3]?.image_url && homepageSettings.highlights_section[3].image_url !== '/logo.png'
                  ? homepageSettings.highlights_section[3].image_url
                  : (homepageSettings?.bento_2_item_id && allMenuImages[homepageSettings.bento_2_item_id] 
                    ? allMenuImages[homepageSettings.bento_2_item_id] 
                    : (featuredItems.length > 2 && featuredItems[2]?.image_url ? featuredItems[2].image_url : (featuredItems[0]?.image_url || "/logo.png")))} 
                alt="Pilihan Lauk Sampingan"
                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/30 to-transparent" />
              <div className="absolute bottom-0 left-0 p-6 md:p-8">
                <h3 className="text-xl md:text-2xl font-bold text-white mb-1.5 font-heading">
                  {homepageSettings?.highlights_section?.[3]?.title || homepageSettings?.bento_2_title || 'Pilihan Tambahan & Lauk Sampingan Pelbagai'}
                </h3>
                <p className="text-xs md:text-sm text-slate-200 font-medium">
                  {homepageSettings?.highlights_section?.[3]?.description || 'Boleh beli terus secara berasingan: Telur Dadar Krikil, Popcorn Ayam, Telur Mata, Nasi Tambah, dan aneka sambal tambahan mengikut citarasa anda.'}
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Menu Catalog (Live Read-Only View for Counter Ordering) */}
      <section id="menu" className="py-24 px-6 bg-white">
        <div className="max-w-7xl mx-auto space-y-8">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="space-y-2">
              <span className="text-xs font-bold uppercase tracking-wider text-orange-600 font-mono">Senarai Menu Live</span>
              <h2 className="text-3xl md:text-4xl font-bold tracking-tight text-slate-900 font-heading">Menu Warung J&amp;J</h2>
              <p className="text-sm md:text-base text-slate-600 font-medium">
                Semak pilihan hidangan, harga dan ketersediaan stok terkini sebelum membuat pesanan.
              </p>
            </div>
            {isDeliveryActive && (
              <Link to="/delivery">
                <Button variant="outline" className="rounded-full px-5 h-10 text-xs font-semibold border border-slate-200 text-slate-800 hover:bg-slate-50 bg-white hidden md:flex items-center gap-1.5 shadow-sm">
                  <span>Pesan Delivery 🛵</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Button>
              </Link>
            )}
          </div>

          {/* Counter-Only Ordering Notice Banner */}
          {!isDeliveryActive && (
            <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-xl bg-amber-100 border border-amber-300 flex items-center justify-center shrink-0">
                  <Store className="w-5 h-5 text-amber-700" />
                </div>
                <div>
                  <p className="font-bold text-sm text-amber-950">
                    📋 Paparan Menu Sahaja — Pesanan Dibuat di Kaunter
                  </p>
                  <p className="text-xs text-amber-800 mt-0.5 leading-relaxed">
                    Buat sementara waktu, perkhidmatan <strong>Delivery</strong> dan <strong>QR Meja</strong> belum dibuka. Semua pesanan <strong>Makan Di Sini</strong> dan <strong>Bungkus (Takeaway)</strong> boleh dibuat terus di <strong>Kaunter Warung J&amp;J</strong>.
                  </p>
                </div>
              </div>
              <a
                href="#location"
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold whitespace-nowrap transition-colors shrink-0"
              >
                <MapPin className="w-3.5 h-3.5" />
                <span>Lihat Lokasi</span>
              </a>
            </div>
          )}

          {/* Search & Category Filter Bar */}
          <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
            <div className="relative w-full md:w-80">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={menuSearch}
                onChange={(e) => setMenuSearch(e.target.value)}
                placeholder="Cari menu (cth: Ayam Gepuk, Sup)..."
                className="w-full pl-10 pr-4 py-2.5 rounded-full border border-slate-200 bg-slate-50 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-orange-400 focus:bg-white transition-all"
              />
            </div>

            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              {menuCategories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`px-4 py-2 rounded-full text-xs font-bold whitespace-nowrap transition-all cursor-pointer border ${
                    selectedCategory === cat
                      ? 'bg-orange-500 text-white border-orange-500 shadow-xs'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50 hover:text-slate-900'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          {/* Menu Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {(filteredMenuItems.length > 0 ? filteredMenuItems : featuredItems).map((item) => {
              const badge = badgesMap[item.id] || {};
              const tag = badge.customTag || (badge.isPopular ? "Paling Laris" : (badge.isHalal ? "Halal" : item.category));
              const isSoldOut = item.is_available === false || (item.stock_count !== null && item.stock_count !== undefined && Number(item.stock_count) <= 0);
              
              return (
                <div
                  key={item.id}
                  className={`group bg-white rounded-3xl overflow-hidden border transition-all flex flex-col shadow-sm ${
                    isSoldOut ? 'border-slate-200 opacity-70' : 'border-slate-200 hover:border-orange-500/50'
                  }`}
                >
                  <div className="aspect-[4/3] w-full bg-slate-100 overflow-hidden relative">
                    {item.image_url ? (
                      <img 
                        src={item.image_url} 
                        alt={item.name} 
                        onError={(e) => {
                          const target = e.currentTarget;
                          if (!target.src.endsWith('/logo.png')) {
                            target.src = '/logo.png';
                            target.className = `w-28 h-28 object-contain rounded-full shadow-xs transition-transform duration-500 ${isSoldOut ? 'grayscale opacity-70' : 'group-hover:scale-105'}`;
                            target.parentElement?.classList.add('flex', 'items-center', 'justify-center', 'bg-gradient-to-br', 'from-orange-50', 'to-amber-50');
                          }
                        }}
                        className={`w-full h-full object-cover transition-transform duration-500 ${isSoldOut ? 'grayscale' : 'group-hover:scale-105'}`} 
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-orange-50 to-amber-50/80 p-6">
                        <img
                          src="/logo.png"
                          alt="Warung J&J"
                          className={`w-28 h-28 object-contain rounded-full shadow-xs border border-orange-200/70 bg-white p-1 transition-transform duration-500 ${isSoldOut ? 'grayscale opacity-70' : 'group-hover:scale-105'}`}
                        />
                      </div>
                    )}
                    {tag && (
                      <div className="absolute top-3 left-3 bg-white/90 backdrop-blur-md px-3 py-1 rounded-full border border-slate-200 shadow-xs">
                        <span className="text-[11px] font-bold text-orange-600 uppercase tracking-wider">{tag}</span>
                      </div>
                    )}
                    {isSoldOut && (
                      <div className="absolute top-3 right-3 bg-rose-600 text-white px-3 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider shadow-xs">
                        Habis
                      </div>
                    )}
                  </div>

                  <div className="p-5 flex flex-col flex-1 justify-between gap-3">
                    <div>
                      <h4 className="font-bold text-lg text-slate-900 font-heading leading-snug">{item.name}</h4>
                      {item.description && (
                        <p className="text-slate-500 text-xs mt-1 line-clamp-2">{item.description}</p>
                      )}
                    </div>
                    
                    <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                      <div className="font-black text-lg text-orange-600 font-heading">
                        RM {Number(item.price || 0).toFixed(2)}
                      </div>
                      {isDeliveryActive && !isSoldOut ? (
                        <Link to="/delivery">
                          <Button size="sm" className="rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-semibold h-8 px-3 flex items-center gap-1 shadow-sm font-heading">
                            <span>Pesan</span>
                            <ArrowRight className="w-3 h-3" />
                          </Button>
                        </Link>
                      ) : (
                        <span className={`text-[11px] font-bold px-2.5 py-1 rounded-full border ${
                          isSoldOut
                            ? 'bg-rose-50 text-rose-700 border-rose-200'
                            : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        }`}>
                          {isSoldOut ? 'Habis Hari Ini' : '✓ Ada di Kaunter'}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {filteredMenuItems.length === 0 && menuSearch.trim() !== '' && (
            <div className="text-center py-8 text-sm text-slate-500">
              Tiada hidangan ditemui untuk carian "{menuSearch}".
            </div>
          )}

          {isDeliveryActive && (
            <div className="flex justify-center md:hidden pt-4">
              <Link to="/delivery" className="w-full">
                <Button size="lg" variant="outline" className="rounded-full px-6 h-12 font-semibold border-slate-200 text-slate-800 w-full bg-white hover:bg-slate-50 shadow-sm font-heading">
                  Lihat Seluruh Menu &amp; Pesan Delivery 🛵
                </Button>
              </Link>
            </div>
          )}
        </div>
      </section>

      {/* Location & Hours */}
      <section id="location" className="py-20 px-6 bg-slate-50/70 border-t border-slate-200">
        <div className="max-w-6xl mx-auto grid grid-cols-1 md:grid-cols-2 gap-10 items-center">
          <div className="space-y-8">
            <div>
              <span className="text-xs font-bold uppercase tracking-wider text-orange-600 font-mono">Kunjungi Restoran Kami</span>
              <h2 className="text-3xl md:text-4xl font-bold tracking-tight text-slate-900 font-heading mt-1">Lokasi & Waktu Operasi</h2>
              <p className="text-sm text-slate-600 font-medium mt-2 leading-relaxed">
                Nikmati hidangan panas dan lazat setiap hari di premis Warung J&J Penampang, Sabah.
              </p>
            </div>
            
            <div className="space-y-5">
              <div className="flex items-start gap-4">
                <div className="p-3 bg-white rounded-2xl border border-slate-200 shadow-xs shrink-0">
                  <MapPin className="w-5 h-5 text-orange-500" />
                </div>
                <div>
                  <h4 className="font-bold text-sm text-slate-900 font-heading">Alamat Premis</h4>
                  <p className="text-xs text-slate-600 leading-relaxed mt-0.5 whitespace-pre-wrap">{homepageSettings?.business_info?.address || storeInfo?.address || 'Warung JNJ\na17, Jln Datuk Panglima Banting,\n89500 Penampang, Sabah, Malaysia'}</p>
                </div>
              </div>
              
              <div className="flex items-start gap-4">
                <div className="p-3 bg-white rounded-2xl border border-slate-200 shadow-xs shrink-0">
                  <Clock className="w-5 h-5 text-orange-500" />
                </div>
                <div>
                  <h4 className="font-bold text-sm text-slate-900 font-heading">Waktu Operasi</h4>
                  <p className="text-xs text-slate-600 leading-relaxed mt-0.5">{homepageSettings?.business_info?.operating_hours || 'Dibuka Setiap Hari: 10:00 AM - 10:00 PM'}</p>
                </div>
              </div>

              <div className="flex items-start gap-4">
                <div className="p-3 bg-white rounded-2xl border border-slate-200 shadow-xs shrink-0">
                  <Phone className="w-5 h-5 text-orange-500" />
                </div>
                <div>
                  <h4 className="font-bold text-sm text-slate-900 font-heading">Hubungi / WhatsApp</h4>
                  <p className="text-xs text-slate-600 leading-relaxed mt-0.5">{homepageSettings?.business_info?.phone_number || storeInfo?.phone_number || '017-222 1784'}</p>
                </div>
              </div>
            </div>
          </div>
          
          <a 
            href={homepageSettings?.business_info?.google_maps_link || "https://www.google.com/maps/dir//Warung+JNJ,+a17,+Jln+Datuk+Panglima+Banting,+89500+Penampang,+Sabah/@5.9810544,116.0768506,9z/data=!4m8!4m7!1m0!1m5!1m1!1s0x323b692e917f9eb1:0x66ccb58dff90bc87!2m2!1d116.1146463!2d5.9284153?entry=ttu"} 
            target="_blank" 
            rel="noopener noreferrer"
            className="relative aspect-[4/3] rounded-3xl overflow-hidden border border-slate-200 shadow-md block group bg-white"
          >
            <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center transition-transform group-hover:scale-105 duration-300">
              <div className="w-16 h-16 bg-orange-50 border border-orange-200 rounded-2xl flex items-center justify-center mb-4 shadow-xs">
                <MapPin className="w-8 h-8 text-orange-500" />
              </div>
              <h3 className="font-bold text-xl text-slate-900 mb-1 font-heading">Buka Navigasi Google Maps</h3>
              <p className="text-xs font-medium text-slate-500">Warung JNJ, Penampang • Klik untuk panduan arah jalan</p>
            </div>
          </a>
        </div>
      </section>

      {/* Footer */}
      <footer className="py-10 px-6 border-t border-slate-200 bg-white">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row justify-between items-center gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-full flex items-center justify-center overflow-hidden border border-slate-200 shadow-inner">
              <img src="/logo.png" alt="Warung J&J Logo" className="w-full h-full object-cover" />
            </div>
            <div>
              <span className="text-base font-bold text-slate-900 block leading-none font-heading">Warung J&J</span>
              <span className="text-[11px] text-slate-500">Penampang, Sabah • Citarasa Asli Malaysia</span>
            </div>
          </div>

          <p className="text-xs font-medium text-slate-500">
            © {new Date().getFullYear()} Warung J&J (Penampang, Sabah). Hak Cipta Terpelihara.
          </p>
        </div>
      </footer>
    </div>
  );
}

