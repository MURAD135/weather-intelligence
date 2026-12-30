<div align="center">
  <img src="docs/mark.svg" width="72" height="72" alt="Weather Intelligence">
  <h1>Weather Intelligence</h1>
  <p dir="rtl" lang="ar"><b>أطلس طقس تفاعلي للعراق والشرق الأوسط</b></p>
  <p>An Arabic and English weather explorer for Iraq and the Middle East</p>
  <p><a href="https://murad135.github.io/weather-intelligence/"><b>افتح الأطلس · Open the atlas</b></a> &nbsp; · &nbsp; <a href="PRIVACY.md">الخصوصية · Privacy</a> &nbsp; · &nbsp; <a href="SECURITY.md">Security</a></p>
</div>

## جرّب الأطلس

افتح الخريطة واختر بغداد أو ابحث عن مدينة ثانية من قائمة محلية تضم 50 مدينة. اضغط «قارن بمدينة» ثم حرّك الزمن لترى القيم والفارق والرسم البياني في الوقت نفسه. تعرض الخريطة الحرارة والرياح والرطوبة والضغط والسحب. يبيّن «جودة البيانات» دقة الشبكة ومصدرها وحدود التحقق.

**النسخة التجريبية تعرض توقعات مؤرشفة من دورة 14 كانون الأول 2026، الساعة 00 بالتوقيت العالمي.** لا تستخدمها لمعرفة الطقس الحالي أو لاتخاذ قرارات السلامة. لا يطلب الموقع موقع الجهاز. تبقى اختياراتك داخل الصفحة.

إذا انقطع التنزيل بعد فحص جزء كامل فاختر **متابعة التنزيل** في الصفحة نفسها، أو **البدء من جديد**. لا تظهر الخريطة حتى يكتمل فحص الملف كله. يُمسح التقدّم عند إعادة تحميل الصفحة.

يتضمن هذا المستودع أيضًا شفرة تطبيقي Windows وAndroid للمراجعة R11a11. عند أول تشغيل اختر «البقاء دون اتصال» لاستكشاف الخريطة المؤرخة، أو «الاتصال وعرض الطقس» لطلب توقعات الموقع المحدّد. من الضبط يمكنك تفعيل «إبقاء البحث بأسماء المدن على الجهاز» لحصر البحث في المواقع المحفوظة. يظل طلب الطقس عبر الإنترنت يرسل إحداثيات الموقع. إضافة مواقع جديدة إلى سجلّ المدن اختيارية، ويمكن مسح القائمة وحدها من الضبط. توضح [الخصوصية](PRIVACY.md) كيف تختلف اتصالاتهما بالشبكة عن الموقع. الإصدار التجريبي لم يحصل على اعتماد علمي أو تجاري.

## Explore the data

Select a city, pick a map point or use the arrow keys on the map. Add a second city, switch units, then move through the 36-hour sequence. The solid curve follows the first location and the dashed curve follows the second. The accessible table lets you jump to a specific time.

| What you see | What it means |
| --- | --- |
| Fixed GFS example | NOAA NCEP GFS initialised on 14 December 2026 at 00 UTC. The first step is 09 UTC that day and the last is 21 UTC on 15 December. Retrieval and publication times are unknown. |
| Five layers | Air temperature and relative humidity at 2 m, wind at 10 m, mean sea level pressure and instantaneous total cloud cover. |
| 129 × 97 points | A quarter-degree grid covering 20–44° N and 30–62° E. Zoom changes the view. Values between nodes use bilinear interpolation. |
| Time and motion | Thirteen native steps, three hours apart. Arrowheads and optional accelerated particles show airflow. Bearings show where wind comes from, clockwise from true north. |
| Comparisons | Two locations on the same grid and forecast step. Differences use values before display rounding. Humidity and cloud differences are in percentage points (pp). |

**Research preview · 0.4.0-alpha.1 · Native R11a11**. The website displays a dated model sample. Use your local meteorological authority for current conditions and warnings. File integrity and numerical agreement are separate from forecast skill. `DATA_ACCURACY_GATE` is blocked. Independent forward verification, physical-device qualification and distribution checks remain open. No official affiliation or forecast accuracy percentage is claimed.

## Repository guide

| Directory | Purpose |
| --- | --- |
| [docs](docs) | GitHub Pages atlas. Local font, data, geometry, renderer and bilingual privacy notice. No visitor requests to a weather provider. |
| [web](web) | Client shared by Windows and Android, with additional model, trip, map, accessibility and data-quality features. It can connect to external services. |
| [windows](windows) | x64 Windows Forms and WebView2 host. |
| [android](android) | Android WebView host, local assets, native controls and haptic feedback. |
| [science](science) | Selected public calculation and verification modules. |
| [tools](tools) · [tests](tests) | Loopback preview, independent sample checks and repeatable offline regression tests. |

If the transfer stops after a complete frame has been checked, choose **Resume download** in the same tab. **Start over** requests the full sample. Reloading the page clears progress. If the host ignores a range request, the full response is checked from the beginning. No partial weather values are displayed.

This is a curated source snapshot. The local development history, device profiles, internal reports, signing material, test packages and private input archives are intentionally excluded. The tests here exercise the public tree. No app-store release or hosted live weather service accompanies it.

## Run the atlas locally

Use a current browser and Node.js 22.14 or later. No npm packages, API key, tracking service or build step are needed for the atlas.

```sh
node tools/serve.mjs
```

Open [127.0.0.1:4173](http://127.0.0.1:4173/) and stop the preview with Ctrl+C. The preview serves a fixed list of public assets from the loopback interface. Opening the HTML file directly will not load the modules and grid correctly.

### Verify the sample

The offline suite also checks the native clients. On Windows, the diagnostic policy test uses PowerShell 7 (`pwsh.exe`) to compile a local C# test in memory. That platform-specific test is omitted on other systems.

```sh
npm test
node tools/prepare-atlas.mjs --verify
node tools/prepare-atlas.mjs --planes | python -B tools/check-grib.py
```

The last command uses Python 3.10+ and only its standard library. On Windows, replace `python` with `py -3` when appropriate. The independent reader checks 143 fields against the source bytes in their original scan direction, converts to the client layout, compares 52 point-time samples and runs malformed-input controls. [Data notes](DATA.md) explain what this proves.

`npm run release` is expected to exit with code 2 while the scientific gate is blocked. The public snapshot cannot certify itself. Required independent approvals and internal evidence have not been supplied as public inputs.

### Native development

- **Windows x64** requires Windows, .NET Framework 4.8, PowerShell and Microsoft Edge WebView2 Runtime. From PowerShell run `./windows/build.ps1`. The script downloads the pinned Microsoft WebView2 SDK from NuGet when missing, checks its SHA-256 and Microsoft signatures and writes to a new empty output directory. Preserve the entire folder, including notices.
- **Android** requires JDK 17, SDK platform 36, Build Tools 35.0.0 and the included Gradle 8.11.1 wrapper. From `android` run `./gradlew :app:assembleDebug` or `.\gradlew.bat :app:assembleDebug` on Windows. The Android build may download verified dependencies and use a local debug key. No release key is included. Keep local SDK and signing settings out of this repository.

Use a clean disposable Android test profile. A local debug build and a previously installed QA build use the same package identifier but can have different signing identities. Never uninstall a data-bearing installation to work around a signature mismatch. The APK verifier targets the non-debuggable QA variant, and does not certify a Debug build. The optional Windows preflight also looks for the Gradle command and SDK tools on the process path. The build itself uses the included wrapper.

R11a11 uses Android version code 17 and Windows file version 0.4.0.19. On a new profile, choose **Stay offline** to use the archived map or **Enable online weather** to fetch a forecast for the selected place. An older profile without a recorded choice starts paused. Each Windows test revision uses its own local profile. Previous revisions, including R11a9, may still request weather on launch. Read [the native privacy notice](PRIVACY.md) before running those builds.

In Preferences, enable **Keep city name searches on this device** to restrict name searches to saved places. While online, requested forecasts and routes still send coordinates. This setting is optional and independent of recent locations.

New additions to recent locations are opt-in. You can keep favourites and cached forecasts while clearing the recent list separately. The website always uses the fixed, archived sample. If a required display component cannot load, use **Reload atlas** once connectivity is restored.

Review [provider terms and attribution](THIRD_PARTY_NOTICES.md) before connecting native builds. The service terms for free endpoints restrict use. No commercial service rights are implied by this public snapshot.

## Credits

إنشاء وتطوير مراد عدنان خيون<br>
Created & Developed by **Murad Adnan Khayoon** · [MURAD135](https://github.com/MURAD135) · Mesopotamia Systems

© 2026 Murad Adnan Khayoon for original work. No general open-source licence has been granted for that work. This public repository is available to view under GitHub’s applicable terms. Third-party software, fonts and data retain their respective rights and [notices](THIRD_PARTY_NOTICES.md).
