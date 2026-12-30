package local.weather.intelligence;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.res.Configuration;
import android.view.View;
import android.view.WindowInsetsController;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.ViewGroup;
import android.view.HapticFeedbackConstants;
import androidx.webkit.WebMessageCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import android.view.WindowInsets;
import android.webkit.*;
import android.widget.Button;
import android.widget.FrameLayout;
import androidx.webkit.WebViewAssetLoader;
import java.io.ByteArrayInputStream;
import java.util.Collections;
import java.util.concurrent.atomic.AtomicInteger;

public final class MainActivity extends Activity {
    private static final String ASSET_HOST = "appassets.androidplatform.net";
    private WebView browser;
    private FrameLayout container;
    private static final String HOME = "https://appassets.androidplatform.net/assets/index.html";

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        container = new FrameLayout(this);
        if (Build.VERSION.SDK_INT >= 35) {
            // One owner for the handled insets. Forward changes with zero values
            // so newer WebViews do not reserve keyboard space a second time.
            container.setOnApplyWindowInsetsListener((view,insets) -> {
                int types = WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout()
                    | WindowInsets.Type.ime();
                android.graphics.Insets pad = insets.getInsets(types);
                view.setPadding(pad.left, pad.top, pad.right, pad.bottom);
                return new WindowInsets.Builder(insets)
                    .setInsets(types, android.graphics.Insets.NONE).build();
            });
        }
        darkSurface = (getResources().getConfiguration().uiMode
            & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        setContentView(container);
        applySurface();
        if (Build.VERSION.SDK_INT >= 33) registerSystemBack();
        openDashboard();
    }

    // The dashboard is a single local page. WebView history does not include
    // dialogs or sections. Never run a page-provided command or use a URL as code.
    private static final String BACK_ACTION =
        "(()=>{" +
        "const dialog=document.querySelector('dialog[open]');" +
        "if(dialog){dialog.close();return true}" +
        "const results=document.getElementById('results');" +
        "if(results&&!results.hidden){" +
        "document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}));return true}" +
        "const history=document.querySelector('#hour-panel:not([hidden]) .hour-history[open]');" +
        "if(history&&history.getClientRects().length){" +
        "history.open=false;const header=history.querySelector('summary');" +
        "if(header)header.focus({preventScroll:true});return true}" +
        "const hour=document.querySelector('#hour-panel:not([hidden]) .square');" +
        "if(hour&&hour.getClientRects().length){hour.click();return true}" +
        "const comparison=document.querySelector('.trip-comparison[open]');" +
        "if(comparison&&comparison.getClientRects().length){" +
        "comparison.open=false;const header=comparison.querySelector('summary');if(header)header.focus();return true}" +
        "const trip=document.querySelector('.trip-planner'),launch=document.querySelector('.lab-trip');" +
        "if(trip&&trip.getClientRects().length&&launch&&launch.getAttribute('aria-expanded')==='true'){" +
        "launch.click();const target=launch.getClientRects().length?launch:document.querySelector('.lab-tools summary');" +
        "if(target&&target.getClientRects().length)target.focus();return true}" +
        "const panel=document.querySelector('.ex-settings[open]');" +
        "if(panel&&panel.getClientRects().length){" +
        "panel.open=false;const settingsSummary=panel.querySelector('summary');" +
        "if(settingsSummary)settingsSummary.focus();return true}" +
        "for(const selector of ['.ex-across[open]','.run-history[open]']){" +
        "const table=document.querySelector(selector);" +
        "if(table&&table.getClientRects().length){" +
        "table.open=false;const header=table.querySelector('summary');if(header)header.focus();return true}}" +
        "const expanded=document.querySelector('.ex-expanded .ex-full');" +
        "if(expanded){expanded.click();return true}" +
        "const home=document.querySelector('#menu [data-page=home]');" +
        "if(home&&home.getAttribute('aria-current')!=='page'){home.click();return true}" +
        "return false})()";

    private Runnable unregisterBack;
    private long backSequence;
    private boolean backPending;

    @androidx.annotation.RequiresApi(33)
    private void registerSystemBack() {
        android.window.OnBackInvokedDispatcher dispatcher = getOnBackInvokedDispatcher();
        android.window.OnBackInvokedCallback callback = this::dashboardBack;
        dispatcher.registerOnBackInvokedCallback(
            android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, callback);
        unregisterBack = () -> dispatcher.unregisterOnBackInvokedCallback(callback);
    }

    @Override @SuppressWarnings("deprecation")
    public void onBackPressed() {
        dashboardBack();
    }

    private void dashboardBack() {
        // One native gesture can consume only one local layer. A second event
        // must not queue a script behind a still unresolved WebView callback.
        if (!foreground || backPending || isFinishing() || isDestroyed()) return;
        WebView current = browser;
        if (current == null || !HOME.equals(current.getUrl())) {
            leaveDashboard();
            return;
        }
        long sequence = ++backSequence;
        backPending = true;
        current.evaluateJavascript(BACK_ACTION, handled -> {
            if (sequence != backSequence || !foreground || current != browser) return;
            backPending = false;
            if (!HOME.equals(current.getUrl()) || isFinishing() || isDestroyed()) return;
            // Only an explicit "false" means the dashboard is already at its root.
            // An unavailable renderer may produce null instead of a boolean.
            if ("false".equals(handled)) leaveDashboard();
        });
    }

    private void leaveDashboard() {
        // Keep a launcher-root task resumable. Do not background a caller's task.
        if (!isTaskRoot() || !moveTaskToBack(false)) finishAfterTransition();
    }

    private static boolean credit(String url) {
        return "https://open-meteo.com/".equals(url)
            || "https://github.com/MURAD135".equals(url)
            || "https://www.geonames.org/".equals(url)
            || "https://creativecommons.org/licenses/by/4.0/".equals(url)
            || "https://atmosphere.copernicus.eu/".equals(url)
            || "https://open-meteo.com/en/docs/air-quality-api".equals(url);
    }

    private static boolean endpoint(Uri uri) {
        String authority = uri.getEncodedAuthority();
        String path = uri.getEncodedPath();
        return ("api.open-meteo.com".equals(authority) && "/v1/forecast".equals(path))
            || ("geocoding-api.open-meteo.com".equals(authority) && "/v1/search".equals(path))
            || ("ensemble-api.open-meteo.com".equals(authority) && "/v1/ensemble".equals(path))
            || ("marine-api.open-meteo.com".equals(authority) && "/v1/marine".equals(path))
            || ("air-quality-api.open-meteo.com".equals(authority) && "/v1/air-quality".equals(path));
    }

    private static WebResourceResponse denied() {
        return new WebResourceResponse("text/plain", "UTF-8", 403, "Forbidden",
            Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
    }

    private boolean foreground;
    private long lastTick = -1000L;
    private int qaRequests, qaAccepted;
    // Count accepted provider dispatch attempts, including failed deliveries. No URLs are retained.
    private final AtomicInteger qaProviderAttempts = BuildConfig.FEEDBACK_PROBE ? new AtomicInteger() : null;
    private int qaTransportErrors, qaHttpErrors, qaLocalErrors, qaRendererExits;

    // QA-only, activity-lifetime counters for the native handoff. No page values,
    // timestamps, IDs or location. Android accepting a request does not prove motion.
    @Override public void dump(String prefix, java.io.FileDescriptor fd,
            java.io.PrintWriter writer, String[] args) {
        if (BuildConfig.FEEDBACK_PROBE && args != null
                && args.length == 1 && "weather-feedback".equals(args[0])) {
            writer.println("weather-feedback requests=" + qaRequests + " accepted=" + qaAccepted);
            return;
        }
        if (BuildConfig.FEEDBACK_PROBE && args != null
                && args.length == 1 && "weather-health".equals(args[0])) {
            writer.println("weather-health transport=" + qaTransportErrors + " http=" + qaHttpErrors
                + " local=" + qaLocalErrors + " renderer=" + qaRendererExits);
            return;
        }
        if (BuildConfig.FEEDBACK_PROBE && args != null
                && args.length == 1 && "weather-network".equals(args[0])) {
            writer.println("weather-network attempts=" + qaProviderAttempts.get());
            return;
        }
        super.dump(prefix, fd, writer, args);
    }

    private void attachTicks(WebView view) {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return;
        final String origin = "https://" + ASSET_HOST;
        WebViewCompat.addWebMessageListener(view, "WeatherTicks", Collections.singleton(origin),
            (sender, message, source, mainFrame, reply) -> {
                if (!mainFrame || sender != browser || !foreground || !sender.hasWindowFocus()
                        || !sender.isShown() || !sender.isHapticFeedbackEnabled()
                        || !HOME.equals(sender.getUrl()) || !"https".equals(source.getScheme())
                        || !ASSET_HOST.equals(source.getHost())
                        || (source.getPort() != -1 && source.getPort() != 443)
                        || message.getType() != WebMessageCompat.TYPE_STRING) return;
                String kind = message.getData();
                if (!"time".equals(kind) && !"wind".equals(kind)) return;
                long now = android.os.SystemClock.uptimeMillis();
                if (now - lastTick < 80) return;
                lastTick = now;
                int effect = HapticFeedbackConstants.CLOCK_TICK;
                if (Build.VERSION.SDK_INT >= 34) {
                    effect = "time".equals(kind) ? HapticFeedbackConstants.SEGMENT_FREQUENT_TICK
                                                : HapticFeedbackConstants.SEGMENT_TICK;
                }
                // Let Android decide whether this effect is supported and enabled.
                boolean accepted = sender.performHapticFeedback(effect);
                if (BuildConfig.FEEDBACK_PROBE) {
                    qaRequests++;
                    if (accepted) qaAccepted++;
                }
            });
    }

    private boolean darkSurface;

    // Preserve the existing WebView, scroll and form state on resize/rotation.
    // Locale, night mode, font scale and density still use normal recreation.
    @Override public void onConfigurationChanged(Configuration next) {
        super.onConfigurationChanged(next);
        if (browser != null) browser.invalidate();
        container.requestApplyInsets();
        applySurface();
    }

    // The only permitted input is a light/dark choice from the local top page.
    // No CSS, arbitrary colors, URLs, page data or native reply are exchanged.
    private void attachAppearance(WebView view) {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return;
        WebViewCompat.addWebMessageListener(view, "WeatherAppearance",
            Collections.singleton("https://" + ASSET_HOST),
            (sender, message, source, mainFrame, reply) -> {
                if (!mainFrame || sender != browser || !HOME.equals(sender.getUrl())
                        || !"https".equals(source.getScheme())
                        || !ASSET_HOST.equals(source.getEncodedAuthority())
                        || message.getType() != WebMessageCompat.TYPE_STRING
                        || isDestroyed() || isFinishing()) return;
                String value = message.getData();
                if (!"light".equals(value) && !"dark".equals(value)) return;
                boolean dark = "dark".equals(value);
                if (dark == darkSurface) return;
                darkSurface = dark;
                if (foreground) applySurface();
            });
    }

    @SuppressWarnings("deprecation")
    private void applySurface() {
        int color = darkSurface ? 0xff0c1525 : 0xfff1f5fb;
        container.setBackgroundColor(color);
        if (browser != null) browser.setBackgroundColor(color);
        // Android 15+ draws these regions over the inset padding itself.
        if (Build.VERSION.SDK_INT < 35) {
            getWindow().setStatusBarColor(color);
            getWindow().setNavigationBarColor(color);
        }
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController bars = getWindow().getInsetsController();
            if (bars == null) return;
            int mask = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            bars.setSystemBarsAppearance(darkSurface ? 0 : mask, mask);
        } else {
            View decor = getWindow().getDecorView();
            int mask = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            int flags = decor.getSystemUiVisibility();
            decor.setSystemUiVisibility(darkSurface ? flags & ~mask : flags | mask);
        }
    }

    private boolean createDashboard() {
        try {
            WebView.setWebContentsDebuggingEnabled(false);
            browser = new WebView(this);
            return true;
        } catch (android.util.AndroidRuntimeException | UnsupportedOperationException missing) {
            // Static OEM WebViews may be usable even without package metadata.
            // Only show a native alternative after a real initialization failure.
            if (WebView.getCurrentWebViewPackage() != null) throw missing;
            showRetry(R.string.webview_required);
            return false;
        }
    }

    private void openDashboard() {
        if (!createDashboard()) return;
        // Web contents are user locations. They aren't form data to persist
        // through Android's autofill or automatic activity-state snapshots.
        browser.setImportantForAutofill(WebView.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        browser.setSaveEnabled(false);
        WebSettings settings = browser.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setGeolocationEnabled(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSupportZoom(true);
        settings.setBuiltInZoomControls(true);
        settings.setDisplayZoomControls(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSafeBrowsingEnabled(true);
        browser.setDownloadListener((url, agent, disposition, mime, length) -> { });
        browser.setWebChromeClient(new WebChromeClient() {
            @Override public void onPermissionRequest(PermissionRequest request) {
                request.deny();
            }
            @Override public void onGeolocationPermissionsShowPrompt(String origin,
                    GeolocationPermissions.Callback callback) {
                callback.invoke(origin, false, false);
            }
        });
        CookieManager.getInstance().setAcceptCookie(false);
        WebViewAssetLoader loader = new WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this)).build();
        browser.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (!"GET".equals(request.getMethod()) || !"https".equals(uri.getScheme())
                        || request.isRedirect()) return denied();
                if (request.isForMainFrame() && !HOME.equals(uri.toString())) return denied();
                if (endpoint(uri)) {
                    if (BuildConfig.FEEDBACK_PROBE) qaProviderAttempts.incrementAndGet();
                    return null;
                }
                String path = uri.getEncodedPath();
                if (!ASSET_HOST.equals(uri.getEncodedAuthority()) || path == null ||
                        !path.startsWith("/assets/") || path.contains("..") ||
                        path.indexOf('%') >= 0 || path.indexOf('\\') >= 0) return denied();
                if ("/assets/wi_notices.txt".equals(path)) {
                    if (request.isForMainFrame() || uri.getEncodedQuery() != null
                            || uri.getEncodedFragment() != null) return denied();
                    return new WebResourceResponse("text/plain", "UTF-8", 200, "OK",
                        Collections.singletonMap("X-Content-Type-Options", "nosniff"),
                        getResources().openRawResource(R.raw.wi_notices));
                }
                if (path.startsWith("/assets/noaa/")) {
                    if (uri.getEncodedQuery() != null || uri.getEncodedFragment() != null
                            || Nomads.upstream(path, java.time.Instant.now()) == null) return denied();
                    if (BuildConfig.FEEDBACK_PROBE) qaProviderAttempts.incrementAndGet();
                    byte[] data = Nomads.fetch(path);
                    java.util.Map<String,String> headers = new java.util.HashMap<>();
                    headers.put("Cache-Control", "no-store");
                    headers.put("X-Content-Type-Options", "nosniff");
                    if (data == null) return new WebResourceResponse("text/plain", "UTF-8",
                        503, "Unavailable", headers, new ByteArrayInputStream(new byte[0]));
                    return new WebResourceResponse("application/octet-stream", null,
                        200, "OK", headers, new ByteArrayInputStream(data));
                }
                WebResourceResponse asset = loader.shouldInterceptRequest(uri);
                if (asset != null && path.endsWith(".js")) {
                    if (asset.getData() == null) return denied();
                    asset.setMimeType("text/javascript");
                    asset.setEncoding("UTF-8");
                    // The page's meta CSP does not govern a dedicated worker.
                    asset.setResponseHeaders(Collections.singletonMap("Content-Security-Policy",
                        "default-src 'none'; script-src 'self'; connect-src 'self'"));
                }
                if (asset != null && (path.endsWith(".grb2") || path.endsWith(".bin"))) {
                    if (asset.getData() == null) return denied();
                    asset.setMimeType("application/octet-stream");
                    asset.setEncoding(null);
                }
                // A missing bundled resource must never fall through to a remote server.
                return asset == null ? denied() : asset;
            }
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest request) {
                String url = request.getUrl().toString();
                if (!request.isForMainFrame() || request.isRedirect()) return true;
                if (HOME.equals(url)) return false;
                if (v != browser || !foreground || !HOME.equals(v.getUrl())) return true;
                if (request.hasGesture() && credit(url)) {
                    try { startActivity(new Intent(Intent.ACTION_VIEW, request.getUrl())); }
                    catch (ActivityNotFoundException unavailable) { /* Stay on the weather dashboard. */ }
                }
                return true;
            }
            @Override public void onReceivedError(WebView v, WebResourceRequest request,
                    WebResourceError error) {
                resourceFailure(v, request, false);
            }
            @Override public void onReceivedHttpError(WebView v, WebResourceRequest request,
                    WebResourceResponse response) {
                resourceFailure(v, request, true);
            }
            @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail detail) {
                if (v == browser) {
                    if (BuildConfig.FEEDBACK_PROBE) qaRendererExits++;
                    showRecovery(v);
                }
                return true;
            }
        });
        container.addView(browser, ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT);
        container.requestApplyInsets();
        applySurface();
        attachAppearance(browser);
        attachTicks(browser);
        browser.loadUrl(HOME);
    }

    private void resourceFailure(WebView v, WebResourceRequest request, boolean http) {
        if (v != browser) return;
        if (request.isForMainFrame() && HOME.equals(request.getUrl().toString())) {
            if (BuildConfig.FEEDBACK_PROBE) qaLocalErrors++;
            // Do not destroy the live view inside a load callback. If this view
            // has since gone away, the identity check below discards this task.
            container.post(() -> showRecovery(v));
        } else if (BuildConfig.FEEDBACK_PROBE && endpoint(request.getUrl())) {
            // Never record URLs, locations or wall-clock times. API errors belong
            // to the in-page cache and retry UI, not the native recovery screen.
            if (http) qaHttpErrors++;
            else qaTransportErrors++;
        }
    }

    private void showRecovery(WebView failed) {
        if (failed != browser) return;
        detach(failed);
        showRetry(R.string.retry_view);
    }

    private void showRetry(@androidx.annotation.StringRes int message) {
        if (isFinishing() || isDestroyed()) return;
        // One explicit action, even after repeated failures. No reload loop.
        Button retry = new Button(this);
        retry.setText(message);
        retry.setAllCaps(false);
        retry.setOnClickListener(button -> {
            if (!foreground || isFinishing() || isDestroyed() || browser != null
                    || button.getParent() != container || !button.isEnabled()) return;
            button.setEnabled(false);
            container.removeView(button);
            openDashboard();
        });
        FrameLayout.LayoutParams layout = new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT,
            android.view.Gravity.CENTER);
        container.addView(retry, layout);
        retry.requestFocus();
    }

    private void detach(WebView old) {
        if (browser == old) {
            ++backSequence;
            backPending = false;
            browser = null;
        }
        if (old.getParent() instanceof ViewGroup) ((ViewGroup)old.getParent()).removeView(old);
        old.destroy();
    }
    @Override protected void onPause() {
        foreground = false;
        ++backSequence;
        backPending = false;
        if (browser != null) browser.onPause();
        super.onPause();
    }
    @Override protected void onResume() {
        super.onResume();
        foreground = true;
        applySurface();
        if (browser != null) browser.onResume();
    }
    @Override protected void onDestroy() {
        if (unregisterBack != null) {
            unregisterBack.run();
            unregisterBack = null;
        }
        if (browser != null) detach(browser);
        super.onDestroy();
    }
}
