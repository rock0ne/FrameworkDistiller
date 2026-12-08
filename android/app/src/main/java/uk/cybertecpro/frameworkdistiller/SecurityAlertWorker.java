package uk.cybertecpro.frameworkdistiller;

import android.content.Context;
import android.content.SharedPreferences;
import androidx.annotation.NonNull;
import androidx.work.Constraints;
import androidx.work.Data;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.ExistingWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.OneTimeWorkRequest;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import androidx.work.Worker;
import androidx.work.WorkerParameters;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.text.ParseException;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Date;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.TimeZone;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Background security alert worker (1.0.7): runs every 30 minutes via AndroidX WorkManager,
 * even when the app is closed. Fetches only CISA KEV and (when enabled) recent NVD CRITICAL
 * CVEs over HTTPS, marks current items seen on activation so old ones never fire, and posts
 * at most 5 alerts per check (exploited items first) through {@link AppNotifyPlugin}.
 */
public class SecurityAlertWorker extends Worker {
    static final String WORK_NAME = "fd_security_alerts_periodic";
    static final String SEED_WORK_NAME = "fd_security_alerts_seed";
    static final String PREFS_NAME = "fd_security_alerts";
    static final String KEY_MODE = "mode";
    static final String KEY_SEEN = "seen_ids";
    static final String KEY_BASELINE_NEEDED = "baseline_needed";
    static final String INPUT_SEED_ONLY = "seed_only";

    static final String MODE_OFF = "off";
    static final String MODE_KEV = "kev";
    static final String MODE_KEV_CRITICAL = "kev_critical";

    static final int INTERVAL_MINUTES = 30;
    static final int MAX_ALERTS_PER_CHECK = 5;
    static final int MAX_SEEN_IDS = 2000;
    static final int MAX_BYTES = 5 * 1024 * 1024;
    static final int MAX_REDIRECTS = 5;

    static final String CISA_KEV_URL =
        "https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json";
    static final String NVD_CVE_BASE_URL = "https://services.nvd.nist.gov/rest/json/cves/2.0";

    public SecurityAlertWorker(@NonNull Context context, @NonNull WorkerParameters params) {
        super(context, params);
    }

    static String normalizeMode(String raw) {
        if (MODE_KEV.equals(raw)) return MODE_KEV;
        if (MODE_KEV_CRITICAL.equals(raw)) return MODE_KEV_CRITICAL;
        return MODE_OFF;
    }

    /**
     * Saves the alert mode, merges any currently known item keys from the web side, and
     * schedules or cancels the 30-minute WorkManager job. Turning alerts on (or upgrading
     * from KEV-only to KEV + critical) triggers a silent baseline pass so old items never fire.
     */
    static void configure(Context ctx, String rawMode, List<String> seedIds) {
        String mode = normalizeMode(rawMode);
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String prevMode = normalizeMode(prefs.getString(KEY_MODE, MODE_OFF));

        LinkedHashSet<String> seen = loadSeen(prefs);
        if (seedIds != null) {
            for (String id : seedIds) {
                if (id != null && !id.trim().isEmpty()) seen.add(id.trim());
            }
        }

        WorkManager wm = WorkManager.getInstance(ctx);
        if (MODE_OFF.equals(mode)) {
            prefs.edit()
                .putString(KEY_MODE, MODE_OFF)
                .putBoolean(KEY_BASELINE_NEEDED, false)
                .putString(KEY_SEEN, serializeSeen(seen))
                .apply();
            wm.cancelUniqueWork(WORK_NAME);
            wm.cancelUniqueWork(SEED_WORK_NAME);
            return;
        }

        boolean needsBaseline =
            prefs.getBoolean(KEY_BASELINE_NEEDED, false)
                || MODE_OFF.equals(prevMode)
                || (MODE_KEV.equals(prevMode) && MODE_KEV_CRITICAL.equals(mode));

        prefs.edit()
            .putString(KEY_MODE, mode)
            .putBoolean(KEY_BASELINE_NEEDED, needsBaseline)
            .putString(KEY_SEEN, serializeSeen(seen))
            .apply();

        Constraints net = new Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED)
            .build();

        PeriodicWorkRequest periodic = new PeriodicWorkRequest.Builder(
            SecurityAlertWorker.class,
            INTERVAL_MINUTES,
            TimeUnit.MINUTES
        )
            .setConstraints(net)
            .build();
        wm.enqueueUniquePeriodicWork(WORK_NAME, ExistingPeriodicWorkPolicy.UPDATE, periodic);

        if (needsBaseline) {
            OneTimeWorkRequest seedWork = new OneTimeWorkRequest.Builder(SecurityAlertWorker.class)
                .setConstraints(net)
                .setInputData(new Data.Builder().putBoolean(INPUT_SEED_ONLY, true).build())
                .build();
            wm.enqueueUniqueWork(SEED_WORK_NAME, ExistingWorkPolicy.REPLACE, seedWork);
        }
    }

    @NonNull
    @Override
    public Result doWork() {
        Context ctx = getApplicationContext();
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String mode = normalizeMode(prefs.getString(KEY_MODE, MODE_OFF));
        if (MODE_OFF.equals(mode)) return Result.success();

        boolean seedOnly = getInputData().getBoolean(INPUT_SEED_ONLY, false)
            || prefs.getBoolean(KEY_BASELINE_NEEDED, false);

        List<Candidate> all = new ArrayList<>();
        boolean kevOk = false;
        try {
            all.addAll(fetchCisaKev());
            kevOk = true;
        } catch (Exception ignored) {
            // Retry if the primary feed could not be reached.
        }

        boolean nvdOk = true;
        if (MODE_KEV_CRITICAL.equals(mode)) {
            nvdOk = false;
            try {
                all.addAll(fetchNvdCritical());
                nvdOk = true;
            } catch (Exception ignored) {
                // Keep KEV alerts working even if NVD is temporarily rate-limited.
            }
        }

        if (!kevOk && (!MODE_KEV_CRITICAL.equals(mode) || !nvdOk)) {
            return Result.retry();
        }

        // Exploited items first, then newest publish timestamp.
        Collections.sort(all, (a, b) -> {
            if (a.exploited != b.exploited) return a.exploited ? -1 : 1;
            return Long.compare(b.publishedAt, a.publishedAt);
        });

        // Deduplicate by CVE ID so an exploited CVE is never notified twice as critical.
        Map<String, Candidate> deduped = new LinkedHashMap<>();
        for (Candidate c : all) {
            if (!deduped.containsKey(c.cveId)) deduped.put(c.cveId, c);
        }
        List<Candidate> ordered = new ArrayList<>(deduped.values());

        LinkedHashSet<String> seen = loadSeen(prefs);
        if (seedOnly) {
            for (Candidate c : ordered) seen.add(c.key);
            boolean completeBaseline = kevOk && nvdOk;
            prefs.edit()
                .putString(KEY_SEEN, serializeSeen(seen))
                .putBoolean(KEY_BASELINE_NEEDED, !completeBaseline)
                .apply();
            return Result.success();
        }

        List<Candidate> toNotify = new ArrayList<>();
        for (Candidate c : ordered) {
            if (!seen.contains(c.key) && toNotify.size() < MAX_ALERTS_PER_CHECK) {
                toNotify.add(c);
            }
        }

        for (Candidate c : ordered) seen.add(c.key);
        prefs.edit().putString(KEY_SEEN, serializeSeen(seen)).apply();

        if (!toNotify.isEmpty() && AppNotifyPlugin.canPostNotifications(ctx)) {
            for (Candidate c : toNotify) {
                int notifId = 2000 + ((c.key.hashCode() & 0x7fffffff) % 50000);
                AppNotifyPlugin.postSecurityAlert(ctx, notifId, c.title, c.body, c.itemId, c.cveId, c.link);
            }
        }
        return Result.success();
    }

    private List<Candidate> fetchCisaKev() throws Exception {
        String raw = fetchHttpsText(CISA_KEV_URL);
        JSONObject root = new JSONObject(raw);
        JSONArray arr = root.optJSONArray("vulnerabilities");
        if (arr == null) return Collections.emptyList();

        List<Candidate> list = new ArrayList<>();
        for (int i = 0; i < arr.length(); i++) {
            JSONObject v = arr.optJSONObject(i);
            if (v == null) continue;
            String cve = v.optString("cveID", "").trim().toUpperCase(Locale.US);
            if (cve.isEmpty()) continue;

            long published = parseIsoDate(v.optString("dateAdded", ""));
            String vendor = v.optString("vendorProject", "").trim();
            String product = v.optString("product", "").trim();
            String name = v.optString("vulnerabilityName", "").trim();
            String desc = v.optString("shortDescription", "").trim();
            String action = v.optString("requiredAction", "").trim();

            String label = !name.isEmpty() ? name : (vendor + " " + product).trim();
            String title = "EXPLOITED: " + cve + (label.isEmpty() ? "" : " — " + label);
            String body = !desc.isEmpty() ? desc : action;
            String link = "https://nvd.nist.gov/vuln/detail/" + cve;

            list.add(new Candidate("EXPLOITED:" + cve, "sec:cisa-kev|" + cve, cve, true, published, title, body, link));
        }

        Collections.sort(list, (a, b) -> Long.compare(b.publishedAt, a.publishedAt));
        return list.size() > 80 ? list.subList(0, 80) : list;
    }

    private List<Candidate> fetchNvdCritical() throws Exception {
        long now = System.currentTimeMillis();
        long weekAgo = now - 7L * 24 * 60 * 60 * 1000;
        SimpleDateFormat fmt = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
        fmt.setTimeZone(TimeZone.getTimeZone("UTC"));
        String url = NVD_CVE_BASE_URL
            + "?pubStartDate=" + fmt.format(new Date(weekAgo))
            + "&pubEndDate=" + fmt.format(new Date(now))
            + "&cvssV3Severity=CRITICAL&resultsPerPage=40";

        String raw = fetchHttpsText(url);
        JSONObject root = new JSONObject(raw);
        JSONArray arr = root.optJSONArray("vulnerabilities");
        if (arr == null) return Collections.emptyList();

        List<Candidate> list = new ArrayList<>();
        for (int i = 0; i < arr.length(); i++) {
            JSONObject wrapper = arr.optJSONObject(i);
            JSONObject cveObj = wrapper != null ? wrapper.optJSONObject("cve") : null;
            if (cveObj == null) continue;
            String cve = cveObj.optString("id", "").trim().toUpperCase(Locale.US);
            if (cve.isEmpty()) continue;

            long published = parseIsoDate(cveObj.optString("published", ""));
            String desc = extractEnglishDesc(cveObj.optJSONArray("descriptions"));
            String title = "CRITICAL: " + cve;
            String body = desc.isEmpty() ? "Critical vulnerability published in NVD." : desc;
            String link = "https://nvd.nist.gov/vuln/detail/" + cve;

            list.add(new Candidate("CRITICAL:" + cve, "sec:nvd-cve|" + cve, cve, false, published, title, body, link));
        }
        return list;
    }

    private static String extractEnglishDesc(JSONArray descs) {
        if (descs == null) return "";
        String fallback = "";
        for (int i = 0; i < descs.length(); i++) {
            JSONObject d = descs.optJSONObject(i);
            if (d == null) continue;
            String val = d.optString("value", "").trim();
            if (val.isEmpty()) continue;
            if ("en".equalsIgnoreCase(d.optString("lang", ""))) return val;
            if (fallback.isEmpty()) fallback = val;
        }
        return fallback;
    }

    /** HTTPS-only fetch with manual redirect checks and 5 MB response cap. */
    private static String fetchHttpsText(String startUrl) throws IOException {
        URL current = new URL(startUrl);
        for (int hop = 0; ; hop++) {
            if (!"https".equalsIgnoreCase(current.getProtocol())) {
                throw new IOException("Only HTTPS URLs are allowed.");
            }
            HttpURLConnection conn = (HttpURLConnection) current.openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(20000);
            conn.setRequestProperty("Accept", "application/json");
            conn.setRequestProperty("User-Agent", "FrameworkDistiller/1.0 (Security alerts)");
            try {
                int code = conn.getResponseCode();
                if (code >= 300 && code < 400) {
                    String loc = conn.getHeaderField("Location");
                    if (loc == null || loc.isEmpty() || hop >= MAX_REDIRECTS) {
                        throw new IOException("Too many redirects.");
                    }
                    current = new URL(current, loc);
                    continue;
                }
                if (code < 200 || code >= 300) {
                    throw new IOException("HTTP " + code);
                }
                int len = conn.getContentLength();
                if (len > MAX_BYTES) throw new IOException("Response exceeds 5 MB limit.");
                try (InputStream in = conn.getInputStream();
                     ByteArrayOutputStream out = new ByteArrayOutputStream()) {
                    byte[] buf = new byte[16384];
                    int total = 0;
                    int n;
                    while ((n = in.read(buf)) > 0) {
                        total += n;
                        if (total > MAX_BYTES) throw new IOException("Response exceeds 5 MB limit.");
                        out.write(buf, 0, n);
                    }
                    return out.toString(StandardCharsets.UTF_8.name());
                }
            } finally {
                conn.disconnect();
            }
        }
    }

    private static long parseIsoDate(String raw) {
        if (raw == null || raw.trim().isEmpty()) return 0L;
        String s = raw.trim();
        String[] patterns = {
            "yyyy-MM-dd'T'HH:mm:ss.SSS'Z'",
            "yyyy-MM-dd'T'HH:mm:ss.SSS",
            "yyyy-MM-dd'T'HH:mm:ss'Z'",
            "yyyy-MM-dd'T'HH:mm:ss",
            "yyyy-MM-dd"
        };
        for (String p : patterns) {
            try {
                SimpleDateFormat f = new SimpleDateFormat(p, Locale.US);
                f.setTimeZone(TimeZone.getTimeZone("UTC"));
                Date d = f.parse(s);
                if (d != null) return d.getTime();
            } catch (ParseException ignored) {
                // try next pattern
            }
        }
        return 0L;
    }

    private static LinkedHashSet<String> loadSeen(SharedPreferences prefs) {
        LinkedHashSet<String> set = new LinkedHashSet<>();
        String saved = prefs.getString(KEY_SEEN, "");
        if (saved != null && !saved.isEmpty()) {
            for (String line : saved.split("\n")) {
                String trimmed = line.trim();
                if (!trimmed.isEmpty()) set.add(trimmed);
            }
        }
        return set;
    }

    private static String serializeSeen(LinkedHashSet<String> set) {
        List<String> list = new ArrayList<>(set);
        int start = Math.max(0, list.size() - MAX_SEEN_IDS);
        StringBuilder sb = new StringBuilder();
        for (int i = start; i < list.size(); i++) {
            if (i > start) sb.append('\n');
            sb.append(list.get(i));
        }
        return sb.toString();
    }

    private static final class Candidate {
        final String key;
        final String itemId;
        final String cveId;
        final boolean exploited;
        final long publishedAt;
        final String title;
        final String body;
        final String link;

        Candidate(String key, String itemId, String cveId, boolean exploited, long publishedAt, String title, String body, String link) {
            this.key = key;
            this.itemId = itemId;
            this.cveId = cveId;
            this.exploited = exploited;
            this.publishedAt = publishedAt;
            this.title = title;
            this.body = body;
            this.link = link;
        }
    }
}
