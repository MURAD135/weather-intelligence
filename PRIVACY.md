# Privacy · الخصوصية

30 December 2026 · Weather Intelligence 0.4.0-alpha.1

## الموقع التجريبي

يحمّل [الأطلس](https://murad135.github.io/weather-intelligence/) ملفات ثابتة من GitHub Pages تشمل بيانات إقليمية، ويعالج البحث وتحديد النقطة والمقارنة محليًا. لا توجد تحليلات تطبيقية أو إعلانات أو ملفات ارتباط يضعها كود الأطلس، ولا يطلب الموقع إذن تحديد الموقع. تسجّل GitHub عناوين الإنترنت لأغراض أمنية، وقد يحتفظ المتصفح بالتاريخ والملفات المؤقتة. راجع [البيان العربي والإنجليزي](https://murad135.github.io/weather-intelligence/privacy.html).

إذا انقطع تنزيل العيّنة، تحتفظ الصفحة في الذاكرة بالأجزاء المكتملة التي اجتازت الفحص. عند اختيار «متابعة التنزيل» يطلب المتصفح من GitHub بقية الملف بدءًا من موضع محدد بالبايت، من دون إرسال مدينتك أو اختياراتك. يمكنك البدء من جديد. تفقد الصفحة تقدّم التنزيل عند إعادة تحميلها.

## قبل تشغيل تطبيق Windows أو Android

- منذ **R11a10** يبدأ التطبيق ببغداد عند غياب مدينة محفوظة. في الملف الجديد أو عند غياب قرار اتصال موثّق، تتوقف طلبات الطقس والبحث حتى تسمح بها. اختر «البقاء دون اتصال» لاستكشاف خريطة مؤرّخة واللقطات المتاحة. يبقى الإيقاف السابق ساريًا. تسجيل المواقع الأخيرة خيار مستقل.
- عند اختيار «الاتصال وعرض الطقس» يمكن للتطبيق طلب التوقعات وجودة الهواء للموقع المحدد. قد يكرر الطلب عند الفتح أو التحديث أو عودة الاتصال. يمكنك الإيقاف من الإعدادات. تحفظ النسخة قرار الاتصال وعلامة سماح محلية خالية من أي معرّف شخصي. يتطلب الاتصال التلقائي موافقة محفوظة وعلامتها معًا. إذا تعذّرت قراءة الإعدادات، تبقى طلبات الطقس متوقفة ما لم تختر استئنافها لهذه الجلسة. يظلّ بحث الأسماء متوقفًا حينئذ.
- **Windows** يستخدم ملفًا مستقلًا لهذه المراجعة. لا يغيّر مسح الملف الحالي أو إيقافه بيانات نسخة أقدم. قد تبدأ النسخ السابقة ومنها R11a9 الاتصال عند الفتح. افحص النسخة قبل التشغيل. في Android قد تستمر تفضيلات التطبيق نفسه بعد التحديث.
- إذا تعذّر إتمام المسح، افحص التحذير وأعد المحاولة. لا تفترض أن البيانات محذوفة أو أن قرارًا جديدًا حُفظ إذا تعذّرت الكتابة. يطلب الملف بعد المسح الكامل الناجح اختيارًا جديدًا. لا يوقف خيار التطبيق خدمات النظام أو الروابط التي تفتحها بنفسك.
- يستقبل Open-Meteo اسم المدينة ولغة البحث عند إرساله للبحث عبر الإنترنت، وإحداثيات الموقع المحدد والمنطقة الزمنية والمتغيرات المطلوبة عند جلب التوقعات. خدمات الهواء والبحر ومجموعات النماذج قد تتلقى الموقع المطلوب. قد تتضمن إحداثيات تُدخلها يدويًا دقة أكبر من اسم مدينة.
- في R11a11، يمكنك تفعيل «إبقاء البحث بأسماء المدن على الجهاز» من الضبط. هذا الخيار معطّل افتراضيًا. عند تفعيله يقتصر البحث بالأسماء على المواقع المحفوظة. يظلّ مزوّد الطقس يتلقى إحداثيات المواقع ونقاط الرحلة التي تطلبها عند الاتصال. إذا تعذّر الحفظ، راجع التنبيه وتحقّق من الخيار عند إعادة الفتح قبل كتابة أي اسم.
- في Windows، يمكن طلب الموقع مرة واحدة بمبادرة المستخدم وبعد موافقته. تُقرّب الإحداثيات إلى منزلتين عشريتين قبل استخدامها، وقد تكشف عن منطقة قريبة منك. لا يطلب تطبيق Android الحالي إذن الموقع أو يفعّل تحديد الموقع في WebView.
- عند إرسال مسار من التطبيق تصل إحداثيات نقاطه بالترتيب إلى Open-Meteo في طلب واحد، من نقطتين إلى ست نقاط وبحد أقصى أربع منازل عشرية. يُحسب وقت الانطلاق والسرعة محليًا. يحتفظ التطبيق بمسودة الرحلة مؤقتًا في الذاكرة ولا يخصّص لها سجلًا دائمًا. استخدم نقاطًا تقريبية لا تكشف عنوانك أو نمط تحرّكاتك.
- تُقارن نقطتا الخريطة محليًا. يرسل زر طلب توقع نقطة إحداثياتها الظاهرة، وقد يضيفها إلى آخر المواقع إذا فعّلت حفظها. يوقف خيار إيقاف الاتصال الطلبات الجديدة، وقد تكتمل طلبات سابقة.
- منذ R11a9 يتوقف حفظ المواقع الجديدة في قائمة الأخيرة افتراضيًا. يمكنك تفعيله لما يصل إلى ستة مواقع. إيقافه لاحقًا يحافظ على القائمة الموجودة. لمسحها وحدها افتح «الضبط» ثم «مسح آخر المواقع» وأكّد الاختيار. تبقى المدينة الحالية والمفضلة والتسميات وقواعد المتابعة والتوقعات مستقلة. إخفاء اقتراحات البحث يغيّر ما يظهر على الشاشة فقط.
- يبقى على الجهاز مخزن متصفح قد يحتوي المدينة والإحداثيات والمفضلات والاختيارات وبيانات مؤقتة. استخدم خيارات المسح داخل التطبيق. انتهاء صلاحية التوقع لا يعني محو البيانات من القرص. احرص على عدم مشاركة ملفات التشخيص أو سجل البحث أو لقطات تحمل معلومات شخصية.

قد يرى مزوّدو الطقس عنوان الاتصال. توضح [سياسة Open-Meteo](https://open-meteo.com/en/terms) أن سجلات خادمه قد تتضمن الإحداثيات وتُحذف بعد 90 يومًا. لا يمكن لمسح البيانات على جهازك حذف سجلات الجهات الخارجية.

## How the project website works

The GitHub Pages site loads the same fixed regional data for all visitors. Search terms, points, comparisons, theme, units and time selection stay in page memory. The atlas implements no user account, persistence, trackers, analytics, third-party fonts, ad network, push notifications or location permission. GitHub receives normal hosting requests and [logs IP addresses for security](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages). External links follow the destination’s policies. Browsers and input methods may keep their own records. See the [GitHub General Privacy Statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement).

If the download stops, this page keeps complete, verified parts in memory. Choosing “Resume download” requests the rest of the same file from GitHub using a byte offset. This request includes no city or map choices. You can also start over. Reloading the page clears this progress.

## Native client data flow

| Action | Information and destination |
| --- | --- |
| First use since R11a10 | **Stay offline** keeps provider requests paused and allows local use of saved forecasts and the dated map. **Enable online weather** permits requests for the selected place, initially Baghdad if no place is saved. Weather and air quality can refresh on launch, foregrounding, reconnection or a user action once allowed. |
| Saved choice | Automatic provider requests require a saved decision and a separate local permission marker with no personal identifier. A previously saved pause is honoured. Missing proof starts paused. When settings cannot be read, a marked, temporary weather-only option is available. Name search stays off in that state. |
| Scope | Each Windows test revision uses its own profile. Changing or clearing the R11a11 profile does not change older profiles. Earlier builds including R11a9 may contact providers on launch. Android updates can retain settings for the installed application. |
| Changing your mind | In **Settings**, pause weather and search. Existing requests may finish. External links and operating system traffic are independent. Successful full clearing requires a new decision. If storage fails, check the warning, retry and do not assume either erasure or persistence. |
| Online name search | With weather access enabled, the Open-Meteo geocoding service can receive a submitted search and display language. An alternate spelling can be queried. Use public city names only. |
| Local name search | In R11a11, turn on “Keep city name searches on this device” in Preferences to search saved places only. This setting is off by default. While online, the weather provider still receives coordinates for locations and route points you request. If saving fails, read the warning and check the setting on reopening before entering a name. |
| Point forecasts, optional products and comparisons | Open-Meteo endpoints can receive selected coordinates, timezone, variable lists, model identifiers and forecast windows. A manual coordinate can be precise. Requests for air quality, marine or ensemble products use the corresponding endpoints. |
| Device position | Windows offers a user-initiated one-time request. Coordinates are rounded to two decimal places before use. This can still reveal an approximate location. The included Android manifest requests Internet access only and WebView geolocation is disabled. |
| Weather grids | Native map updates can request public NOAA NOMADS fields by model, run, levels, domains and lead time. A network operator or provider can see connection metadata including an IP address. |
| Route | Submitting a route sends the ordered coordinates of 2–6 waypoints together to Open-Meteo, with up to four decimal places. The client calculates timing from the departure and speed locally. Drafts and results are kept in memory without a persistent itinerary feature. Choose approximate public waypoints to avoid disclosing a private route. |
| Map points and pausing | Comparison of two points runs locally. Requesting a point forecast separately sends the displayed coordinates and can add the point to recent places when history is enabled. Pausing new weather and search requests may allow earlier requests to finish. |
| Recent places | As of R11a9, recording new selections in the list defaults to off. Opt in for up to six entries. Turning it off leaves earlier entries intact. To clear the list separately, choose **Prefs → Clear recent locations** and confirm. This keeps the active city, favourites, labels, watch rules and saved forecasts intact. Hiding search suggestions controls display only. |
| Local storage | WebView state can include selected places, map position, favourites, recents, settings, saved rules and cached responses or model grids. Storage can persist across restarts. No application-level encryption or cross-device sync is promised. |
| Erasure and diagnostics | Use the in-app clearing controls. A stale or hidden value may still be stored. Clearing cannot recall provider logs, system backups or copies outside the app. Optional test modes can produce screenshots, profiles, requests and diagnostics. The Windows response recorder only admits a fixed set of public test requests and uses a per-mode limit. Keep all test outputs private. |

Weather providers can see connection metadata, including IP addresses. [Open-Meteo](https://open-meteo.com/en/terms) says its server logs can contain coordinates and are deleted after 90 days. Clearing the app cannot remove records held by third parties.

The native clients have no developer-operated account or telemetry backend in this snapshot. Browser runtimes, operating systems and provider services have their own policies and network behaviour. Read [Open-Meteo’s terms](https://open-meteo.com/en/terms) and the [NOAA privacy policy](https://www.noaa.gov/protecting-your-privacy) before use. This document describes the current research implementation. A production retention and distribution review remains necessary.

Do not put coordinates, private routes, tokens or personal contact details in public posts. See [security guidance](SECURITY.md).
