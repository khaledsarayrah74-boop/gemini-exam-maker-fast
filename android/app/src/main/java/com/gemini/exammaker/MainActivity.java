package com.gemini.exammaker;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.Insets;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

public class MainActivity extends Activity {

    private static final String PREFS_NAME = "GeminiExamPrefs";
    private static final String KEY_WEBAPP_URL = "webapp_url";
    private static final String KEY_THEME_ID = "theme_id";
    private static final String KEY_THEME_STATUS = "theme_status";
    private static final String KEY_THEME_NAV = "theme_nav";
    private static final String KEY_THEME_BG = "theme_bg";
    private static final String KEY_THEME_BAR = "theme_bar";
    private static final String KEY_THEME_BAR_BTN = "theme_bar_btn";
    private static final String KEY_THEME_LIGHT_BARS = "theme_light_bars";
    private static final String LOCAL_HOME = "file:///android_asset/index.html";

    private LinearLayout root;
    private LinearLayout remoteBar;
    private Button homeBtn;
    private Button reloadBtn;
    private TextView titleView;
    private WebView webView;
    private ProgressBar progressBar;
    private SharedPreferences prefs;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);

        root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setLayoutParams(new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.MATCH_PARENT
        ));

        // Compact native bar shown only when viewing an external Google Apps Script Web App URL
        remoteBar = new LinearLayout(this);
        remoteBar.setOrientation(LinearLayout.HORIZONTAL);
        remoteBar.setGravity(Gravity.CENTER_VERTICAL);
        int padH = dp(12);
        int padV = dp(8);
        remoteBar.setPadding(padH, padV, padH, padV);
        remoteBar.setVisibility(View.GONE);

        homeBtn = makeBarButton("الرئيسية");
        homeBtn.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                webView.loadUrl(LOCAL_HOME);
            }
        });

        titleView = new TextView(this);
        titleView.setText("صانع امتحانات Google Forms");
        titleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        titleView.setTypeface(null, Typeface.BOLD);
        titleView.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams titleLp = new LinearLayout.LayoutParams(
                0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f);
        titleView.setLayoutParams(titleLp);

        reloadBtn = makeBarButton("تحديث");
        reloadBtn.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                webView.reload();
            }
        });

        remoteBar.addView(homeBtn);
        remoteBar.addView(titleView);
        remoteBar.addView(reloadBtn);

        progressBar = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progressBar.setLayoutParams(new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, dp(3)));
        progressBar.setMax(100);
        progressBar.setVisibility(View.GONE);

        webView = new WebView(this);
        webView.setLayoutParams(new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f));

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);

        CookieManager cookieManager = CookieManager.getInstance();
        cookieManager.setAcceptCookie(true);
        cookieManager.setAcceptThirdPartyCookies(webView, true);

        webView.addJavascriptInterface(new AndroidBridge(), "AndroidBridge");

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onProgressChanged(WebView view, int newProgress) {
                if (newProgress < 100) {
                    progressBar.setVisibility(View.VISIBLE);
                    progressBar.setProgress(newProgress);
                } else {
                    progressBar.setVisibility(View.GONE);
                }
            }
        });

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String url = uri.toString();
                String host = uri.getHost() == null ? "" : uri.getHost().toLowerCase();

                if (url.startsWith("file:///android_asset/")) {
                    remoteBar.setVisibility(View.GONE);
                    return false;
                }

                // Keep Apps Script Web App and Google Auth inside the WebView
                if (host.equals("script.google.com") ||
                        host.equals("script.googleusercontent.com") ||
                        host.endsWith(".googleusercontent.com") ||
                        host.equals("accounts.google.com")) {
                    return false;
                }

                // Open created Google Forms, Sheets, AI Studio, and external links in the system browser
                openExternalUrl(url);
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                if (url != null && url.startsWith("file:///android_asset/")) {
                    remoteBar.setVisibility(View.GONE);
                } else {
                    remoteBar.setVisibility(View.VISIBLE);
                }
            }
        });

        root.addView(remoteBar);
        root.addView(progressBar);
        root.addView(webView);
        setContentView(root);

        // Prevent content from overlapping the status bar or navigation bar (Android 15 edge-to-edge fix)
        root.setFitsSystemWindows(true);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            root.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
                @Override
                public WindowInsets onApplyWindowInsets(View v, WindowInsets insets) {
                    Insets sys = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                    Insets ime = insets.getInsets(WindowInsets.Type.ime());
                    int bottom = Math.max(sys.bottom, ime.bottom);
                    v.setPadding(sys.left, sys.top, sys.right, bottom);
                    return WindowInsets.CONSUMED;
                }
            });
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.KITKAT_WATCH) {
            root.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
                @Override
                public WindowInsets onApplyWindowInsets(View v, WindowInsets insets) {
                    v.setPadding(
                            insets.getSystemWindowInsetLeft(),
                            insets.getSystemWindowInsetTop(),
                            insets.getSystemWindowInsetRight(),
                            insets.getSystemWindowInsetBottom()
                    );
                    return insets.consumeSystemWindowInsets();
                }
            });
        }

        // Apply saved non-white, non-black color theme immediately on launch
        applyNativeColors(
                prefs.getString(KEY_THEME_STATUS, "#0B192B"),
                prefs.getString(KEY_THEME_NAV, "#10233A"),
                prefs.getString(KEY_THEME_BG, "#10233A"),
                prefs.getString(KEY_THEME_BAR, "#143456"),
                prefs.getString(KEY_THEME_BAR_BTN, "#1E4E7C"),
                prefs.getBoolean(KEY_THEME_LIGHT_BARS, false)
        );

        webView.loadUrl(LOCAL_HOME);
    }

    private void applyNativeColors(String statusHex, String navHex, String bgHex,
                                   String barHex, String barBtnHex, boolean lightBars) {
        try {
            int statusColor = Color.parseColor(statusHex);
            int navColor = Color.parseColor(navHex);
            int bgColor = Color.parseColor(bgHex);
            int barColor = Color.parseColor(barHex);
            int barBtnColor = Color.parseColor(barBtnHex);
            int barTextColor = lightBars ? Color.parseColor("#1B2A38") : Color.parseColor("#EBF3FC");

            root.setBackgroundColor(statusColor);
            webView.setBackgroundColor(bgColor);
            remoteBar.setBackgroundColor(barColor);
            titleView.setTextColor(barTextColor);
            homeBtn.setBackgroundColor(barBtnColor);
            homeBtn.setTextColor(barTextColor);
            reloadBtn.setBackgroundColor(barBtnColor);
            reloadBtn.setTextColor(barTextColor);

            Window window = getWindow();
            if (window != null) {
                window.setStatusBarColor(statusColor);
                window.setNavigationBarColor(navColor);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    WindowInsetsController controller = window.getInsetsController();
                    if (controller != null) {
                        int flags = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS |
                                WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                        controller.setSystemBarsAppearance(lightBars ? flags : 0, flags);
                    }
                } else {
                    View decor = window.getDecorView();
                    int vis = decor.getSystemUiVisibility();
                    if (lightBars) {
                        vis |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                            vis |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
                        }
                    } else {
                        vis &= ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                            vis &= ~View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
                        }
                    }
                    decor.setSystemUiVisibility(vis);
                }
            }
        } catch (Exception ignored) {
            // Keep existing colors if invalid hex string is passed
        }
    }

    private Button makeBarButton(String text) {
        Button b = new Button(this);
        b.setText(text);
        b.setTextColor(Color.parseColor("#EBF3FC"));
        b.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        b.setBackgroundColor(Color.parseColor("#1E4E7C"));
        b.setPadding(dp(12), dp(6), dp(12), dp(6));
        b.setAllCaps(false);
        return b;
    }

    private void openExternalUrl(String url) {
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            startActivity(intent);
        } catch (Exception e) {
            Toast.makeText(this, "تعذر فتح الرابط: " + url, Toast.LENGTH_SHORT).show();
        }
    }

    private int dp(int value) {
        return Math.round(TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP, value, getResources().getDisplayMetrics()));
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    private class AndroidBridge {
        @JavascriptInterface
        public String getWebAppUrl() {
            return prefs.getString(KEY_WEBAPP_URL, "");
        }

        @JavascriptInterface
        public void saveWebAppUrl(String url) {
            String clean = url == null ? "" : url.trim();
            prefs.edit().putString(KEY_WEBAPP_URL, clean).apply();
        }

        @JavascriptInterface
        public String getThemeId() {
            return prefs.getString(KEY_THEME_ID, "ocean");
        }

        @JavascriptInterface
        public void applyTheme(final String themeId, final String statusHex, final String navHex,
                               final String bgHex, final String barHex, final String barBtnHex,
                               final boolean lightBars) {
            prefs.edit()
                    .putString(KEY_THEME_ID, themeId == null ? "ocean" : themeId)
                    .putString(KEY_THEME_STATUS, statusHex)
                    .putString(KEY_THEME_NAV, navHex)
                    .putString(KEY_THEME_BG, bgHex)
                    .putString(KEY_THEME_BAR, barHex)
                    .putString(KEY_THEME_BAR_BTN, barBtnHex)
                    .putBoolean(KEY_THEME_LIGHT_BARS, lightBars)
                    .apply();

            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    applyNativeColors(statusHex, navHex, bgHex, barHex, barBtnHex, lightBars);
                }
            });
        }

        @JavascriptInterface
        public void openWebApp(final String url) {
            final String clean = url == null ? "" : url.trim();
            if (!clean.startsWith("https://")) {
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        Toast.makeText(MainActivity.this, "يجب أن يبدأ الرابط بـ https://", Toast.LENGTH_SHORT).show();
                    }
                });
                return;
            }
            prefs.edit().putString(KEY_WEBAPP_URL, clean).apply();
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    remoteBar.setVisibility(View.VISIBLE);
                    webView.loadUrl(clean);
                }
            });
        }

        @JavascriptInterface
        public void openExternal(final String url) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    openExternalUrl(url);
                }
            });
        }

        @JavascriptInterface
        public void copyText(final String text, final String toastMsg) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                    if (cm != null) {
                        cm.setPrimaryClip(ClipData.newPlainText("GeminiExamMaker", text));
                        Toast.makeText(MainActivity.this,
                                (toastMsg == null || toastMsg.isEmpty()) ? "تم النسخ!" : toastMsg,
                                Toast.LENGTH_SHORT).show();
                    }
                }
            });
        }

        @JavascriptInterface
        public void shareText(final String title, final String text) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    Intent sendIntent = new Intent(Intent.ACTION_SEND);
                    sendIntent.setType("text/plain");
                    sendIntent.putExtra(Intent.EXTRA_SUBJECT, title);
                    sendIntent.putExtra(Intent.EXTRA_TEXT, text);
                    startActivity(Intent.createChooser(sendIntent, "مشاركة الامتحان"));
                }
            });
        }
    }
}
