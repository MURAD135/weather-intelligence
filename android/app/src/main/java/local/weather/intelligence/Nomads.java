package local.weather.intelligence;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.CookieHandler;
import java.net.URL;
import java.time.DateTimeException;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.time.format.ResolverStyle;
import java.util.Locale;
import java.util.concurrent.Future;
import java.util.concurrent.SynchronousQueue;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import javax.net.ssl.HttpsURLConnection;

/** Single-purpose, bounded NOMADS transport. Never accepts a caller-supplied URL. */
final class Nomads {
    private Nomads() {}
    private static final Pattern PATH = Pattern.compile(
        "/assets/noaa/(W|R|A|1000|925|850|700|500|300|250|200)/([0-9]{8})(00|06|12|18)/(006|009|012|015|018)");
    private static final DateTimeFormatter STAMP = DateTimeFormatter
        .ofPattern("uuuuMMddHH", Locale.ROOT).withResolverStyle(ResolverStyle.STRICT);
    private static final int LIMIT = 1_048_576;
    private static final long TIME = TimeUnit.SECONDS.toNanos(12);
    private static final long INTERVAL = TimeUnit.SECONDS.toNanos(11);
    // A slow DNS lookup must not cause a queue or an accumulation of network threads.
    private static final ThreadPoolExecutor WORKER = new ThreadPoolExecutor(
        0, 1, 10, TimeUnit.SECONDS, new SynchronousQueue<>());
    private static boolean started;
    private static long previous;

    static synchronized boolean reserve(long now) {
        if (started && now - previous < INTERVAL) return false;
        previous = now;
        started = true;
        return true;
    }

    static String upstream(String path, Instant now) {
        if (path == null || path.length() > 40) return null;
        Matcher m = PATH.matcher(path);
        if (!m.matches()) return null;
        String profile = m.group(1), day = m.group(2), hour = m.group(3);
        Instant run;
        try { run = LocalDateTime.parse(day + hour, STAMP).toInstant(ZoneOffset.UTC); }
        catch (DateTimeException invalid) { return null; }
        if (run.isAfter(now) || run.isBefore(now.minusSeconds(48 * 3600L))) return null;
        if (profile.equals("A")) {
            return "https://nomads.ncep.noaa.gov/cgi-bin/filter_gefs_chem_0p25.pl?dir=%2Fgefs."
                + day + "%2F" + hour + "%2Fchem%2Fpgrb2ap25&file=gefs.chem.t" + hour + "z.a2d_0p25.f"
                + m.group(4) + ".grib2&lev_surface=on&var_PMTF=on&var_PMTC=on&subregion=&leftlon=30&rightlon=62&toplat=44&bottomlat=20";
        }
        boolean regional = profile.equals("R");
        String res = regional ? "0p25" : "1p00";
        String levels = regional || profile.equals("W")
            ? "&lev_10_m_above_ground=on&lev_2_m_above_ground=on"
            : "&lev_" + profile + "_mb=on&var_HGT=on";
        if (regional) levels += "&lev_mean_sea_level=on&lev_entire_atmosphere=on&var_PRMSL=on&var_VIS=on&var_DPT=on&var_GUST=on&var_CAPE=on&var_TCDC=on&var_CIN=on&var_PRATE=on&var_WEASD=on&var_APCP=on";
        String box = regional ? "&subregion=&leftlon=30&rightlon=62&toplat=44&bottomlat=20"
            : "&subregion=&leftlon=0&rightlon=359&toplat=90&bottomlat=-90";
        return "https://nomads.ncep.noaa.gov/cgi-bin/filter_gfs_" + res
            + ".pl?dir=%2Fgfs." + day + "%2F" + hour + "%2Fatmos&file=gfs.t" + hour
            + "z.pgrb2." + res + ".f" + m.group(4) + levels
            + "&lev_surface=on&var_UGRD=on&var_VGRD=on&var_TMP=on&var_PRES=on&var_RH=on" + box;
    }

    private static int remaining(long deadline) throws IOException {
        long nanos = deadline - System.nanoTime();
        if (nanos <= 0 || Thread.currentThread().isInterrupted()) throw new IOException();
        return (int)Math.max(1, TimeUnit.NANOSECONDS.toMillis(nanos));
    }

    static byte[] body(InputStream in, long expected, long deadline) throws IOException {
        if (expected > LIMIT || expected < -1 || expected == 0) throw new IOException();
        ByteArrayOutputStream bytes = new ByteArrayOutputStream(expected > 0 ? (int)expected : 8192);
        byte[] block = new byte[8192];
        while (true) {
            remaining(deadline);
            int count = in.read(block, 0, Math.min(block.length, LIMIT + 1 - bytes.size()));
            if (count < 0) break;
            if (count == 0 || count > LIMIT - bytes.size()) throw new IOException();
            bytes.write(block, 0, count);
        }
        if (expected >= 0 && bytes.size() != expected) throw new IOException();
        byte[] b = bytes.toByteArray();
        int n = b.length;
        // The app validates each GRIB2 message, field contract and cycle independently.
        if (n < 20 || b[0] != 'G' || b[1] != 'R' || b[2] != 'I' || b[3] != 'B'
            || b[7] != 2 || b[n-4] != '7' || b[n-3] != '7' || b[n-2] != '7' || b[n-1] != '7')
            throw new IOException();
        remaining(deadline);
        return b;
    }

    private static byte[] transfer(String url, long end) throws IOException {
        if (CookieHandler.getDefault() != null) throw new IOException();
        HttpsURLConnection c = (HttpsURLConnection)new URL(url).openConnection();
        try {
            c.setInstanceFollowRedirects(false);
            c.setUseCaches(false);
            c.setRequestMethod("GET");
            c.setRequestProperty("Accept-Encoding", "identity");
            c.setRequestProperty("User-Agent", "WeatherIntelligence/0.4 QA");
            c.setConnectTimeout(Math.min(5000, remaining(end)));
            c.setReadTimeout(remaining(end));
            if (!reserve(System.nanoTime()) || c.getResponseCode() != 200) throw new IOException();
            if (c.getContentEncoding() != null && !"identity".equalsIgnoreCase(c.getContentEncoding()))
                throw new IOException();
            remaining(end);
            try (InputStream in = c.getInputStream()) {
                return body(in, c.getContentLengthLong(), end);
            }
        } finally { c.disconnect(); }
    }

    static byte[] fetch(String path) {
        final long end = System.nanoTime() + TIME;
        String url = upstream(path, Instant.now());
        if (url == null) return null;
        Future<byte[]> active = null;
        try {
            active = WORKER.submit(() -> transfer(url, end));
            byte[] value = active.get(remaining(end), TimeUnit.MILLISECONDS);
            remaining(end);
            return value;
        } catch (InterruptedException stopped) {
            Thread.currentThread().interrupt();
            return null;
        } catch (Exception unavailable) {
            return null;
        } finally {
            if (active != null && !active.isDone()) active.cancel(true);
        }
    }
}
