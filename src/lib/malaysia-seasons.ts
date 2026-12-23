export type MalaysiaSeasonId =
  | 'christmas'
  | 'new_year'
  | 'cny'
  | 'raya'
  | 'kaamatan'
  | 'merdeka'
  | 'deepavali';

export interface NoteStep {
  freq: number; // Hz (0 = rest)
  dur: number;  // seconds
}

export interface MalaysiaSeasonTheme {
  id: MalaysiaSeasonId;
  name: string;
  shortLabel: string;
  greeting: string;
  subGreeting: string;
  icon: string;
  particles: string[];
  bannerBgClass: string;
  bannerTextClass: string;
  bannerBorderClass: string;
  pillBgClass: string;
  melodyName: string;
  melody: NoteStep[];
}

// Accurate Malaysia festive calendar dates (2025 - 2030)
// Lunar & Hijri dates shift every year; stored explicitly for 100% Malaysian accuracy
const CNY_DATES: Record<number, [number, number]> = {
  2025: [1, 29],
  2026: [2, 17],
  2027: [2, 6],
  2028: [1, 26],
  2029: [2, 13],
  2030: [2, 3],
};

const RAYA_DATES: Record<number, [number, number]> = {
  2025: [3, 31],
  2026: [3, 20],
  2027: [3, 10],
  2028: [2, 27],
  2029: [2, 15],
  2030: [2, 5],
};

const DEEPAVALI_DATES: Record<number, [number, number]> = {
  2025: [10, 20],
  2026: [11, 8],
  2027: [10, 28],
  2028: [10, 17],
  2029: [11, 5],
  2030: [10, 26],
};

// Musical note frequencies (Hz)
const N = {
  R: 0,
  C4: 261.63,
  D4: 293.66,
  E4: 329.63,
  F4: 349.23,
  G4: 392.0,
  A4: 440.0,
  B4: 493.88,
  C5: 523.25,
  D5: 587.33,
  E5: 659.25,
  F5: 698.46,
  G5: 783.99,
  A5: 880.0,
};

const JINGLE_BELLS_MELODY: NoteStep[] = [
  // Jingle bells, jingle bells, jingle all the way
  { freq: N.E5, dur: 0.28 }, { freq: N.E5, dur: 0.28 }, { freq: N.E5, dur: 0.56 },
  { freq: N.E5, dur: 0.28 }, { freq: N.E5, dur: 0.28 }, { freq: N.E5, dur: 0.56 },
  { freq: N.E5, dur: 0.28 }, { freq: N.G5, dur: 0.28 }, { freq: N.C5, dur: 0.36 }, { freq: N.D5, dur: 0.2 }, { freq: N.E5, dur: 0.9 },
  { freq: N.R, dur: 0.2 },
  // Oh what fun it is to ride
  { freq: N.F5, dur: 0.28 }, { freq: N.F5, dur: 0.28 }, { freq: N.F5, dur: 0.36 }, { freq: N.F5, dur: 0.2 },
  { freq: N.F5, dur: 0.28 }, { freq: N.E5, dur: 0.28 }, { freq: N.E5, dur: 0.28 }, { freq: N.E5, dur: 0.28 },
  { freq: N.E5, dur: 0.28 }, { freq: N.D5, dur: 0.28 }, { freq: N.D5, dur: 0.28 }, { freq: N.E5, dur: 0.28 },
  { freq: N.D5, dur: 0.56 }, { freq: N.G5, dur: 0.65 },
  { freq: N.R, dur: 0.45 },
];

const CNY_GONG_XI_MELODY: NoteStep[] = [
  // Pentatonic festive Gong Xi Gong Xi chime
  { freq: N.E5, dur: 0.3 }, { freq: N.E5, dur: 0.3 }, { freq: N.G5, dur: 0.45 }, { freq: N.E5, dur: 0.3 },
  { freq: N.D5, dur: 0.3 }, { freq: N.C5, dur: 0.55 },
  { freq: N.D5, dur: 0.3 }, { freq: N.E5, dur: 0.3 }, { freq: N.G5, dur: 0.45 }, { freq: N.A5, dur: 0.45 },
  { freq: N.G5, dur: 0.6 },
  { freq: N.E5, dur: 0.3 }, { freq: N.D5, dur: 0.3 }, { freq: N.C5, dur: 0.3 }, { freq: N.D5, dur: 0.3 },
  { freq: N.E5, dur: 0.45 }, { freq: N.C5, dur: 0.65 },
  { freq: N.R, dur: 0.45 },
];

const RAYA_FESTIVE_MELODY: NoteStep[] = [
  { freq: N.C5, dur: 0.35 }, { freq: N.E5, dur: 0.35 }, { freq: N.G5, dur: 0.45 }, { freq: N.E5, dur: 0.3 },
  { freq: N.F5, dur: 0.35 }, { freq: N.D5, dur: 0.55 },
  { freq: N.D5, dur: 0.35 }, { freq: N.F5, dur: 0.35 }, { freq: N.A5, dur: 0.45 }, { freq: N.G5, dur: 0.35 },
  { freq: N.E5, dur: 0.6 },
  { freq: N.G5, dur: 0.35 }, { freq: N.E5, dur: 0.35 }, { freq: N.D5, dur: 0.35 }, { freq: N.C5, dur: 0.7 },
  { freq: N.R, dur: 0.45 },
];

const KAAMATAN_MELODY: NoteStep[] = [
  { freq: N.G4, dur: 0.35 }, { freq: N.C5, dur: 0.35 }, { freq: N.D5, dur: 0.45 }, { freq: N.E5, dur: 0.35 },
  { freq: N.G5, dur: 0.55 }, { freq: N.E5, dur: 0.35 }, { freq: N.D5, dur: 0.45 }, { freq: N.C5, dur: 0.65 },
  { freq: N.R, dur: 0.45 },
];

const MERDEKA_MELODY: NoteStep[] = [
  { freq: N.C5, dur: 0.3 }, { freq: N.E5, dur: 0.3 }, { freq: N.G5, dur: 0.5 }, { freq: N.G5, dur: 0.3 },
  { freq: N.A5, dur: 0.45 }, { freq: N.G5, dur: 0.55 },
  { freq: N.F5, dur: 0.35 }, { freq: N.E5, dur: 0.35 }, { freq: N.D5, dur: 0.35 }, { freq: N.C5, dur: 0.7 },
  { freq: N.R, dur: 0.45 },
];

const NEW_YEAR_MELODY: NoteStep[] = [
  // Auld Lang Syne phrase
  { freq: N.G4, dur: 0.35 }, { freq: N.C5, dur: 0.55 }, { freq: N.C5, dur: 0.25 }, { freq: N.C5, dur: 0.38 },
  { freq: N.E5, dur: 0.38 }, { freq: N.D5, dur: 0.55 }, { freq: N.C5, dur: 0.25 }, { freq: N.D5, dur: 0.38 },
  { freq: N.E5, dur: 0.38 }, { freq: N.C5, dur: 0.45 }, { freq: N.C5, dur: 0.35 }, { freq: N.E5, dur: 0.35 },
  { freq: N.G5, dur: 0.45 }, { freq: N.A5, dur: 0.8 },
  { freq: N.R, dur: 0.45 },
];

const DEEPAVALI_MELODY: NoteStep[] = [
  { freq: N.D5, dur: 0.3 }, { freq: N.E5, dur: 0.3 }, { freq: N.G5, dur: 0.45 }, { freq: N.A5, dur: 0.45 },
  { freq: N.G5, dur: 0.3 }, { freq: N.E5, dur: 0.3 }, { freq: N.D5, dur: 0.55 },
  { freq: N.C5, dur: 0.3 }, { freq: N.D5, dur: 0.3 }, { freq: N.E5, dur: 0.45 }, { freq: N.C5, dur: 0.65 },
  { freq: N.R, dur: 0.45 },
];

export const SEASON_THEMES: Record<MalaysiaSeasonId, MalaysiaSeasonTheme> = {
  christmas: {
    id: 'christmas',
    name: 'Musim Krismas',
    shortLabel: 'Krismas',
    greeting: 'Selamat Hari Krismas & Musim Perayaan!',
    subGreeting: 'Raikan musim perayaan dengan hidangan panas Warung J&J bersama keluarga tersayang.',
    icon: '🎄',
    particles: ['❄️', '✨', '🎄', '⭐'],
    bannerBgClass: 'bg-gradient-to-r from-rose-700 via-red-600 to-emerald-700',
    bannerTextClass: 'text-white',
    bannerBorderClass: 'border-red-300/60',
    pillBgClass: 'bg-rose-700 hover:bg-rose-800 text-white border-rose-400',
    melodyName: 'Lagu Krismas',
    melody: JINGLE_BELLS_MELODY,
  },
  new_year: {
    id: 'new_year',
    name: 'Tahun Baru',
    shortLabel: 'Tahun Baru',
    greeting: 'Selamat Menyambut Tahun Baru!',
    subGreeting: 'Semoga tahun baharu membawa kesihatan, kebahagiaan & rezeki melimpah.',
    icon: '🎆',
    particles: ['🎆', '✨', '🎉', '⭐'],
    bannerBgClass: 'bg-gradient-to-r from-indigo-700 via-violet-700 to-amber-600',
    bannerTextClass: 'text-white',
    bannerBorderClass: 'border-indigo-300/60',
    pillBgClass: 'bg-indigo-700 hover:bg-indigo-800 text-white border-indigo-400',
    melodyName: 'Lagu Tahun Baru',
    melody: NEW_YEAR_MELODY,
  },
  cny: {
    id: 'cny',
    name: 'Tahun Baru Cina',
    shortLabel: 'CNY',
    greeting: 'Gong Xi Fa Cai! Selamat Tahun Baru Cina!',
    subGreeting: 'Semoga tahun ini penuh kemakmuran, kesihatan & kegembiraan bersama keluarga.',
    icon: '🧧',
    particles: ['🏮', '🧧', '✨', '🌸'],
    bannerBgClass: 'bg-gradient-to-r from-red-700 via-red-600 to-amber-500',
    bannerTextClass: 'text-white',
    bannerBorderClass: 'border-amber-300/70',
    pillBgClass: 'bg-red-700 hover:bg-red-800 text-white border-amber-300',
    melodyName: 'Lagu Tahun Baru Cina',
    melody: CNY_GONG_XI_MELODY,
  },
  raya: {
    id: 'raya',
    name: 'Hari Raya Aidilfitri',
    shortLabel: 'Hari Raya',
    greeting: 'Selamat Hari Raya Aidilfitri, Maaf Zahir & Batin!',
    subGreeting: 'Nikmati sajian tradisi Warung J&J bersama sanak saudara di musim Syawal.',
    icon: '🌙',
    particles: ['🌙', '⭐', '✨', '💚'],
    bannerBgClass: 'bg-gradient-to-r from-emerald-700 via-teal-700 to-amber-600',
    bannerTextClass: 'text-white',
    bannerBorderClass: 'border-emerald-300/60',
    pillBgClass: 'bg-emerald-700 hover:bg-emerald-800 text-white border-emerald-400',
    melodyName: 'Lagu Hari Raya',
    melody: RAYA_FESTIVE_MELODY,
  },
  kaamatan: {
    id: 'kaamatan',
    name: 'Pesta Kaamatan Sabah',
    shortLabel: 'Kaamatan',
    greeting: 'Kotobian Tadau Tagazo Do Kaamatan!',
    subGreeting: 'Selamat menyambut Pesta Menuai di Penampang, Sabah — Aramaitii!',
    icon: '🌾',
    particles: ['🌾', '✨', '🌻', '⭐'],
    bannerBgClass: 'bg-gradient-to-r from-amber-700 via-yellow-600 to-emerald-700',
    bannerTextClass: 'text-white',
    bannerBorderClass: 'border-amber-300/70',
    pillBgClass: 'bg-amber-700 hover:bg-amber-800 text-white border-amber-400',
    melodyName: 'Muzik Kaamatan',
    melody: KAAMATAN_MELODY,
  },
  merdeka: {
    id: 'merdeka',
    name: 'Bulan Kebangsaan & Hari Malaysia',
    shortLabel: 'Merdeka',
    greeting: 'Selamat Hari Kebangsaan & Hari Malaysia!',
    subGreeting: 'Jiwa Merdeka — raikan citarasa asli Malaysia di Warung J&J Penampang.',
    icon: '🇲🇾',
    particles: ['🇲🇾', '✨', '⭐'],
    bannerBgClass: 'bg-gradient-to-r from-blue-800 via-red-600 to-amber-500',
    bannerTextClass: 'text-white',
    bannerBorderClass: 'border-blue-300/60',
    pillBgClass: 'bg-blue-800 hover:bg-blue-900 text-white border-amber-300',
    melodyName: 'Muzik Patriotik',
    melody: MERDEKA_MELODY,
  },
  deepavali: {
    id: 'deepavali',
    name: 'Hari Deepavali',
    shortLabel: 'Deepavali',
    greeting: 'Selamat Menyambut Hari Deepavali!',
    subGreeting: 'Semoga Pesta Cahaya membawa sinar kegembiraan & kesejahteraan.',
    icon: '🪔',
    particles: ['🪔', '✨', '🌸', '⭐'],
    bannerBgClass: 'bg-gradient-to-r from-purple-700 via-fuchsia-600 to-amber-500',
    bannerTextClass: 'text-white',
    bannerBorderClass: 'border-amber-300/60',
    pillBgClass: 'bg-purple-700 hover:bg-purple-800 text-white border-amber-300',
    melodyName: 'Muzik Deepavali',
    melody: DEEPAVALI_MELODY,
  },
};

function getMalaysiaDateParts(date: Date): { year: number; month: number; day: number } {
  // Always evaluate against Malaysia timezone (UTC+8)
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kuala_Lumpur',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const [y, m, d] = formatter.format(date).split('-').map(Number);
  return { year: y || date.getFullYear(), month: m || (date.getMonth() + 1), day: d || date.getDate() };
}

function dayDiff(year: number, month: number, day: number, targetMonth: number, targetDay: number): number {
  const currentUtc = Date.UTC(year, month - 1, day);
  const targetUtc = Date.UTC(year, targetMonth - 1, targetDay);
  return Math.round((currentUtc - targetUtc) / 86400000);
}

/**
 * Automatically detects the active Malaysian/Sabah festive season for any given date.
 * Returns null outside festive windows.
 */
export function getActiveMalaysiaSeason(date: Date = new Date()): MalaysiaSeasonTheme | null {
  const { year, month, day } = getMalaysiaDateParts(date);

  // 1. New Year (Dec 31 - Jan 3)
  if ((month === 12 && day === 31) || (month === 1 && day <= 3)) {
    return SEASON_THEMES.new_year;
  }

  // 2. Christmas (Dec 1 - Dec 30)
  if (month === 12 && day >= 1 && day <= 30) {
    return SEASON_THEMES.christmas;
  }

  // 3. Chinese New Year (14 days before up to 15 days after CNY / Chap Goh Mei)
  const cny = CNY_DATES[year];
  if (cny) {
    const diff = dayDiff(year, month, day, cny[0], cny[1]);
    if (diff >= -14 && diff <= 15) {
      return SEASON_THEMES.cny;
    }
  } else if ((month === 1 && day >= 20) || (month === 2 && day <= 20)) {
    return SEASON_THEMES.cny;
  }

  // 4. Hari Raya Aidilfitri (10 days before up to 14 days after 1 Syawal)
  const raya = RAYA_DATES[year];
  if (raya) {
    const diff = dayDiff(year, month, day, raya[0], raya[1]);
    if (diff >= -10 && diff <= 14) {
      return SEASON_THEMES.raya;
    }
  }

  // 5. Pesta Kaamatan Sabah (May 15 - May 31)
  if (month === 5 && day >= 15 && day <= 31) {
    return SEASON_THEMES.kaamatan;
  }

  // 6. Merdeka & Hari Malaysia (Aug 25 - Sep 17)
  if ((month === 8 && day >= 25) || (month === 9 && day <= 17)) {
    return SEASON_THEMES.merdeka;
  }

  // 7. Deepavali (7 days before up to 4 days after)
  const deepavali = DEEPAVALI_DATES[year];
  if (deepavali) {
    const diff = dayDiff(year, month, day, deepavali[0], deepavali[1]);
    if (diff >= -7 && diff <= 4) {
      return SEASON_THEMES.deepavali;
    }
  }

  return null;
}
