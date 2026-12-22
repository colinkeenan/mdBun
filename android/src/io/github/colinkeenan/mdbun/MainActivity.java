package io.github.colinkeenan.mdbun;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.provider.DocumentsContract;
import android.provider.Settings;
import android.view.Gravity;
import android.view.Menu;
import android.view.MenuItem;
import android.view.ViewGroup;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;

/**
 * The app's window: mdBun's pages, from its server on the phone (see ServerService), in a
 * browser view of the app's own. First it asks for "all files access", which Bun needs to read
 * and write files by their paths. A Markdown file opened with mdBun from a file manager is
 * shown, and "Open folder…" picks a folder to show, which is then the one mdBun starts on.
 */
public class MainActivity extends Activity {
    private static final int PICK_FOLDER = 1;
    private static final int MENU_FOLDER = 1, MENU_BROWSER = 2, MENU_LOG = 3, MENU_STOP = 4, MENU_LICENCES = 5;

    private final Handler ui = new Handler(Looper.getMainLooper());
    private WebView web;
    private LinearLayout gate;
    private TextView gateText;
    private Button gateButton;
    /** A file to show once the server answers (from Open with). */
    private Intent pending;
    private boolean ready;
    private boolean waiting;

    /** The folder mdBun starts on: the last one opened, or the phone's Documents. */
    static String homeFolder(Context c) {
        String set = c.getSharedPreferences("mdbun", MODE_PRIVATE).getString("folder", null);
        return set != null ? set : new File(Environment.getExternalStorageDirectory(), "Documents").getPath();
    }

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        FrameLayout root = new FrameLayout(this);
        // (clear of the status and navigation bars, which an app is drawn under from Android 15)
        root.setFitsSystemWindows(true);

        web = new WebView(this);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        web.setWebViewClient(new WebViewClient() {
            // mdBun's pages stay here; any other address opens in the phone's browser.
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                String host = req.getUrl().getHost();
                if ("localhost".equals(host) || "127.0.0.1".equals(host)) return false;
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, req.getUrl()));
                } catch (Exception e) {
                    toast("Nothing on this phone opens " + req.getUrl());
                }
                return true;
            }
        });
        // (shows the page's alert() and confirm(), as Delete asks)
        web.setWebChromeClient(new WebChromeClient());

        gate = new LinearLayout(this);
        gate.setOrientation(LinearLayout.VERTICAL);
        gate.setGravity(Gravity.CENTER);
        int pad = (int) (24 * getResources().getDisplayMetrics().density);
        gate.setPadding(pad, pad, pad, pad);
        gateText = new TextView(this);
        gateText.setTextSize(17);
        gateText.setGravity(Gravity.CENTER);
        gateButton = new Button(this);
        gate.addView(gateText);
        gate.addView(gateButton);

        int match = ViewGroup.LayoutParams.MATCH_PARENT;
        root.addView(web, new FrameLayout.LayoutParams(match, match));
        root.addView(gate, new FrameLayout.LayoutParams(match, match));
        setContentView(root);

        pending = getIntent();
        if (Build.VERSION.SDK_INT >= 33
                && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, 0);
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (!Environment.isExternalStorageManager()) {
            showGate("mdBun shows and edits the Markdown files on your phone, and needs Android's "
                    + "\"All files access\" for that. Nothing leaves the phone.",
                "Allow access to files", () -> {
                    try {
                        startActivity(new Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION,
                            Uri.parse("package:" + getPackageName())));
                    } catch (Exception e) {
                        startActivity(new Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION));
                    }
                });
            return;
        }
        if (ready && !ServerService.running()) ready = false;
        if (!ready) startServer();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        pending = intent;
        if (ready) openPending();
    }

    @Override
    public void onBackPressed() {
        if (gate.getVisibility() != android.view.View.VISIBLE && web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    private void showGate(String text, String button, Runnable action) {
        gateText.setText(text);
        gateButton.setText(button);
        gateButton.setVisibility(button == null ? android.view.View.GONE : android.view.View.VISIBLE);
        gateButton.setOnClickListener(v -> action.run());
        gate.setVisibility(android.view.View.VISIBLE);
    }

    /** Start the server (if it isn't running), and show it once it answers. */
    private void startServer() {
        if (waiting) return;
        waiting = true;
        showGate("Starting mdBun…", null, null);
        startForegroundService(new Intent(this, ServerService.class)
            .putExtra(ServerService.EXTRA_FOLDER, homeFolder(this)));
        new Thread(() -> {
            boolean up = false;
            for (int i = 0; i < 150 && !up; i++) {
                up = ServerService.answers();
                if (!up) {
                    try {
                        Thread.sleep(200);
                    } catch (InterruptedException e) {
                        break;
                    }
                }
            }
            boolean answered = up;
            ui.post(() -> {
                waiting = false;
                if (!answered) {
                    showGate("mdBun's server didn't start.\n\n" + ServerService.logText(), "Try again", this::startServer);
                    return;
                }
                ready = true;
                gate.setVisibility(android.view.View.GONE);
                if (!openPending() && web.getUrl() == null) web.loadUrl("http://localhost:" + ServerService.PORT + "/");
            });
        }, "mdbun-wait").start();
    }

    /** Show the file Open with gave, if any. */
    private boolean openPending() {
        Intent intent = pending;
        pending = null;
        if (intent == null || intent.getData() == null) return false;
        String path = pathOf(this, intent.getData());
        if (path == null) {
            toast("mdBun can't tell where on the phone this file is. Open it from mdBun's 📂 instead.");
            return false;
        }
        open(path);
        return true;
    }

    /** Ask the server for a file or folder's page (as `md` does), and show it. */
    private void open(String path) {
        new Thread(() -> {
            String url = null, error;
            try {
                HttpURLConnection c = (HttpURLConnection) new URL("http://localhost:" + ServerService.PORT + "/__open").openConnection();
                c.setRequestMethod("POST");
                c.setDoOutput(true);
                c.setRequestProperty("content-type", "application/x-www-form-urlencoded");
                try (OutputStream out = c.getOutputStream()) {
                    out.write(("path=" + URLEncoder.encode(path, "UTF-8")).getBytes(StandardCharsets.UTF_8));
                }
                int code = c.getResponseCode();
                String body = read(code < 400 ? c.getInputStream() : c.getErrorStream()).trim();
                if (code == 200) url = body;
                error = body;
            } catch (IOException e) {
                error = e.getMessage();
            }
            String go = url, why = error;
            ui.post(() -> {
                if (go != null) web.loadUrl(go);
                else toast(why);
            });
        }, "mdbun-open").start();
    }

    @Override
    public boolean onCreateOptionsMenu(Menu menu) {
        menu.add(0, MENU_FOLDER, 0, "Open folder…");
        menu.add(0, MENU_BROWSER, 0, "Open in browser");
        menu.add(0, MENU_LOG, 0, "Server log");
        menu.add(0, MENU_STOP, 0, "Stop mdBun");
        menu.add(0, MENU_LICENCES, 0, "Licences");
        return true;
    }

    @Override
    public boolean onOptionsItemSelected(MenuItem item) {
        switch (item.getItemId()) {
            case MENU_FOLDER:
                startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE), PICK_FOLDER);
                return true;
            case MENU_BROWSER:
                if (web.getUrl() != null) startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(web.getUrl())));
                return true;
            case MENU_LOG:
                showText("Server log", ServerService.logText());
                return true;
            case MENU_LICENCES:
                showText("mdBun " + version() + ": licences", licences());
                return true;
            case MENU_STOP:
                startService(new Intent(this, ServerService.class).setAction(ServerService.ACTION_STOP));
                finishAndRemoveTask();
                return true;
        }
        return super.onOptionsItemSelected(item);
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request != PICK_FOLDER || result != RESULT_OK || data == null || data.getData() == null) return;
        String path = null;
        try {
            path = volumePath(DocumentsContract.getTreeDocumentId(data.getData()));
        } catch (Exception e) {
            // (not a folder of the phone's storage)
        }
        if (path == null || !new File(path).isDirectory()) {
            toast("mdBun can't open that folder: pick one on the phone's storage.");
            return;
        }
        getSharedPreferences("mdbun", MODE_PRIVATE).edit().putString("folder", path).apply();
        if (ready) open(path);
    }

    private void showText(String title, String body) {
        TextView text = new TextView(this);
        text.setTypeface(Typeface.MONOSPACE);
        text.setTextSize(11);
        text.setTextIsSelectable(true);
        int pad = (int) (16 * getResources().getDisplayMetrics().density);
        text.setPadding(pad, pad, pad, pad);
        text.setText(body);
        ScrollView scroll = new ScrollView(this);
        scroll.addView(text);
        new AlertDialog.Builder(this).setTitle(title).setView(scroll).setPositiveButton("Close", null).show();
    }

    private String version() {
        try {
            return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
        } catch (Exception e) {
            return "";
        }
    }

    /** What the app carries of others' and under which licences (see fetch.sh): the notice, then each text. */
    private String licences() {
        StringBuilder all = new StringBuilder();
        try {
            String[] names = getAssets().list("licenses");
            java.util.Arrays.sort(names, (a, b) -> a.equals("NOTICE.txt") ? -1 : b.equals("NOTICE.txt") ? 1 : a.compareTo(b));
            for (String name : names) {
                if (all.length() > 0) all.append("\n\n━━━━ ").append(name).append(" ━━━━\n\n");
                try (InputStream in = getAssets().open("licenses/" + name)) {
                    all.append(read(in).trim());
                }
            }
        } catch (IOException e) {
            all.append("The licences couldn't be read: ").append(e.getMessage());
        }
        return all.toString();
    }

    /** Where on the phone a file given by another app is, if that can be told. */
    static String pathOf(Context c, Uri uri) {
        if ("file".equals(uri.getScheme())) return uri.getPath();
        if (!"content".equals(uri.getScheme())) return null;
        // Android's own file picker and Files app: "primary:Documents/note.md"
        try {
            if ("com.android.externalstorage.documents".equals(uri.getAuthority())
                    && DocumentsContract.isDocumentUri(c, uri)) {
                String p = volumePath(DocumentsContract.getDocumentId(uri));
                if (p != null && new File(p).exists()) return p;
            }
        } catch (Exception e) {
            // (go on)
        }
        // Many apps say where a file is in the "_data" column.
        try (Cursor cur = c.getContentResolver().query(uri, new String[] {"_data"}, null, null, null)) {
            if (cur != null && cur.moveToFirst()) {
                String p = cur.getString(0);
                if (p != null && new File(p).exists()) return p;
            }
        } catch (Exception e) {
            // (go on)
        }
        // Some file managers write the path in the address itself.
        String s = Uri.decode(uri.getEncodedPath());
        if (s != null) {
            for (String start : new String[] {"/storage/", "/sdcard/"}) {
                int at = s.indexOf(start);
                if (at >= 0 && new File(s.substring(at)).exists()) return s.substring(at);
            }
        }
        return null;
    }

    /** "primary:Documents" (the phone's own storage) or "1A2B-3C4D:Notes" (a card), as a path. */
    static String volumePath(String id) {
        if (id.startsWith("raw:")) return id.substring(4);
        int colon = id.indexOf(':');
        if (colon < 0) return null;
        String volume = id.substring(0, colon), rest = id.substring(colon + 1);
        String base = "primary".equalsIgnoreCase(volume)
            ? Environment.getExternalStorageDirectory().getPath() : "/storage/" + volume;
        return rest.isEmpty() ? base : base + "/" + rest;
    }

    private static String read(InputStream in) throws IOException {
        if (in == null) return "";
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        for (int n; (n = in.read(buf)) > 0; ) out.write(buf, 0, n);
        return out.toString("UTF-8");
    }

    private void toast(String text) {
        Toast.makeText(this, text, Toast.LENGTH_LONG).show();
    }
}
