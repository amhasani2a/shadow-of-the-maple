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
  stanceLabel: string;
  stances: Record<SwordStance, { name: string; desc: string }>;
  biomes: Record<BiomeId, { name: string; sub: string }>;
  prompts: {
    restShrine: string;
    openChest: string;
    execute: string;
    backstab: string;
  };
  callouts: {
    perfectParry: string;
    arrowDeflect: string;
    postureBroken: string;
    execution: string;
    backstab: string;
    guardBreak: string;
    shrineRested: string;
    campLiberated: string;
    scrollFound: string;
    bossPhase2: string;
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
    subtitle: 'SHADOW OF THE MAPLE',
    storyTagline: 'رونینی بی‌ارباب در پی بازپس‌گیری دره از چنگ فرماندهان جنگ',
    playNew: 'آغاز سفر',
    continueGame: 'ادامه نبرد',
    controlsBtn: 'راهنمای کنترل',
    langToggle: 'English',
    resume: 'ادامه بازی',
    restartShrine: 'بازگشت به آخرین معبد',
    resetSave: 'پاک کردن ذخیره',
    paused: 'توقف نبرد',
    victoryTitle: 'دره آزاد شد',
    victorySub: 'فرمانده کوروگانه سقوط کرد و آرامش به سایه افرا بازگشت.',
    deathTitle: 'سقوط رونین',
    deathSub: 'مرگ پایان راه نیست؛ در معبد دوباره برخیز و دقیق‌تر پَری کن.',
    respawnBtn: 'برخاستن در معبد',
    hp: 'جان',
    stamina: 'استامینا',
    posture: 'تعادل',
    gourd: 'اکسیر شفا',
    stanceLabel: 'حالت شمشیر',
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
      restShrine: '[E] استراحت، شفا و ذخیره در معبد',
      openChest: '[E] گشودن صندوقچه طومار مهارت',
      execute: '[E] ضربه تمام‌کننده!',
      backstab: '[E] ضربه مخفیانه از پشت!',
    },
    callouts: {
      perfectParry: 'پَری دقیق!',
      arrowDeflect: 'بازتاب تیر!',
      postureBroken: 'تعادل دشمن شکست!',
      execution: 'ضربه تمام‌کننده!',
      backstab: 'ضربه مرگبار مخفی!',
      guardBreak: 'گارد شکسته شد!',
      shrineRested: 'معبد آرامش — جان و ذخیره بازیابی شد',
      campLiberated: 'اردوگاه دشمن آزاد شد!',
      scrollFound: 'طومار مهارت یافت شد',
      bossPhase2: 'خشم شوگون — فاز دوم نبرد!',
      bossDefeated: 'فرمانده کوروگانه شکست خورد!',
      saved: 'ذخیره شد',
    },
    bossName: 'فرمانده کوروگانه',
    bossSubtitle: 'شوگون آهن سیاه',
    mapTitle: 'نقشه دره سایه افرا',
    mapHint: 'برای بستن کلید M را بزنید',
    fastTravelHint: 'برای سفر سریع روی معبدهای کشف‌شده کلیک کنید',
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
      { key: 'کلیک راست / L', action: 'دفاع و پَری دقیق (Deflect)' },
      { key: 'Space', action: 'جاخالی سریع (Dash + i-frames)' },
      { key: 'E', action: 'تعامل / معبد / ضربه تمام‌کننده / مخفی‌کاری' },
      { key: 'R', action: 'نوشیدن اکسیر شفا' },
      { key: 'Tab / C', action: 'تغییر حالت شمشیر (باد / صخره)' },
      { key: 'M / Esc', action: 'نقشه کامل دنیا / منوی توقف' },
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
    subtitle: 'سایه افرا — KAGE NO KAEDE',
    storyTagline: 'A masterless ronin seeking to reclaim the valley from the warlords',
    playNew: 'Begin Journey',
    continueGame: 'Continue',
    controlsBtn: 'Controls',
    langToggle: 'فارسی',
    resume: 'Resume',
    restartShrine: 'Return to Last Shrine',
    resetSave: 'Reset Save Data',
    paused: 'Paused',
    victoryTitle: 'Valley Reclaimed',
    victorySub: 'Warlord Kurogane has fallen. Peace returns beneath the crimson maples.',
    deathTitle: 'Fallen Ronin',
    deathSub: 'Rise again at the shrine. Time your deflections with calm steel.',
    respawnBtn: 'Rise at Shrine',
    hp: 'Vitality',
    stamina: 'Stamina',
    posture: 'Posture',
    gourd: 'Healing Gourd',
    stanceLabel: 'Sword Stance',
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
      restShrine: '[E] Rest, Heal & Save at Shrine',
      openChest: '[E] Open Skill Scroll Coffer',
      execute: '[E] Deathblow Execution!',
      backstab: '[E] Stealth Backstab!',
    },
    callouts: {
      perfectParry: 'PERFECT PARRY!',
      arrowDeflect: 'ARROW DEFLECTED!',
      postureBroken: 'POSTURE BROKEN!',
      execution: 'EXECUTION!',
      backstab: 'STEALTH DEATHBLOW!',
      guardBreak: 'GUARD SHATTERED!',
      shrineRested: 'Shrine Rested — Vitality & Save Restored',
      campLiberated: 'ENEMY CAMP LIBERATED!',
      scrollFound: 'Technique Scroll Acquired',
      bossPhase2: 'WRATH OF THE SHOGUN — PHASE II!',
      bossDefeated: 'WARLORD KUROGANE VANQUISHED!',
      saved: 'Saved',
    },
    bossName: 'Lord Kurogane',
    bossSubtitle: 'Shogun of Black Iron',
    mapTitle: 'Map of Maple Valley',
    mapHint: 'Press M to close',
    fastTravelHint: 'Click any discovered shrine to fast travel',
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
      { key: 'RMB / L', action: 'Guard & Perfect Parry (Deflect)' },
      { key: 'Space', action: 'Dodge Dash (with i-frames)' },
      { key: 'E', action: 'Interact / Shrine / Execution / Backstab' },
      { key: 'R', action: 'Drink Healing Gourd' },
      { key: 'Tab / C', action: 'Switch Sword Stance (Wind / Stone)' },
      { key: 'M / Esc', action: 'World Map / Pause Menu' },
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
