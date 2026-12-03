import type { BiomeId, Lang, SwordStance } from './types';

export interface Translations {
  title: string;
  subtitle: string;
  storyTagline: string;
  playNew: string;
  continueGame: string;
  controlsBtn: string;
  langToggle: string;
  resume: string;
  restartShrine: string;
  resetSave: string;
  resetConfirm: string;
  paused: string;
  victoryTitle: string;
  victorySub: string;
  deathTitle: string;
  deathSub: string;
  respawnBtn: string;
  hp: string;
  stamina: string;
  posture: string;
  gourd: string;
  senLabel: string;
  kunaiLabel: string;
  stanceLabel: string;
  shrineUpgradeBtn: string;
  cantEscapeBoss: string;
  stances: Record<SwordStance, { name: string; desc: string }>;
  biomes: Record<BiomeId, { name: string; sub: string }>;
  prompts: {
    restShrine: string;
    openChest: string;
    execute: string;
    backstab: string;
    reclaimSen: string;
  };
  callouts: {
    perfectParry: string;
    mikiriCounter: string;
    arrowDeflect: string;
    postureBroken: string;
    execution: string;
    backstab: string;
    guardBreak: string;
    perilousWarning: string;
    shrineRested: string;
    campLiberated: string;
    scrollFound: string;
    senReclaimed: string;
    senLost: string;
    bossPhase2: string;
    bossPhase3: string;
    bossDefeated: string;
    saved: string;
  };
  bossName: string;
  bossSubtitle: string;
  mapTitle: string;
  mapHint: string;
  fastTravelHint: string;
  legend: {
    player: string;
    shrine: string;
    camp: string;
    campCleared: string;
    chest: string;
    boss: string;
  };
  stats: {
    camps: string;
    scrolls: string;
    parries: string;
    executions: string;
  };
  controlsList: Array<{ key: string; action: string }>;
  settings: {
    volume: string;
    music: string;
    shake: string;
    on: string;
    off: string;
  };
}

export const I18N: Record<Lang, Translations> = {
  fa: {
    title: 'سایه افرا',
    subtitle: 'SHADOW OF THE MAPLE — 3D EDITION',
    storyTagline: 'رونینی بی‌ارباب در پی بازپس‌گیری دره از چنگ فرماندهان جنگ',
    playNew: 'آغاز سفر',
    continueGame: 'ادامه نبرد',
    controlsBtn: 'راهنمای کنترل',
    langToggle: 'English',
    resume: 'ادامه بازی',
    restartShrine: 'بازگشت به آخرین معبد',
    resetSave: 'پاک کردن ذخیره',
    resetConfirm: 'آیا مطمئنید کل پیشرفت ذخیره پاک شود؟ دوباره کلیک کنید.',
    paused: 'توقف نبرد',
    victoryTitle: 'دره آزاد شد',
    victorySub: 'فرمانده کوروگانه سقوط کرد و آرامش به سایه افرا بازگشت.',
    deathTitle: 'سقوط رونین',
    deathSub: 'نیمی از سِن (سکه) شما در محل مرگ افتاد؛ برای بازپس‌گیری آن بازگردید.',
    respawnBtn: 'برخاستن در معبد',
    hp: 'جان',
    stamina: 'استامینا',
    posture: 'تعادل',
    gourd: 'اکسیر شفا',
    senLabel: 'سِن',
    kunaiLabel: 'کونای',
    stanceLabel: 'حالت شمشیر',
    shrineUpgradeBtn: 'تقویت تیغه در معبد (۱۰۰ سِن)',
    cantEscapeBoss: 'در میانه دوئل باس نمی‌توان فرار کرد!',
    stances: {
      wind: { name: 'حالت باد', desc: 'ضربات سریع‌تر و چابکی بالا' },
      stone: { name: 'حالت صخره', desc: 'شکننده گارد و آسیب تعادل بیشتر' },
    },
    biomes: {
      bamboo: { name: 'جنگل بامبوی مه‌آلود', sub: 'پناهگاه آغازین رونین' },
      village: { name: 'روستای جنگ‌زده و سوخته', sub: 'خاکسترهای نبرد کهن' },
      maple: { name: 'میدان نبرد افرای سرخ', sub: 'دره برگ‌های خونین' },
      shrine: { name: 'معبد کوهستانی و قلعه فرمانده', sub: 'دژ فرمانده کوروگانه' },
    },
    prompts: {
      restShrine: '[E] استراحت، شفا، ارتقا و ذخیره در معبد',
      openChest: '[E] گشودن صندوقچه طومار مهارت',
      execute: '[E] ضربه تمام‌کننده! (斬)',
      backstab: '[E] ضربه مرگبار مخفی!',
      reclaimSen: '[E] بازپس‌گیری سِن‌های از دست رفته',
    },
    callouts: {
      perfectParry: 'پَری دقیق!',
      mikiriCounter: 'ضدحمله میکیری! (見切り)',
      arrowDeflect: 'بازتاب تیر!',
      postureBroken: 'تعادل دشمن شکست!',
      execution: '斬 — ضربه تمام‌کننده!',
      backstab: '斬 — ضربه مرگبار مخفی!',
      guardBreak: 'گارد شکسته شد!',
      perilousWarning: '危 — حمله مهارنشدنی! جاخالی بده!',
      shrineRested: 'معبد آرامش — جان، کونای و ذخیره بازیابی شد',
      campLiberated: 'اردوگاه دشمن آزاد شد!',
      scrollFound: 'طومار مهارت یافت شد',
      senReclaimed: 'سِن‌های افتاده بازیابی شد!',
      senLost: 'نیمی از سِن در میدان نبرد افتاد',
      bossPhase2: 'فاز دوم — طوفان افرای خونین!',
      bossPhase3: 'فاز سوم — خشم آذرخش شوگون!',
      bossDefeated: 'فرمانده کوروگانه شکست خورد!',
      saved: 'ذخیره شد',
    },
    bossName: 'فرمانده کوروگانه',
    bossSubtitle: 'شوگون آهن سیاه',
    mapTitle: 'نقشه دره سایه افرا',
    mapHint: 'بستن نقشه',
    fastTravelHint: 'برای سفر سریع روی معبدهای کشف‌شده لمس یا کلیک کنید',
    legend: {
      player: 'موقعیت شما',
      shrine: 'معبد استراحت',
      camp: 'اردوگاه دشمن',
      campCleared: 'اردوگاه آزادشده',
      chest: 'طومار ارتقا',
      boss: 'قلعه باس نهایی',
    },
    stats: {
      camps: 'اردوگاه‌ها',
      scrolls: 'طومارها',
      parries: 'پَری دقیق',
      executions: 'تمام‌کننده',
    },
    controlsList: [
      { key: 'WASD / فلش‌ها', action: 'حرکت ۸ جهته' },
      { key: 'Shift', action: 'دویدن سریع' },
      { key: 'کلیک چپ / J', action: 'ضربه سبک (کمبوی ۳ ضربه‌ای)' },
      { key: 'کلیک وسط / K', action: 'ضربه سنگین (شکننده گارد)' },
      { key: 'کلیک راست / L', action: 'دفاع و پَری دقیق (بدون اسپم!)' },
      { key: 'Space', action: 'جاخالی سریع و میکیری مقابل حمله 危' },
      { key: 'Q', action: 'قفل روی دشمن (Lock-On)' },
      { key: 'G', action: 'پرتاب کونای شینوبی' },
      { key: 'E', action: 'معبد / صندوقچه / ضربه تمام‌کننده (斬)' },
      { key: 'R / Tab / M', action: 'اکسیر شفا / تغییر حالت / نقشه' },
    ],
    settings: {
      volume: 'صدای بازی',
      music: 'موسیقی ژاپنی',
      shake: 'لرزش دوربین',
      on: 'روشن',
      off: 'خاموش',
    },
  },
  en: {
    title: 'Shadow of the Maple',
    subtitle: 'سایه افرا — 3D EDITION',
    storyTagline: 'A masterless ronin seeking to reclaim the valley from the warlords',
    playNew: 'Begin Journey',
    continueGame: 'Continue',
    controlsBtn: 'Controls',
    langToggle: 'فارسی',
    resume: 'Resume',
    restartShrine: 'Return to Last Shrine',
    resetSave: 'Reset Save Data',
    resetConfirm: 'Erase all progress? Click again to confirm.',
    paused: 'Paused',
    victoryTitle: 'Valley Reclaimed',
    victorySub: 'Warlord Kurogane has fallen. Peace returns beneath the crimson maples.',
    deathTitle: 'Fallen Ronin',
    deathSub: 'Half your Sen fell where you perished. Return to reclaim it before falling again.',
    respawnBtn: 'Rise at Shrine',
    hp: 'Vitality',
    stamina: 'Stamina',
    posture: 'Posture',
    gourd: 'Healing Gourd',
    senLabel: 'Sen',
    kunaiLabel: 'Kunai',
    stanceLabel: 'Sword Stance',
    shrineUpgradeBtn: 'Temper Blade (+10% ATK — 100 Sen)',
    cantEscapeBoss: 'Cannot flee during a sealed Boss duel!',
    stances: {
      wind: { name: 'Wind Stance', desc: 'Swift slashes & heightened agility' },
      stone: { name: 'Stone Stance', desc: 'Crushing guard & posture damage' },
    },
    biomes: {
      bamboo: { name: 'Misty Bamboo Grove', sub: 'Sanctuary of the Exile' },
      village: { name: 'War-Torn Village', sub: 'Ashes of a Broken Peace' },
      maple: { name: 'Crimson Maple Battlefield', sub: 'Vale of Fallen Blades' },
      shrine: { name: 'Mountain Shrine & Keep', sub: 'Citadel of Lord Kurogane' },
    },
    prompts: {
      restShrine: '[E] Rest, Heal, Upgrade & Save at Shrine',
      openChest: '[E] Open Skill Scroll Coffer',
      execute: '[E] Deathblow Execution! (斬)',
      backstab: '[E] Stealth Deathblow!',
      reclaimSen: '[E] Reclaim Dropped Sen',
    },
    callouts: {
      perfectParry: 'PERFECT PARRY!',
      mikiriCounter: 'MIKIRI COUNTER! (見切り)',
      arrowDeflect: 'ARROW DEFLECTED!',
      postureBroken: 'POSTURE BROKEN!',
      execution: '斬 — EXECUTION!',
      backstab: '斬 — STEALTH DEATHBLOW!',
      guardBreak: 'GUARD SHATTERED!',
      perilousWarning: '危 — PERILOUS! DODGE!',
      shrineRested: 'Shrine Rested — Vitality, Kunai & Save Restored',
      campLiberated: 'ENEMY CAMP LIBERATED!',
      scrollFound: 'Technique Scroll Acquired',
      senReclaimed: 'Dropped Sen Reclaimed!',
      senLost: 'Half your Sen was dropped on death',
      bossPhase2: 'PHASE II — CRIMSON TEMPEST!',
      bossPhase3: 'PHASE III — SHOGUN LIGHTNING WRATH!',
      bossDefeated: 'WARLORD KUROGANE VANQUISHED!',
      saved: 'Saved',
    },
    bossName: 'Lord Kurogane',
    bossSubtitle: 'Shogun of Black Iron',
    mapTitle: 'Map of Maple Valley',
    mapHint: 'Close Map',
    fastTravelHint: 'Tap or click any discovered shrine to fast travel',
    legend: {
      player: 'You',
      shrine: 'Rest Shrine',
      camp: 'Enemy Camp',
      campCleared: 'Liberated Camp',
      chest: 'Upgrade Scroll',
      boss: 'Warlord Keep',
    },
    stats: {
      camps: 'Camps',
      scrolls: 'Scrolls',
      parries: 'Parries',
      executions: 'Executions',
    },
    controlsList: [
      { key: 'WASD / Arrows', action: '8-Directional Movement' },
      { key: 'Shift', action: 'Sprint' },
      { key: 'LMB / J', action: 'Light Attack (3-Hit Combo)' },
      { key: 'MMB / K', action: 'Heavy Attack (Guard Breaker)' },
      { key: 'RMB / L', action: 'Guard & Perfect Parry (Anti-Spam!)' },
      { key: 'Space', action: 'Dodge Dash & Mikiri vs 危 Thrust' },
      { key: 'Q', action: 'Lock-On Target' },
      { key: 'G', action: 'Throw Shinobi Kunai' },
      { key: 'E', action: 'Interact / Shrine / Deathblow (斬)' },
      { key: 'R / Tab / M', action: 'Heal Gourd / Switch Stance / World Map' },
    ],
    settings: {
      volume: 'Master Volume',
      music: 'Japanese Music',
      shake: 'Camera Shake',
      on: 'On',
      off: 'Off',
    },
  },
};
