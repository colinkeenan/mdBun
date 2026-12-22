package io.github.colinkeenan.mdbun.test;

import android.app.Activity;
import android.content.res.AssetManager;
import android.graphics.Typeface;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.system.Os;
import android.system.OsConstants;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;

/**
 * Does Bun run in an app? Above: what happens, step by step. Below: mdBun's server, once it
 * answers, showing a note of the app's own.
 *
 * Android only lets an app run programs that came in its APK as native libraries, unpacked to
 * nativeLibraryDir: there are Bun (libbun.so), the musl loader (libmusl.so), and the libraries
 * Bun needs (libstdcxx.so, libgcc_s.so), renamed to lib*.so to be packed at all. The loader is
 * run as the program, with Bun as what it loads, and finds the libraries under the names Bun
 * asks for through links in files/lib.
 */
public class MainActivity extends Activity {
    /** Not 3000, which mdBun in Termux uses. */
    static final int PORT = 3123;

    static final String SAMPLE =
        "# Hello from Bun in an app\n\n"
            + "If you can read this, mdBun's server is running inside the app, with no Termux.\n\n"
            + "A formula, typeset by KaTeX: $e^{i\\pi} + 1 = 0$, and one on its own line:\n\n"
            + "$$\n\\int_0^\\infty e^{-x^2}\\,dx = \\frac{\\sqrt{\\pi}}{2}\n$$\n\n"
            + "Try the 📂 button, ＋ New and the ✏️ editing bar.\n";

    private final Handler ui = new Handler(Looper.getMainLooper());
    private TextView log;
    private ScrollView logScroll;
    private WebView web;
    private volatile Process server;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        // (clear of the status and navigation bars, which an app is drawn under from Android 15)
        root.setFitsSystemWindows(true);

        log = new TextView(this);
        log.setTypeface(Typeface.MONOSPACE);
        log.setTextSize(11);
        log.setTextIsSelectable(true);
        int pad = (int) (8 * getResources().getDisplayMetrics().density);
        log.setPadding(pad, pad, pad, pad);
        logScroll = new ScrollView(this);
        logScroll.addView(log);

        web = new WebView(this);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        web.setWebViewClient(new WebViewClient());
        // (shows the page's alert() and confirm(), as Delete asks)
        web.setWebChromeClient(new WebChromeClient());

        int match = ViewGroup.LayoutParams.MATCH_PARENT;
        root.addView(logScroll, new LinearLayout.LayoutParams(match, 0, 1));
        root.addView(web, new LinearLayout.LayoutParams(match, 0, 2));
        setContentView(root);

        new Thread(this::run, "mdbun-start").start();
    }

    @Override
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onDestroy() {
        Process p = server;
        if (p != null) p.destroy();
        super.onDestroy();
    }

    private void say(String line) {
        ui.post(() -> {
            log.append(line + "\n");
            logScroll.post(() -> logScroll.fullScroll(View.FOCUS_DOWN));
        });
    }

    private void run() {
        try {
            say("Android " + Build.VERSION.RELEASE + " (API " + Build.VERSION.SDK_INT + "), "
                + Build.MANUFACTURER + " " + Build.MODEL + ", " + String.join(" ", Build.SUPPORTED_ABIS)
                + ", pages of " + Os.sysconf(OsConstants._SC_PAGESIZE) / 1024 + " KB");

            File nat = new File(getApplicationInfo().nativeLibraryDir);
            String[] names = nat.list();
            say("In " + nat + ": " + (names == null ? "nothing" : String.join(" ", names)));

            File lib = new File(getFilesDir(), "lib");
            deleteTree(lib);
            lib.mkdirs();
            Os.symlink(new File(nat, "libstdcxx.so").getPath(), new File(lib, "libstdc++.so.6").getPath());
            Os.symlink(new File(nat, "libgcc_s.so").getPath(), new File(lib, "libgcc_s.so.1").getPath());
            Os.symlink(new File(nat, "libmusl.so").getPath(), new File(lib, "libc.musl-aarch64.so.1").getPath());

            // mdBun's files, fresh from the APK each time; the notes are kept.
            File app = new File(getFilesDir(), "mdbun");
            deleteTree(app);
            copyAssets(getAssets(), "mdbun", app);
            File notes = new File(getFilesDir(), "notes");
            notes.mkdirs();
            File hello = new File(notes, "hello.md");
            if (!hello.exists()) {
                try (OutputStream out = new FileOutputStream(hello)) {
                    out.write(SAMPLE.getBytes(StandardCharsets.UTF_8));
                }
            }

            List<String> bun = Arrays.asList(
                new File(nat, "libmusl.so").getPath(), "--library-path", lib.getPath(),
                new File(nat, "libbun.so").getPath());

            say("\n$ bun --version");
            long t = System.currentTimeMillis();
            Process version = start(with(bun, "--version"), app);
            pump(version.getInputStream());
            int code = version.waitFor();
            say("(ended with " + code + ", after " + (System.currentTimeMillis() - t) + " ms)");
            if (code != 0) return;

            say("\n$ bun run server.ts " + notes);
            t = System.currentTimeMillis();
            server = start(with(bun, "run", new File(app, "server.ts").getPath(), notes.getPath()), app);
            Process p = server;
            new Thread(() -> pump(p.getInputStream()), "mdbun-log").start();
            for (int i = 0; i < 150; i++) {
                if (!p.isAlive()) {
                    say("(the server ended with " + p.exitValue() + ")");
                    return;
                }
                if (answers()) {
                    say("(the server answers, after " + (System.currentTimeMillis() - t) + " ms: below)");
                    ui.post(() -> web.loadUrl("http://localhost:" + PORT + "/"));
                    return;
                }
                Thread.sleep(200);
            }
            say("(no answer from the server after 30 s)");
        } catch (Exception e) {
            say("Failed: " + e);
        }
    }

    private static List<String> with(List<String> command, String... more) {
        List<String> all = new ArrayList<>(command);
        all.addAll(Arrays.asList(more));
        return all;
    }

    /** A Bun process, with a home, a temporary folder and a port of the app's own. */
    private Process start(List<String> command, File dir) throws IOException {
        ProcessBuilder pb = new ProcessBuilder(command);
        Map<String, String> env = pb.environment();
        env.put("HOME", getFilesDir().getPath());
        env.put("TMPDIR", getCacheDir().getPath());
        env.put("XDG_CACHE_HOME", getCacheDir().getPath());
        env.put("PORT", String.valueOf(PORT));
        pb.directory(dir);
        pb.redirectErrorStream(true);
        return pb.start();
    }

    private void pump(InputStream in) {
        try (BufferedReader r = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8))) {
            for (String line; (line = r.readLine()) != null; ) say(line);
        } catch (IOException e) {
            // (the process ended)
        }
    }

    private static boolean answers() {
        try {
            HttpURLConnection c = (HttpURLConnection) new URL("http://localhost:" + PORT + "/").openConnection();
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(500);
            c.setReadTimeout(2000);
            c.getResponseCode();
            c.disconnect();
            return true;
        } catch (IOException e) {
            return false;
        }
    }

    private static void copyAssets(AssetManager assets, String from, File to) throws IOException {
        String[] inside = assets.list(from);
        if (inside != null && inside.length > 0) {
            to.mkdirs();
            for (String name : inside) copyAssets(assets, from + "/" + name, new File(to, name));
            return;
        }
        try (InputStream in = assets.open(from); OutputStream out = new FileOutputStream(to)) {
            byte[] buf = new byte[65536];
            for (int n; (n = in.read(buf)) > 0; ) out.write(buf, 0, n);
        }
    }

    private static void deleteTree(File f) {
        // (a link is deleted, not what it points to)
        File[] inside = f.isDirectory() && !isLink(f) ? f.listFiles() : null;
        if (inside != null) for (File g : inside) deleteTree(g);
        f.delete();
    }

    private static boolean isLink(File f) {
        try {
            return OsConstants.S_ISLNK(Os.lstat(f.getPath()).st_mode);
        } catch (Exception e) {
            return false;
        }
    }
}
