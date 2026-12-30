# Third-party notices · الإسنادات

إنشاء وتطوير مراد عدنان خيون · Created & Developed by Murad Adnan Khayoon

© 2026 Murad Adnan Khayoon للأجزاء الأصلية المملوكة فقط. تحتفظ المصادر والمكتبات بحقوقها الخاصة. لا تعني الإشارة إليها تأييدها للمشروع أو منح ترخيص تجاري للخدمات.

## Public atlas

- [NOAA National Centers for Environmental Prediction](https://www.ncep.noaa.gov/) · [NOMADS GFS 0.25°](https://nomads.ncep.noaa.gov/gribfilter.php?ds=gfs_0p25). Stored weather data are regional subsets. Display processing includes parsing, spatial interpolation, rounding, unit conversion, wind-vector calculations and comparisons. See [data notes](DATA.md) and the [National Weather Service disclaimer](https://www.weather.gov/disclaimer). The project is independent. Its visualisations are modified products and carry no government endorsement.
- [Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/) provides public-domain map data. Regional vector geometry is clipped, simplified and quantised for orientation. The [geometry script](tools/region.py) identifies its inputs. Boundaries are illustrative and express no position on legal status.
- [Vazirmatn](https://github.com/rastikerdar/vazirmatn) · Copyright 2015 The Vazirmatn Project Authors. Unmodified local font. [SIL Open Font License 1.1](docs/Vazirmatn-OFL.txt).

## Native clients and research modules

- [Open-Meteo](https://open-meteo.com/), [GeoNames](https://www.geonames.org/) and upstream sources. [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) where applicable. The client processes place names, converts units, aggregates, interpolates, compares, rounds and presents results. See the [attribution page](https://open-meteo.com/en/license) and [service terms](https://open-meteo.com/en/terms). Rights to data and permission to access a hosted API are separate. Check applicable use restrictions, limits and commercial rights before connecting or distributing a client.
- [Copernicus Atmosphere Monitoring Service](https://atmosphere.copernicus.eu/) · CAMS Global via [Open-Meteo Air Quality](https://open-meteo.com/en/docs/air-quality-api), with additional attribution to CAMS ENSEMBLE. Modified model results, not station observations.
- [NOAA NOMADS](https://nomads.ncep.noaa.gov/) · GFS and GEFS products. [NOAA Aviation Weather Center](https://aviationweather.gov/) · dated METAR and public station facts. Inputs are subset, converted, compared and visualised. Modified results are independent of the official services.
- [Natural Earth 1:110m](https://github.com/nvkelso/natural-earth-vector/tree/v5.1.2/geojson) and the regional sources above. [Vazirmatn licence for native assets](web/Vazirmatn-OFL.txt).
- Microsoft Edge WebView2 · Copyright Microsoft Corporation. Native Windows builds obtain the Microsoft SDK separately and extract the accompanying LICENSE.txt and NOTICE.txt. Preserve these files. SDK binaries and the browser runtime are not part of this source snapshot.
- Gradle wrapper · Copyright the original authors. [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0). Wrapper JAR and scripts belong to their respective authors. AndroidX and JetBrains dependency notices, versions and the [Apache License 2.0 text](android/app/src/main/res/raw/wi_notices.txt) accompany the Android source.

These notices do not change the licensing of the original application or grant a publisher account, commercial API entitlement or permission to use third-party marks.
