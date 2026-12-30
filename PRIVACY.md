# Privacy · الخصوصية

30 December 2026 · Weather Intelligence 0.4.0-alpha.1

## الموقع التجريبي

يحمّل [الأطلس](https://murad135.github.io/weather-intelligence/) ملفات ثابتة من GitHub Pages تشمل بيانات إقليمية، ويعالج البحث وتحديد النقطة والمقارنة محليًا. لا توجد تحليلات تطبيقية أو إعلانات أو ملفات ارتباط يضعها كود الأطلس، ولا يطلب الموقع إذن تحديد الموقع. تسجّل GitHub عناوين الإنترنت لأغراض أمنية، وقد يحتفظ المتصفح بالتاريخ والملفات المؤقتة. راجع [البيان العربي والإنجليزي](https://murad135.github.io/weather-intelligence/privacy.html).

## قبل تشغيل تطبيق Windows أو Android

- يبدأ التطبيق ببغداد إن لم تحفظ اختيارًا. قد يجلب التوقع عند التشغيل أو التحديث أو استعادة الاتصال. اختيار الموقع أو البحث أو استعراض الخرائط قد يرسل طلبات مستقلة حسب الوظيفة.
- يستقبل Open-Meteo اسم المدينة ولغة البحث عند إرساله، وإحداثيات الموقع المحدد والمنطقة الزمنية والمتغيرات المطلوبة عند جلب التوقعات. خدمات الهواء والبحر ومجموعات النماذج قد تتلقى الموقع المطلوب. قد تتضمن إحداثيات تُدخلها يدويًا دقة أكبر من اسم مدينة.
- في Windows، يمكن طلب الموقع مرة واحدة بمبادرة المستخدم وبعد موافقته. تُقرّب الإحداثيات إلى منزلتين عشريتين قبل استخدامها، وقد تكشف عن منطقة قريبة منك. لا يطلب تطبيق Android الحالي إذن الموقع أو يفعّل تحديد الموقع في WebView.
- عند إرسال مسار من التطبيق تصل إحداثيات نقاطه بالترتيب إلى Open-Meteo في طلب واحد، من نقطتين إلى ست نقاط وبحد أقصى أربع منازل عشرية. يُحسب وقت الانطلاق والسرعة محليًا. يحتفظ التطبيق بمسودة الرحلة مؤقتًا في الذاكرة ولا يخصّص لها سجلًا دائمًا. استخدم نقاطًا تقريبية لا تكشف عنوانك أو نمط تحرّكاتك.
- تُقارن نقطتا الخريطة محليًا. يرسل زر طلب توقع نقطة إحداثياتها الظاهرة، وقد يضيفها إلى آخر المواقع إذا فعّلت حفظها. يوقف خيار إيقاف الاتصال الطلبات الجديدة، وقد تكتمل طلبات سابقة.
- في R11a9 يتوقف حفظ المواقع الجديدة في قائمة الأخيرة افتراضيًا. يمكنك تفعيله لما يصل إلى ستة مواقع. إيقافه لاحقًا يحافظ على القائمة الموجودة. لمسحها وحدها افتح «الضبط» ثم «مسح آخر المواقع» وأكّد الاختيار. تبقى المدينة الحالية والمفضلة والتسميات وقواعد المتابعة والتوقعات مستقلة. إخفاء اقتراحات البحث يغيّر ما يظهر على الشاشة فقط.
- يبقى على الجهاز مخزن متصفح قد يحتوي المدينة والإحداثيات والمفضلات والاختيارات وبيانات مؤقتة. استخدم خيارات المسح داخل التطبيق. انتهاء صلاحية التوقع لا يعني محو البيانات من القرص. احرص على عدم مشاركة ملفات التشخيص أو سجل البحث أو لقطات تحمل معلومات شخصية.

## How the project website works

The GitHub Pages site loads the same fixed regional data for all visitors. Search terms, points, comparisons, theme, units and time selection stay in page memory. The atlas implements no user account, persistence, trackers, analytics, third-party fonts, ad network, push notifications or location permission. GitHub receives normal hosting requests and [logs IP addresses for security](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages). External links follow the destination’s policies. Browsers and input methods may keep their own records. See the [GitHub General Privacy Statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement).

## Native client data flow

| Action | Information and destination |
| --- | --- |
| First use and refresh | The client can request the default city, Baghdad, or a saved selection when a refresh is needed. Requests can also follow a foreground transition, reconnection or a user action. |
| Search | The geocoding service at Open-Meteo receives a submitted search and display language. An alternate spelling can be queried. Use public city names only. |
| Point forecasts, optional products and comparisons | Open-Meteo endpoints can receive selected coordinates, timezone, variable lists, model identifiers and forecast windows. A manual coordinate can be precise. Requests for air quality, marine or ensemble products use the corresponding endpoints. |
| Device position | Windows offers a user-initiated one-time request. Coordinates are rounded to two decimal places before use. This can still reveal an approximate location. The included Android manifest requests Internet access only and WebView geolocation is disabled. |
| Weather grids | Native map updates can request public NOAA NOMADS fields by model, run, levels, domains and lead time. A network operator or provider can see connection metadata including an IP address. |
| Route | Submitting a route sends the ordered coordinates of 2–6 waypoints together to Open-Meteo, with up to four decimal places. The client calculates timing from the departure and speed locally. Drafts and results are kept in memory without a persistent itinerary feature. Choose approximate public waypoints to avoid disclosing a private route. |
| Map points and pausing | Comparison of two points runs locally. Requesting a point forecast separately sends the displayed coordinates and can add the point to recent places when history is enabled. Pausing new weather and search requests may allow earlier requests to finish. |
| Recent places | As of R11a9, recording new selections in the list defaults to off. Opt in for up to six entries. Turning it off leaves earlier entries intact. To clear the list separately, choose **Prefs → Clear recent locations** and confirm. This keeps the active city, favourites, labels, watch rules and saved forecasts intact. Hiding search suggestions controls display only. |
| Local storage | WebView state can include selected places, map position, favourites, recents, settings, saved rules and cached responses or model grids. Storage can persist across restarts. No application-level encryption or cross-device sync is promised. |
| Erasure and diagnostics | Use the in-app clearing controls. A stale or hidden value may still be stored. Clearing cannot recall provider logs, system backups or copies outside the app. Optional test modes can produce screenshots, profiles, requests and diagnostics. Keep them private. |

The native clients have no developer-operated account or telemetry backend in this snapshot. Browser runtimes, operating systems and provider services have their own policies and network behaviour. Read [Open-Meteo’s terms](https://open-meteo.com/en/terms) and the [NOAA privacy policy](https://www.noaa.gov/protecting-your-privacy) before use. This document describes the current research implementation. A production retention and distribution review remains necessary.

Do not put coordinates, private routes, tokens or personal contact details in public posts. See [security guidance](SECURITY.md).
