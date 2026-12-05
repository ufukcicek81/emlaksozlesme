package com.tasdemir.emlaksozlesme;

import android.app.Activity;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.provider.CalendarContract;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.Toast;

import android.Manifest;
import android.content.ContentResolver;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.database.Cursor;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.TimeZone;

import androidx.core.content.FileProvider;
import androidx.webkit.WebViewAssetLoader;
import androidx.webkit.WebViewClientCompat;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

public class MainActivity extends Activity {
    // Uygulama dosyaları APK içinden, sitenin kendi adresiyle sunulur. Böylece Firebase API anahtarındaki
    // "yalnızca bu siteden" kısıtlaması APK'da da sağlanır; internet olmasa da uygulama açılır.
    private static final String APP_HOST = "ufukcicek81.github.io";
    private static final String APP_PATH = "/emlaksozlesme/";
    private static final String START_URL = "https://" + APP_HOST + APP_PATH + "index.html";
    private static final int FILE_CHOOSER_REQUEST = 41;
    private static final int CALENDAR_PERMISSION_REQUEST = 42;
    private String pendingCalendarJson;

    private WebView webView;
    private ValueCallback<Uri[]> fileCallback;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        webView = new WebView(this);
        setContentView(webView);

        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMediaPlaybackRequiresUserGesture(true);
        s.setTextZoom(100);

        final WebViewAssetLoader.AssetsPathHandler assets = new WebViewAssetLoader.AssetsPathHandler(this);
        final WebViewAssetLoader loader = new WebViewAssetLoader.Builder()
                .setDomain(APP_HOST)
                .addPathHandler(APP_PATH, path -> assets.handle("www/" + path))
                .build();

        webView.setWebViewClient(new WebViewClientCompat() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return loader.shouldInterceptRequest(request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (APP_HOST.equals(uri.getHost())) return false;
                // Dış bağlantılar (tel:, mailto:, web) sistem uygulamalarında açılır.
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                } catch (Exception ignored) {
                }
                return true;
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                try {
                    startActivityForResult(params.createIntent(), FILE_CHOOSER_REQUEST);
                } catch (Exception e) {
                    Intent i = new Intent(Intent.ACTION_GET_CONTENT);
                    i.addCategory(Intent.CATEGORY_OPENABLE);
                    i.setType("*/*");
                    try {
                        startActivityForResult(i, FILE_CHOOSER_REQUEST);
                    } catch (Exception e2) {
                        fileCallback = null;
                        return false;
                    }
                }
                return true;
            }
        });

        webView.addJavascriptInterface(new Bridge(), "AndroidBridge");

        if (savedInstanceState != null) webView.restoreState(savedInstanceState);
        else webView.loadUrl(START_URL);
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        webView.saveState(outState);
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode != CALENDAR_PERMISSION_REQUEST) return;
        String json = pendingCalendarJson;
        pendingCalendarJson = null;
        if (hasCalendarPermission() && json != null) new Thread(() -> insertCalendarEvents(json)).start();
        else toast("Takvim izni verilmedi; hatırlatmalar takvime eklenemedi.");
    }

    private boolean hasCalendarPermission() {
        return checkSelfPermission(Manifest.permission.WRITE_CALENDAR) == PackageManager.PERMISSION_GRANTED
                && checkSelfPermission(Manifest.permission.READ_CALENDAR) == PackageManager.PERMISSION_GRANTED;
    }

    /** Telefondaki yazılabilir takvimi bulur: önce Google hesabının ana takvimi. */
    private long findCalendarId() {
        String[] proj = {CalendarContract.Calendars._ID, CalendarContract.Calendars.ACCOUNT_TYPE,
                CalendarContract.Calendars.IS_PRIMARY, CalendarContract.Calendars.CALENDAR_ACCESS_LEVEL};
        long best = -1;
        int bestScore = -1;
        try (Cursor c = getContentResolver().query(CalendarContract.Calendars.CONTENT_URI, proj,
                CalendarContract.Calendars.VISIBLE + "=1", null, null)) {
            if (c == null) return -1;
            while (c.moveToNext()) {
                if (c.getInt(3) < CalendarContract.Calendars.CAL_ACCESS_CONTRIBUTOR) continue;
                int score = ("com.google".equals(c.getString(1)) ? 2 : 0) + (c.getInt(2) == 1 ? 1 : 0);
                if (score > bestScore) { bestScore = score; best = c.getLong(0); }
            }
        }
        return best;
    }

    private boolean eventExists(long id) {
        try (Cursor c = getContentResolver().query(CalendarContract.Events.CONTENT_URI, new String[]{CalendarContract.Events._ID},
                CalendarContract.Events._ID + "=? AND " + CalendarContract.Events.DELETED + "=0", new String[]{String.valueOf(id)}, null)) {
            return c != null && c.moveToFirst();
        } catch (Exception e) {
            return false;
        }
    }

    /** Hatırlatmaları alarmlı etkinlik olarak takvime yazar; daha önce eklenenleri tekrar eklemez. */
    private void insertCalendarEvents(String json) {
        try {
            long calId = findCalendarId();
            if (calId < 0) { toast("Telefonda yazılabilir bir takvim (Google hesabı) bulunamadı."); return; }
            ContentResolver cr = getContentResolver();
            SharedPreferences prefs = getSharedPreferences("takvim", MODE_PRIVATE);
            JSONArray arr = new JSONArray(json);
            int added = 0, existed = 0;
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.getJSONObject(i);
                String key = o.getString("key");
                long oldId = prefs.getLong(key, -1);
                if (oldId > 0 && eventExists(oldId)) { existed++; continue; }
                String[] p = o.getString("date").split("-");
                java.util.Calendar cal = java.util.Calendar.getInstance();
                cal.set(Integer.parseInt(p[0]), Integer.parseInt(p[1]) - 1, Integer.parseInt(p[2]), 9, 0, 0);
                cal.set(java.util.Calendar.MILLISECOND, 0);
                ContentValues v = new ContentValues();
                v.put(CalendarContract.Events.CALENDAR_ID, calId);
                v.put(CalendarContract.Events.TITLE, o.getString("title"));
                v.put(CalendarContract.Events.DESCRIPTION, o.optString("desc"));
                v.put(CalendarContract.Events.DTSTART, cal.getTimeInMillis());
                v.put(CalendarContract.Events.DTEND, cal.getTimeInMillis() + 30 * 60 * 1000);
                v.put(CalendarContract.Events.EVENT_TIMEZONE, TimeZone.getDefault().getID());
                v.put(CalendarContract.Events.HAS_ALARM, 1);
                Uri uri = cr.insert(CalendarContract.Events.CONTENT_URI, v);
                if (uri == null) continue;
                long eventId = Long.parseLong(uri.getLastPathSegment());
                // Bir gün önce 18:00'de ve günü geldiğinde 09:00'da bildirim
                for (int minutes : new int[]{15 * 60, 0}) {
                    ContentValues r = new ContentValues();
                    r.put(CalendarContract.Reminders.EVENT_ID, eventId);
                    r.put(CalendarContract.Reminders.MINUTES, minutes);
                    r.put(CalendarContract.Reminders.METHOD, CalendarContract.Reminders.METHOD_ALERT);
                    cr.insert(CalendarContract.Reminders.CONTENT_URI, r);
                }
                prefs.edit().putLong(key, eventId).apply();
                added++;
            }
            String msg = added > 0 ? added + " hatırlatma Google Takvim'e eklendi (bir gün önce ve günü geldiğinde bildirim)." : "Bu hatırlatmalar zaten takvimde.";
            if (added > 0 && existed > 0) msg += " " + existed + " tanesi zaten vardı.";
            toast(msg);
        } catch (Exception e) {
            toast("Takvime eklenemedi: " + e.getMessage());
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == FILE_CHOOSER_REQUEST && fileCallback != null) {
            fileCallback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultCode, data));
            fileCallback = null;
        }
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        // Önce web uygulamasına sor (önizleme açıksa kapat, alt ekrandan ana ekrana dön).
        webView.evaluateJavascript("(window.appBack && window.appBack()) ? '1' : '0'", value -> {
            if (!"\"1\"".equals(value)) finish();
        });
    }

    private File writeShared(String base64, String name) throws Exception {
        File dir = new File(getCacheDir(), "shared");
        if (!dir.exists() && !dir.mkdirs()) throw new Exception("Klasör oluşturulamadı");
        File f = new File(dir, safeName(name));
        try (FileOutputStream out = new FileOutputStream(f)) {
            out.write(Base64.decode(base64, Base64.DEFAULT));
        }
        return f;
    }

    private static String safeName(String name) {
        String n = name == null ? "dosya" : name.replaceAll("[^A-Za-z0-9._-]", "-");
        return n.isEmpty() ? "dosya" : n;
    }

    private void toast(String msg) {
        runOnUiThread(() -> Toast.makeText(this, msg, Toast.LENGTH_LONG).show());
    }

    /** Web uygulamasının çağırdığı yerel işlevler. */
    private class Bridge {
        @JavascriptInterface
        public void shareFile(String base64, String name, String mime, String title) {
            try {
                File f = writeShared(base64, name);
                Uri uri = FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".files", f);
                Intent send = new Intent(Intent.ACTION_SEND);
                send.setType(mime);
                send.putExtra(Intent.EXTRA_STREAM, uri);
                send.putExtra(Intent.EXTRA_SUBJECT, title);
                send.putExtra(Intent.EXTRA_TEXT, title);
                send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                Intent chooser = Intent.createChooser(send, "Paylaş");
                runOnUiThread(() -> startActivity(chooser));
            } catch (Exception e) {
                toast("Paylaşılamadı: " + e.getMessage());
            }
        }

        @JavascriptInterface
        public void saveFile(String base64, String name, String mime) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
                // Eski Android: indirme klasörü izni yerine paylaşım ekranından kaydedilir.
                shareFile(base64, name, mime, name);
                return;
            }
            try {
                ContentValues v = new ContentValues();
                v.put(MediaStore.Downloads.DISPLAY_NAME, safeName(name));
                v.put(MediaStore.Downloads.MIME_TYPE, mime);
                v.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                if (uri == null) throw new Exception("Dosya oluşturulamadı");
                try (OutputStream out = getContentResolver().openOutputStream(uri)) {
                    if (out == null) throw new Exception("Dosya açılamadı");
                    out.write(Base64.decode(base64, Base64.DEFAULT));
                }
                toast("İndirilenler klasörüne kaydedildi: " + safeName(name));
            } catch (Exception e) {
                toast("Kaydedilemedi: " + e.getMessage());
            }
        }

        @JavascriptInterface
        public void addCalendarEvents(String json) {
            runOnUiThread(() -> {
                if (hasCalendarPermission()) {
                    new Thread(() -> insertCalendarEvents(json)).start();
                } else {
                    pendingCalendarJson = json;
                    requestPermissions(new String[]{Manifest.permission.READ_CALENDAR, Manifest.permission.WRITE_CALENDAR}, CALENDAR_PERMISSION_REQUEST);
                }
            });
        }

        @JavascriptInterface
        public void addCalendarEvent(String title, String description, String isoDate) {
            try {
                String[] p = isoDate.split("-");
                java.util.Calendar c = java.util.Calendar.getInstance();
                c.set(Integer.parseInt(p[0]), Integer.parseInt(p[1]) - 1, Integer.parseInt(p[2]), 9, 0, 0);
                Intent i = new Intent(Intent.ACTION_INSERT)
                        .setData(CalendarContract.Events.CONTENT_URI)
                        .putExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME, c.getTimeInMillis())
                        .putExtra(CalendarContract.EXTRA_EVENT_END_TIME, c.getTimeInMillis() + 30 * 60 * 1000)
                        .putExtra(CalendarContract.Events.TITLE, title)
                        .putExtra(CalendarContract.Events.DESCRIPTION, description);
                runOnUiThread(() -> {
                    try {
                        startActivity(i);
                    } catch (Exception e) {
                        toast("Takvim uygulaması bulunamadı.");
                    }
                });
            } catch (Exception e) {
                toast("Takvime eklenemedi: " + e.getMessage());
            }
        }

        @JavascriptInterface
        public void print(String jobName) {
            runOnUiThread(() -> {
                PrintManager pm = (PrintManager) getSystemService(PRINT_SERVICE);
                String job = jobName == null || jobName.isEmpty() ? "Sözleşme" : jobName;
                pm.print(job, webView.createPrintDocumentAdapter(job),
                        new PrintAttributes.Builder().setMediaSize(PrintAttributes.MediaSize.ISO_A4).build());
            });
        }
    }
}
