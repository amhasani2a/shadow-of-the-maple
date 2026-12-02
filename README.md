# سایه افرا | Shadow of the Maple (Kage no Kaede)

یک بازی اکشن دنیای باز سامورایی **۲.۵ بعدی (HD-2D)** ساخته‌شده با **TypeScript + Three.js + Vite**، با الهام از نقاشی مرکبی **Sumi-e / Ukiyo-e**، سبک بصری *Octopath Traveler / Trek to Yomi* و سیستم مبارزه دقیق و پَری‌محور *Sekiro*.

🎮 **Play Online (Live):** https://jobinhasani.ir/shadow-of-the-maple/ (GitHub Pages: `amhasani2a/shadow-of-the-maple`)

---

## ویژگی‌های کلیدی / Key Features

- **گرافیک ۲.۵ بعدی HD-2D:** محیط ۳ بعدی با Heightmap، رودخانه، پل‌های چوبی قوسی ژاپنی، دروازه‌های توری (Torii)، درختان افرای سرخ و بامبو، مه عمق‌دار، چرخه پویای روز و شب، و سایه‌های واقعی برش‌خورده (`customDepthMaterial`) برای اسپرایت‌های ۲ بعدی.
- **خط لوله پردازش خودکار دارایی‌ها (`sharp`):** حذف کروماکی `#FF00FF` با الگوریتم Despill و تراز خودکار محور پاها (`scripts/process-assets.mjs`).
- **مبارزه دقیق سامورایی (Sekiro-inspired):**
  - حرکت ۸ جهته، دویدن، کمبوی ۳ ضربه‌ای سبک، ضربه سنگین شکننده گارد، جاخالی با فریم‌های آسیب‌ناپذیری (i-frames) و رد شبح مرکبی.
  - دفاع و **پَری دقیق (Perfect Parry / Deflect)** برای ضربات نزدیک و **بازتاب تیرهای کمانداران** به سمت خودشان!
  - شکستن تعادل (Posture Break)، **ضربه تمام‌کننده (Execution)** و **ضربه مخفیانه از پشت (Stealth Backstab)**.
  - تغییر حالت شمشیر (**حالت باد** برای سرعت و چابکی / **حالت صخره** برای شکستن گارد).
  - حس ضربه کامل: Hit-stop (۴۰ تا ۱۰۵ میلی‌ثانیه)، لرزش جهت‌دار دوربین (Trauma²)، رد شمشیر شیدر GLSL، جرقه‌های فلز و پاشش مرکب Sumi-e.
- **هوش مصنوعی تاکتیکی (۴ تیپ دشمن + ۳ مینی‌باس + باس ۲ فازه):**
  - سرباز نیزه‌دار (Ashigaru)، رونین شمشیرزن (Ronin با قابلیت گارد)، کماندار (Archer با تیرهای قابل پَری)، و باس منطقه‌ای **فرمانده کوروگانه (Lord Kurogane)** با فاز دوم خشمگین.
- **دنیای باز چانک‌بندی‌شده با ۴ زیست‌بوم به‌هم‌پیوسته:**
  - جنگل بامبوی مه‌آلود، روستای جنگ‌زده و سوخته، میدان نبرد افرای سرخ، و معبد کوهستانی و قلعه فرمانده.
  - ۴ معبد استراحت و ذخیره خودکار (`LocalStorage`) با امکان **سفر سریع (Fast Travel)** از روی نقشه کامل (`M`)، ۴ اردوگاه دشمن برای آزادسازی و ۶ صندوقچه طومار ارتقا.
- **موتور صدای رویه‌ای (Zero-Asset Web Audio API):** موسیقی زنده در گام‌های پنتاتونیک ژاپنی (*Hirajoshi* و *In Sen*) با Koto و Shakuhachi که در مبارزه به‌صورت پویا طبل‌های جنگی **Taiko** به آن افزوده می‌شود، به‌همراه تمام افکت‌های صوتی سنتزشده.
- **رابط کاربری دوزبانه (فارسی RTL / English LTR)** و پشتیبانی از کیبورد، ماوس و گیم‌پد.

---

## کلیدهای کنترل / Controls

| کلید / Key | عملکرد / Action |
|---|---|
| `WASD` / `Arrow Keys` / Left Stick | حرکت ۸ جهته / 8-Directional Movement |
| `Shift` | دویدن سریع / Sprint |
| `Left Click` / `J` / Gamepad `X` | ضربه سبک (کمبوی ۳ ضربه‌ای) / Light 3-Hit Combo |
| `Middle Click` / `K` / `Shift+Click` / `Y` | ضربه سنگین (شکننده گارد) / Heavy Guard-Breaker |
| `Right Click` / `L` / `F` / `LB` | دفاع و پَری دقیق / Guard & Perfect Parry (Deflect) |
| `Space` / Gamepad `A` | جاخالی سریع (i-frames) / Dodge Dash |
| `E` | تعامل، معبد، صندوقچه، ضربه تمام‌کننده و مخفی‌کاری |
| `R` | نوشیدن اکسیر شفا / Healing Gourd |
| `Tab` / `C` | تغییر حالت شمشیر (باد / صخره) / Switch Sword Stance |
| `M` | نقشه کامل دنیا و سفر سریع / World Map & Fast Travel |
| `Esc` / `P` | منوی توقف و تنظیمات / Pause & Settings |

---

## اجرای محلی و بیلد / Local Development & Build

```bash
npm install
npm run process-assets
npm run dev
```

بیلد نسخه نهایی (خروجی استاتیک در `dist/`):

```bash
npm run typecheck
npm run build
```
