# سایه افرا | Shadow of the Maple (3D Sumi-e Edition)

یک بازی اکشن دنیای باز سامورایی **سه‌بعدی (True 3D Cel-Shaded Sumi-e)** ساخته‌شده با **TypeScript + Three.js + Vite**، با الهام از نقاشی مرکبی **Sumi-e / Ukiyo-e**، زیبایی‌شناسی ژاپن فئودال و سیستم مبارزه دقیق و پَری‌محور *Sekiro*.

🎮 **Play Online (Live):** https://jobinhasani.ir/shadow-of-the-maple/ (GitHub Pages: `amhasani2a/shadow-of-the-maple`)

---

## ویژگی‌های کلیدی / Key Features

- **گرافیک تمام‌سه‌بعدی Sumi-e (Cel-Shaded 3D):**
  - کاراکترهای سامورایی و دشمنان با مدل‌های سه‌بعدی مفصلی کامل (کاسا، هائوری، کاتانا، نیزه یاری، کمان یومی، زره شاخ‌دار کابوتوی باس) همراه با شیدر **Toon** و خطوط دور مرکبی (**Inverted-Hull Ink Outlines**) و انیمیشن‌های روان ۱۴۴ هرتزی.
  - معماری و طبیعت تمام‌سه‌بعدی: دروازه‌های توری (Torii)، معابد هوکورا، خانه‌های سوخته Minka، درختان افرای سرخ، بامبو، کاج کوهستانی، فانوس سنگی Toro، رودخانه جاری با شیدر GLSL و پل‌های چوبی قوسی تراز‌شده روی محور دقیق رودخانه.
  - خط لوله پس‌پردازش (**Post-Processing**): Selective UnrealBloom، بافت کاغذ ژاپنی Washi، رنگ‌بندی سینمایی هر زیست‌بوم، انحراف رنگی لحظه‌ای روی پَری دقیق، و محو خودکار درختان جلوی دوربین (Foreground Occlusion Fade).
- **مبارزه دقیق و مهارتی سامورایی (Sekiro-Grade Combat):**
  - سیستم **پَری ضداسپم (Anti-Spam Deflect Decay)**، شکستن تعادل، و **ضربه تمام‌کننده سینمایی (斬 Execution)** با اسلوموشن، نوارهای سینمایی (Letterbox) و مهر کانجی سرخ.
  - **حملات مهارنشدنی (`危` Perilous Thrust & Sweep)** با قابلیت **ضدحمله میکیری (`見切り` Mikiri Counter)** هنگام جاخالی به سمت نیزه دشمن!
  - **قفل روی هدف (`Q` Lock-On)** با ردیابی دوربین دوئل، **پرتاب کونای شینوبی (`G`)**، تغییر حالت شمشیر (**باد / صخره**)، و **بازتاب تیرهای کمانداران**.
  - اقتصاد **سِن (`◈ Sen`)** با ریسک واقعی در مرگ (نیمی از سِن در محل مرگ می‌افتد و قابل بازپس‌گیری است) و امکان تقویت تیغه کاتانا.
- **هوش مصنوعی تاکتیکی (۴ تیپ دشمن + ۳ مینی‌باس + باس ۳ فازه):**
  - سیستم Attack Token (حداکثر ۲ مهاجم همزمان)، خط دید واقعی مخفی‌کاری (Raycast LOS)، پیش‌بینی مسیر حرکت توسط کماندار، بازگشت و بازیابی جان هنگام فرار (Leash)، و نبرد محصور باس **فرمانده کوروگانه (Lord Kurogane)** در ۳ فاز (فاز سوم همراه با طوفان آذرخش!).
- **دنیای باز چانک‌بندی‌شده با ۴ زیست‌بوم و نقشه دقیق:**
  - جنگل بامبوی مه‌آلود، روستای جنگ‌زده و سوخته، میدان نبرد افرای سرخ، و معبد کوهستانی و قلعه فرمانده.
  - ۴ معبد استراحت با سفر سریع (**Fast Travel**)، ۴ اردوگاه دشمن، ۶ صندوقچه طومار مهارت، و مینی‌مپ دقیق با منحنی واقعی رودخانه.
- **موسیقی واقعی ژاپنی + صدای سه‌بعدی:**
  - ۳ قطعه موسیقی واقعی ژاپنی (کاوش با کوتو و فلوت، نبرد شرقی، و تم حماسی باس) با کراس‌فید هوشمند + افکت‌های صوتی فضایی (Stereo Panning).
- **رابط کاربری دوزبانه (فارسی RTL / English LTR)** و کنترل لمسی کامل موبایل (جوی‌استیک آنالوگ + دکمه‌های قفل، کونای، پَری، جاخالی و ضربه).

---

## کلیدهای کنترل / Controls

| کلید / Key | عملکرد / Action |
|---|---|
| `WASD` / `Arrow Keys` / Left Stick | حرکت ۸ جهته / 8-Directional Movement |
| `Shift` | دویدن سریع / Sprint |
| `Left Click` / `J` / Gamepad `X` | ضربه سبک (کمبوی ۳ ضربه‌ای) / Light 3-Hit Combo |
| `Middle Click` / `K` / Gamepad `Y` | ضربه سنگین (شکننده گارد) / Heavy Guard-Breaker |
| `Right Click` / `L` / `F` / `LB` | دفاع و پَری دقیق (بدون اسپم!) / Guard & Perfect Parry |
| `Space` / Gamepad `A` | جاخالی سریع و میکیری مقابل `危` / Dodge & Mikiri Counter |
| `Q` / Gamepad `R3` | قفل روی دشمن / Target Lock-On |
| `G` / Gamepad `D-Right` | پرتاب کونای شینوبی / Throw Shinobi Kunai |
| `E` | تعامل، معبد، صندوقچه، بازپس‌گیری سِن، تمام‌کننده (`斬`) |
| `R` | نوشیدن اکسیر شفا / Healing Gourd |
| `Tab` / `C` | تغییر حالت شمشیر (باد / صخره) / Switch Sword Stance |
| `M` | نقشه کامل دنیا و سفر سریع / World Map & Fast Travel |
| `Esc` / `P` | منوی توقف، تنظیمات و تقویت تیغه / Pause, Settings & Temper Blade |

---

## اعتبار موسیقی / Music Credits (CC-BY 4.0)

Music tracks by **Kevin MacLeod** ([incompetech.com](https://incompetech.com)), licensed under **Creative Commons: By Attribution 4.0 License** (`http://creativecommons.org/licenses/by/4.0/`):
- *"Ishikari Lore"* — Exploration (Koto & Shakuhachi)
- *"Eastern Thought"* — Combat Skirmish
- *"Five Armies"* — Warlord Boss Battle

---

## اجرای محلی و بیلد / Local Development & Build

```bash
npm install
npm run dev
```

بیلد نسخه نهایی (خروجی استاتیک در `dist/`):

```bash
npm run typecheck
npm run build
```
