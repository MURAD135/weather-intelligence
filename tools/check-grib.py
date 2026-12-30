"""Independent reader for the pinned, regional GFS example only. Python >= 3.10.

Reads the raw blocks from disk, not the JavaScript manifest. Compare this program
with the client by piping the output of node tools/prepare-atlas.mjs --planes.
Usage from the repository root: python -B tools/check-grib.py < reference.json
No network, package install or local history required.
"""
from datetime import datetime, timezone
from hashlib import sha256
import json
from math import atan2, ceil, degrees, floor, hypot, isfinite
from pathlib import Path
import struct
import sys

ROOT = Path(__file__).resolve().parents[1]
SAMPLE = ("archive.bin", (2026, 12, 14, 0, 0, 0),
          "73f13099d666a64991cbe0a978a688ab903cc647a1cc4c723140975d7e5379e8")
NX, NY = 129, 97
COUNT = NX * NY
FIELDS = {
    (0, 0, 103, 2): "c", (0, 6, 103, 2): "dew",
    (1, 1, 103, 2): "humidity", (2, 2, 103, 10): "u",
    (2, 3, 103, 10): "v", (2, 22, 1, 0): "gust",
    (19, 0, 1, 0): "visibility", (0, 0, 1, 0): "skin",
    (7, 6, 1, 0): "cape", (6, 1, 10, 0): "cloud",
    (3, 1, 101, 0): "msl",
}
POINTS = ((33.32, 44.37), (44, 30), (20, 62), (30.51, 47.78))


def need(ok, reason):
    if not ok:
        raise ValueError(reason)


def integer(data, pos, count=4):
    need(pos + count <= len(data), "short number")
    return int.from_bytes(data[pos:pos+count], "big")


def exponent(data, pos):
    raw = integer(data, pos, 2)
    return -(raw - 32768) if raw >= 32768 else raw


def timestamp(data, pos):
    return datetime(integer(data, pos, 2), *data[pos+2:pos+7], tzinfo=timezone.utc)


def decode(data, start, lead, run):
    need(data[start:start+4] == b'GRIB' and data[start+6:start+8] == b'\0\x02', "identity")
    end = start + integer(data, start + 8, 8)
    need(start+179 <= end <= len(data) and data[end-4:end] == b'7777', "truncated GRIB2")
    pos = start+16
    sections = []
    for number in (1, 3, 4, 5, 6, 7):
        size = integer(data, pos)
        need(5 <= size <= end-4-pos and data[pos+4] == number, "section order")
        sections.append(data[pos:pos+size])
        pos += size
    need(end == pos+4, "extra data")
    ref, geo, product, packing, bitmap, payload = sections
    need(len(ref) == 21 and integer(ref, 5, 2) == 7 and ref[11] == 1, "NCEP")
    need(timestamp(ref, 12) == run and ref[-2:] == b'\x00\x01', "run")
    need(len(geo) == 72 and integer(geo, 6) == COUNT and integer(geo, 12, 2) == 0, "grid template")
    need(geo[5] == 0 and geo[14] == 6 and geo[54] == 48 and geo[71] == 64, "scan")
    need([integer(geo, p) for p in (30, 34, 38, 42)] == [NX, NY, 0, 4294967295], "dimensions")
    need([integer(geo, p) for p in (46, 50, 55, 59, 63, 67)] ==
         [20000000, 30000000, 44000000, 62000000, 250000, 250000], "domain")
    template = integer(product, 7, 2)
    need(len(product) in (34, 58) and integer(product, 5, 2) == 0, "product")
    need(product[11] == 2 and product[13] == 96 and product[17] == 1, "model and unit")
    need(product[23] == 0 and product[28] == 255, "level")
    tag = (product[9], product[10], product[22], integer(product, 24))
    need(tag in FIELDS, "variable identity")
    key = FIELDS[tag]
    need(len(packing) == 21 and integer(packing, 5) == COUNT and integer(packing, 9, 2) == 0, "packing")
    need(bitmap == b'\0\0\0\x06\x06\xff' and packing[-1] == 0, "unexpected bitmap")
    width = packing[19]
    need(width <= 24 and len(payload)-5 == ceil(COUNT*width/8), "bit count")
    if template == 8:
        need(key == "cloud" and len(product) == 58 and product[41] == 1 and product[46] == 0, "mean")
        need(product[48] == 1 and integer(product, 49) > 0, "interval")
        need((timestamp(product, 34)-run).total_seconds() == lead*3600, "interval time")
        need(integer(product, 18)+integer(product, 49) == lead, "mean lead")
        return end, "mean", None
    need(template == 0 and len(product) == 34 and integer(product, 18) == lead, "time")
    base = struct.unpack_from(">f", packing, 11)[0]
    e, d = exponent(packing, 15), exponent(packing, 17)
    need(isfinite(base) and abs(e) <= 40 and abs(d) <= 12, "reference")
    mul, factor = 2**e, 10**(-d)
    stream = payload[5:]
    mask = (1 << width) - 1
    need(not stream or stream[-1] & ((1 << (-COUNT*width % 8))-1) == 0, "padding")
    # Read the byte interval containing each sample independently (no shift register).
    values = []
    for j in range(COUNT):
        left, right = j*width, (j+1)*width
        chunk = stream[left//8:(right+7)//8]
        bits = (int.from_bytes(chunk, "big") >> (-right % 8)) & mask
        values.append((base + bits * mul) * factor)
    # Mirror the two Float32 boundaries, keeping the independent grid south-first.
    fmt = f"<{COUNT}f"
    unpacked = struct.unpack(fmt, struct.pack(fmt, *values))
    if key in ("c", "skin", "dew"):
        unpacked = [v-273.15 for v in unpacked]
    if key == "msl":
        unpacked = [v/100 for v in unpacked]
    need(all(map(isfinite, unpacked)), "nonfinite value")
    return end, key, struct.unpack(fmt, struct.pack(fmt, *unpacked))

def point(fields, lat, lon):
    x, y = (lon-30)*4, (lat-20)*4
    a, b = floor(x), floor(y)
    dx, dy = x-a, y-b

    def weight(v):
        t = b*NX+a
        s = ceil(y)*NX
        return ((v[t]*(1-dx) + v[b*NX+ceil(x)]*dx)*(1-dy) +
                (v[s+a]*(1-dx) + v[s+ceil(x)]*dx)*dy)

    out = {k: weight(fields[k]) for k in ("c", "u", "v", "cloud", "msl", "humidity")}
    u, v = out["u"], out["v"]
    out["wind"] = hypot(u, v)
    out["from"] = (degrees(atan2(u, v))+180) % 360 if u or v else None
    return out


def verify():
    client = json.loads(sys.stdin.buffer.read(131072))
    file, time, pin = SAMPLE
    path = ROOT / "docs" / "data" / file
    need(path.stat().st_size <= 13*524288, "size")
    data = path.read_bytes()
    need(sha256(data).hexdigest() == pin == client["sha256"], "digest")
    run = datetime(*time, tzinfo=timezone.utc)
    need(len(client["frames"]) == 13, "frame count")
    cursor, omitted, points = 0, 0, 0
    for i, lead in enumerate(range(9, 46, 3)):
        frame = client["frames"][i]
        need(frame["time"] == int(run.timestamp()+lead*3600)*1000, "client clock")
        need(len(frame["points"]) == len(POINTS), "point count")
        fields = {}
        mean = False
        while cursor < len(data):
            # Consume complete messages and use GRIB lead as the boundary.
            if fields and len(fields) == len(FIELDS):
                # Adjacent instantaneous and interval-mean cloud can appear in either order.
                fpos = cursor + 16 + 21 + 72
                if integer(data, fpos+7, 2) != 8:
                    break
            cursor, key, plane = decode(data, cursor, lead, run)
            if key == "mean":
                need(not mean, "duplicate mean")
                mean = True
                omitted += 1
                continue
            need(key not in fields, "duplicate field")
            fields[key] = plane
            h = sha256()
            for row in reversed(range(NY)):
                h.update(struct.pack(f"<{NX}f", *plane[row*NX:(row+1)*NX]))
            need(h.hexdigest() == frame["planes"].get(key), f"plane mismatch at {lead} {key}")
        need(set(fields) == set(frame["planes"]) == set(FIELDS.values()), "missing data")
        for coords, sample in zip(POINTS, frame["points"]):
            need([sample["lat"], sample["lon"]] == list(coords), "coordinate")
            for k, expected in point(fields, *coords).items():
                actual = sample[k]
                if expected is None:
                    need(actual is None, "calm")
                    continue
                delta = abs(actual-expected)
                if k == "from":
                    need(0 <= actual < 360 and min(delta, 360-delta) < 1e-5, "wind bearing")
                else:
                    need(delta < 1e-6, "point mismatch")
            points += 1
    need(cursor == len(data), "trailing bytes")
    # Negative controls operate on byte positions before any digest or client comparison.
    mutations = []
    for position, why in ((21+1, "NCEP"), (16+21+71, "scan"), (16+21+72+21, "time"), (None, "truncated GRIB2")):
        bad = bytearray(data[:131072])
        if position is None:
            bad = bad[:109]
        else:
            bad[position] ^= 1
        try:
            decode(bad, 0, 9, run)
        except ValueError as exc:
            need(str(exc) == why, "wrong reason")
            mutations.append(why)
        else:
            raise ValueError("unexpected acceptance")
    print(json.dumps({"file": file, "sha256": pin, "frames": 13, "points": points,
                      "matchedPlanes": 13*len(FIELDS), "matchedValues": COUNT*13*len(FIELDS),
                      "omittedMeans": omitted, "mutationsRejected": mutations}))


if __name__ == "__main__":
    verify()
