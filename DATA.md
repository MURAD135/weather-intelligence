# Regional atlas data

The Pages demonstration uses a **single archived GFS forecast**. Do not combine it with a current reading. A forecast evaluated after its validity is still a forecast, not a measurement. The client hides a failed or incomplete sample.

| Property | Value |
| --- | --- |
| Source | [NOAA NOMADS GFS filter](https://nomads.ncep.noaa.gov/gribfilter.php?ds=gfs_0p25) |
| Model | NCEP GFS, 0.25° regional extract, 14 December 2026 00 UTC run |
| Domain | 30–62° E by 20–44° N, 129 × 97, increments of 0.25° |
| Native leads | +9 to +45 hours in steps of three hours |
| Published and retrieved | No independently retained publication or retrieval timestamps for these blocks |
| Sample | [Frame manifest](docs/data/archive.js) and [concatenated GRIB2 streams](docs/data/archive.bin), 2,724,862 bytes |
| SHA-256 | `73f13099d666a64991cbe0a978a688ab903cc647a1cc4c723140975d7e5379e8` |

The normal download uses one full request. After an interruption the page can retain a contiguous prefix of complete frames checked against the manifest. On request it fetches the remaining bytes of the original archive. A partial response must match the exact byte interval of the uncompressed file. The complete archive and all 13 frames are checked again before use. These checks detect errors relative to this manifest. They do not independently authenticate a compromised host.

The first raw block of each bundled regional client frame is concatenated in lead order. This can be verified offline against [the client manifest](web/snapshot.js) and the files in [web](web). The fields are model outputs. City positions are approximate. The map uses a geographic plate carrée view scaled for the central latitude. Changing magnification never increases model resolution.

For off-grid points the reader interpolates adjacent samples at the selected native time. Wind uses interpolated east and north components before calculating magnitude and the bearing from true north. A zero vector has no direction. Optional particle movement uses the selected vector field with accelerated time. Cloud cover uses the instantaneous product. The separate interval mean is excluded. Tick colours interpolate between adjacent legend marks with endpoint clamping. The site draws no inferred radar echoes or local safety alerts.

## Independent cross-check

The JavaScript reader validates the complete file and each frame before decoding the expected model, domain and times. The Python implementation parses the binary independently. It reads each packed value by its own bit interval, uses south-first indexing, checks the scanning mode, converts units and compares little-endian float32 digests after row reversal. It also compares four locations and their wind vectors at 13 times, including opposite grid corners. A mismatch fails the check.

```sh
node tools/prepare-atlas.mjs --planes | python -B tools/check-grib.py
```

Expected for this exact sample are 143 matched numerical planes covering 1,789,359 values, 52 point-time comparisons, 13 omitted interval means and four rejected malformed records. This evaluates decoding and sampling on the same bytes. It does **not** measure forecast skill. Evaluating skill requires forecasts frozen before events, matched independent observations, a predeclared scoring protocol and sufficient coverage.

References include [NCEP grid template 3.0](https://www.nco.ncep.noaa.gov/pmb/docs/grib2/grib2_doc/grib2_temp3-0.shtml), [scanning mode](https://www.nco.ncep.noaa.gov/pmb/docs/grib2/grib2_doc/grib2_table3-4.shtml), [simple packing](https://www.nco.ncep.noaa.gov/pmb/docs/grib2/grib2_doc/grib2_temp5-0.shtml) and [ECMWF wind direction conventions](https://confluence.ecmwf.int/pages/viewpage.action?pageId=133262398).
