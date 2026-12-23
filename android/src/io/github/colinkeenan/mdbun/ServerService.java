package io.github.colinkeenan.mdbun;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.content.res.AssetManager;
import android.database.Cursor;
import android.graphics.drawable.Icon;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.IBinder;
import android.provider.MediaStore;
import android.system.Os;
import android.system.OsConstants;

import org.json.JSONArray;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

/**
 * mdBun's server, kept running by a foreground service (with its notification) so that Android
 * leaves it alone while the app is out of sight.
 *
 * Android only lets an app run programs that came in its APK as native libraries, unpacked to
 * nativeLibraryDir: there are Bun (libbun.so), the musl loader (libmusl.so), and the libraries
 * Bun needs (libstdcxx.so, libgcc_s.so), renamed to lib*.so to be packed at all. The loader is
 * run as the program, with Bun as what it loads, and finds the libraries under the names Bun
 * asks for through links in files/lib. mdBun's own files are copied out of the APK's assets to
 * files/mdbun when the app is new or updated.
 *
 * The server asks the app for what only the app can do (see askApp in server.ts): to put a
 * file in Android's trash, to show a file in another app, the editor, and to have Termux run
 * an editor on a file. A line of its output asks, a line of its input answers.
 *
 * The settings that `md --name` and `md --editor` write on a computer are written by the app's
 * menu (see MainActivity), into the same files, where the server reads them.
 */
public class ServerService extends Service {
    /** Not 3000, which mdBun in Termux uses. */
    static final int PORT = 3123;
    static final String ACTION_STOP = "io.github.colinkeenan.mdbun.STOP";
    /** The notification was swiped away: show it again. */
    static final String ACTION_SHOW = "io.github.colinkeenan.mdbun.SHOW";
    /** Termux says how a command went that it was asked to run (see answerTermux). */
    static final String ACTION_TERMUX = "io.github.colinkeenan.mdbun.TERMUX";
    static final String EXTRA_FOLDER = "folder";
    private static final String EXTRA_ASKED = "asked";
    private static final String CHANNEL = "server";
    private static final int NOTIFICATION = 1;

    /** The server, while it runs. */
    static volatile Process server;
    /** The last lines it printed, and what the app did with it, for "Server log". */
    private static final ArrayDeque<String> log = new ArrayDeque<>();

    /** Why Termux didn't run a command, for each one that is waited for, by its number. */
    private static final Map<Integer, CompletableFuture<String>> termux = new ConcurrentHashMap<>();

    private OutputStream toServer;
    /** Started, and not stopped since. */
    private volatile boolean started;

    static void say(String line) {
        synchronized (log) {
            log.addLast(line);
            while (log.size() > 500) log.removeFirst();
        }
    }

    static String logText() {
        synchronized (log) {
            return log.isEmpty() ? "(nothing yet)" : String.join("\n", log);
        }
    }

    /** Where the server looks for mdBun's settings (see SETTINGS in server.ts). */
    private static File settings(Context c) {
        return new File(c.getFilesDir(), ".config");
    }

    /** A setting ("name", "editor") as the server reads it: its file's first line that says something. */
    static String setting(Context c, String name) {
        File file = new File(settings(c), "mdBun/" + name);
        try (BufferedReader r = new BufferedReader(new InputStreamReader(new FileInputStream(file), StandardCharsets.UTF_8))) {
            for (String line; (line = r.readLine()) != null; ) {
                line = line.trim();
                if (!line.isEmpty() && !line.startsWith("#")) return line;
            }
        } catch (IOException e) {
            // (not set)
        }
        return "";
    }

    /** Set it, or (to nothing) forget it. The server reads it each time, so it counts at once. */
    static void set(Context c, String name, String value) throws IOException {
        File file = new File(settings(c), "mdBun/" + name);
        value = value.replaceAll("\\s+", " ").trim();
        if (value.isEmpty()) {
            file.delete();
            return;
        }
        file.getParentFile().mkdirs();
        try (OutputStream out = new FileOutputStream(file)) {
            out.write((value + "\n").getBytes(StandardCharsets.UTF_8));
        }
    }

    static boolean running() {
        Process p = server;
        return p != null && p.isAlive();
    }

    /** Does the server answer? */
    static boolean answers() {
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

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            stop();
            return START_NOT_STICKY;
        }
        boolean show = intent != null && ACTION_SHOW.equals(intent.getAction());
        if (show || (intent != null && ACTION_TERMUX.equals(intent.getAction()))) {
            // (if this comes after the server was stopped, there is nothing to do)
            if (!started) {
                stopSelf();
                return START_NOT_STICKY;
            }
            if (show) getSystemService(NotificationManager.class).notify(NOTIFICATION, notification());
            else termuxSaid(intent);
            return START_STICKY;
        }
        started = true;
        showNotification();
        if (!running()) {
            String folder = intent == null ? null : intent.getStringExtra(EXTRA_FOLDER);
            if (folder == null) folder = MainActivity.homeFolder(this);
            String start = folder;
            server = null;
            new Thread(() -> run(start), "mdbun-server").start();
        }
        // (started again by Android, with no intent, if it had to end it)
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        Process p = server;
        server = null;
        if (p != null) p.destroy();
        super.onDestroy();
    }

    private void stop() {
        started = false;
        Process p = server;
        server = null;
        if (p != null) p.destroy();
        say("Stopped.");
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    /**
     * The notification stays for as long as the server runs. Android (from 14) lets any
     * notification be swiped away, also one that is set as ongoing, and leaves the service
     * running: so when it is swiped away, it is shown again. Only stopping mdBun removes it.
     */
    private Notification notification() {
        PendingIntent open = PendingIntent.getActivity(this, 0,
            new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
        PendingIntent stop = PendingIntent.getService(this, 1,
            new Intent(this, ServerService.class).setAction(ACTION_STOP), PendingIntent.FLAG_IMMUTABLE);
        PendingIntent again = PendingIntent.getService(this, 2,
            new Intent(this, ServerService.class).setAction(ACTION_SHOW), PendingIntent.FLAG_IMMUTABLE);
        return new Notification.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_mdbun)
            .setContentTitle("mdBun is running")
            .setContentText("Your Markdown files are served on this phone only. Stop it when you're done.")
            .setContentIntent(open)
            .addAction(new Notification.Action.Builder(
                Icon.createWithResource(this, R.drawable.ic_stat_mdbun), "Stop", stop).build())
            .setOngoing(true)
            .setDeleteIntent(again)
            .build();
    }

    private void showNotification() {
        NotificationManager nm = getSystemService(NotificationManager.class);
        nm.createNotificationChannel(new NotificationChannel(CHANNEL, "mdBun's server", NotificationManager.IMPORTANCE_LOW));
        Notification n = notification();
        if (Build.VERSION.SDK_INT >= 34) {
            startForeground(NOTIFICATION, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        } else {
            startForeground(NOTIFICATION, n);
        }
    }

    private void run(String folder) {
        try {
            File nat = new File(getApplicationInfo().nativeLibraryDir);
            File lib = new File(getFilesDir(), "lib");
            deleteTree(lib);
            lib.mkdirs();
            Os.symlink(new File(nat, "libstdcxx.so").getPath(), new File(lib, "libstdc++.so.6").getPath());
            Os.symlink(new File(nat, "libgcc_s.so").getPath(), new File(lib, "libgcc_s.so.1").getPath());
            Os.symlink(new File(nat, "libmusl.so").getPath(), new File(lib, "libc.musl-aarch64.so.1").getPath());

            File app = new File(getFilesDir(), "mdbun");
            long installed = getPackageManager().getPackageInfo(getPackageName(), 0).lastUpdateTime;
            SharedPreferences prefs = getSharedPreferences("mdbun", MODE_PRIVATE);
            if (prefs.getLong("copied", 0) != installed || !new File(app, "server.ts").exists()) {
                deleteTree(app);
                copyAssets(getAssets(), "mdbun", app);
                prefs.edit().putLong("copied", installed).apply();
            }
            new File(folder).mkdirs();

            ProcessBuilder pb = new ProcessBuilder(
                new File(nat, "libmusl.so").getPath(), "--library-path", lib.getPath(),
                new File(nat, "libbun.so").getPath(), "run", new File(app, "server.ts").getPath(), folder);
            Map<String, String> env = pb.environment();
            env.put("HOME", getFilesDir().getPath());
            env.put("TMPDIR", getCacheDir().getPath());
            env.put("XDG_CACHE_HOME", getCacheDir().getPath());
            env.put("PORT", String.valueOf(PORT));
            env.put("XDG_CONFIG_HOME", settings(this).getPath());
            env.put("MDBUN_APP", "android");
            pb.directory(app);
            pb.redirectErrorStream(true);
            say("Starting mdBun on " + folder);
            Process p = pb.start();
            toServer = p.getOutputStream();
            server = p;

            try (BufferedReader r = new BufferedReader(new InputStreamReader(p.getInputStream(), StandardCharsets.UTF_8))) {
                for (String line; (line = r.readLine()) != null; ) {
                    if (line.startsWith("@mdbun:trash ")) {
                        String ask = line;
                        new Thread(() -> answerTrash(ask), "mdbun-trash").start();
                    } else if (line.startsWith("@mdbun:editor ")) {
                        answerEditor(line);
                    } else if (line.startsWith("@mdbun:termux ")) {
                        String ask = line;
                        new Thread(() -> answerTermux(ask), "mdbun-termux").start();
                    } else {
                        say(line);
                    }
                }
            }
            int code = p.waitFor();
            say("The server ended (" + code + ").");
            if (server == p) {
                server = null;
                started = false;
                stopForeground(STOP_FOREGROUND_REMOVE);
                stopSelf();
            }
        } catch (Exception e) {
            say("mdBun couldn't be started: " + e);
            server = null;
            started = false;
            stopForeground(STOP_FOREGROUND_REMOVE);
            stopSelf();
        }
    }

    /** The answer to what the server asked under this number. */
    private synchronized void answer(String number, String answer) {
        try {
            toServer.write(("@mdbun:done " + number + " " + answer.replace('\n', ' ') + "\n")
                .getBytes(StandardCharsets.UTF_8));
            toServer.flush();
        } catch (IOException e) {
            // (the server has ended)
        }
    }

    /** "@mdbun:trash 7 [\"/storage/…\"]": into Android's trash, and say how it went. */
    private void answerTrash(String ask) {
        String[] parts = ask.split(" ", 3);
        String answer;
        try {
            String path = new JSONArray(parts[2]).getString(0);
            answer = trash(path);
            say(answer.equals("ok") ? "Moved " + path + " to Android's trash" : "Not moved to the trash: " + answer);
        } catch (Exception e) {
            answer = String.valueOf(e.getMessage());
        }
        answer(parts[1], answer);
    }

    /**
     * "@mdbun:editor 8 [\"/storage/…\", \"com.example.editor\"]": the file shown in that app,
     * or, with no app named, in the one the app's window now asks for. Answered with "ok" and
     * the editor's name, or with why not. Android lets an app start another only while it is
     * itself in front, so this is the window's to do, and can't be done for a page that is
     * shown in a browser.
     */
    private void answerEditor(String ask) {
        String[] parts = ask.split(" ", 3);
        try {
            JSONArray about = new JSONArray(parts[2]);
            String path = about.getString(0), app = about.getString(1);
            MainActivity window = MainActivity.front;
            if (window == null) {
                answer(parts[1], NOT_IN_FRONT);
                return;
            }
            window.runOnUiThread(() -> window.openInEditor(path, app,
                said -> new Thread(() -> answer(parts[1], said), "mdbun-editor").start()));
        } catch (Exception e) {
            answer(parts[1], String.valueOf(e.getMessage()));
        }
    }

    private static final String NOT_IN_FRONT =
        "Only the mdBun app can open your editor, and only while it is in front: press Editor on this page in the app.";

    /**
     * "@mdbun:termux 9 [\"nvim\", \"+12\", \"/storage/…\"]": the command run by Termux, in a
     * new session of its terminal. Answered with "ok", or with why not.
     *
     * Termux only says how a command went when it has ended, which an editor does when the
     * reader is done with it; but what keeps it from running the command at all (it isn't
     * let take commands from other apps, there is no such program) it says at once. So that
     * is waited for, for a moment, and no word in that time is taken as the editor running.
     */
    private void answerTermux(String ask) {
        String[] parts = ask.split(" ", 3);
        int asked = Integer.parseInt(parts[1]);
        CompletableFuture<String> failed = new CompletableFuture<>();
        try {
            JSONArray about = new JSONArray(parts[2]);
            String[] command = new String[about.length()];
            for (int i = 0; i < command.length; i++) command[i] = about.getString(i);
            MainActivity window = MainActivity.front;
            if (window == null) {
                answer(parts[1], NOT_IN_FRONT);
                return;
            }
            // (Termux fills in how it went, so it has to be let change what it sends back)
            PendingIntent said = PendingIntent.getService(this, 100 + asked,
                new Intent(this, ServerService.class).setAction(ACTION_TERMUX).putExtra(EXTRA_ASKED, asked),
                PendingIntent.FLAG_ONE_SHOT | PendingIntent.FLAG_MUTABLE);
            termux.put(asked, failed);
            window.runOnUiThread(() -> {
                String refused = window.runInTermux(command, said);
                if (refused != null) failed.complete(refused);
            });
            String why;
            try {
                why = failed.get(2500, TimeUnit.MILLISECONDS);
            } catch (TimeoutException e) {
                why = null;
            }
            answer(parts[1], why == null ? "ok" : why);
        } catch (Exception e) {
            answer(parts[1], String.valueOf(e.getMessage()));
        } finally {
            termux.remove(asked);
        }
    }

    /** What Termux sends back about a command: only why it wasn't run is of use (see answerTermux). */
    private void termuxSaid(Intent intent) {
        CompletableFuture<String> failed = termux.get(intent.getIntExtra(EXTRA_ASKED, 0));
        Bundle result = intent.getBundleExtra("result");
        String why = result == null ? null : result.getString("errmsg");
        if (failed == null || why == null || why.trim().isEmpty()) return;
        say("Termux: " + why);
        if (why.contains("allow-external-apps")) {
            why = "Termux doesn't take commands from other apps yet. In Termux, add the line "
                + "\"allow-external-apps = true\" to ~/.termux/termux.properties, then press Editor again.";
        }
        failed.complete("Termux didn't run the editor. " + why.trim());
    }

    /**
     * Android's trash: the file is marked trashed in Android's index of shared files
     * (MediaStore), which hides it from apps and shows it in file managers' Trash, from where
     * it can be put back, until Android deletes it after 30 days. A file not in the index yet,
     * as a note just written, is put in it first.
     */
    private String trash(String path) {
        ContentResolver cr = getContentResolver();
        Uri item = find(cr, path);
        if (item == null) item = scan(path);
        if (item == null) return "Android doesn't know this file, so it can't go in Android's trash.";
        ContentValues values = new ContentValues();
        values.put(MediaStore.MediaColumns.IS_TRASHED, 1);
        try {
            cr.update(item, values, null, null);
        } catch (Exception e) {
            return "Android refused: " + e.getMessage();
        }
        return new File(path).exists() ? "Android didn't move it to its trash." : "ok";
    }

    private static Uri find(ContentResolver cr, String path) {
        Uri files = MediaStore.Files.getContentUri(MediaStore.VOLUME_EXTERNAL);
        try (Cursor c = cr.query(files, new String[] {MediaStore.MediaColumns._ID},
                MediaStore.MediaColumns.DATA + "=?", new String[] {path}, null)) {
            if (c != null && c.moveToFirst()) return Uri.withAppendedPath(files, String.valueOf(c.getLong(0)));
        } catch (Exception e) {
            // (not found)
        }
        return null;
    }

    private Uri scan(String path) {
        Uri[] got = new Uri[1];
        CountDownLatch done = new CountDownLatch(1);
        MediaScannerConnection.scanFile(this, new String[] {path}, null, (p, uri) -> {
            got[0] = uri;
            done.countDown();
        });
        try {
            done.await(15, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            return null;
        }
        Uri found = find(getContentResolver(), path);
        return found != null ? found : got[0];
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
