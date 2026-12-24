package io.github.colinkeenan.mdbun;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.PendingIntent;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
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
import android.text.InputType;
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
import android.widget.EditText;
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
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Consumer;
import java.util.regex.Pattern;

/**
 * The app's window: mdBun's pages, from its server on the phone (see ServerService), in a
 * browser view of the app's own. First it asks for "all files access", which Bun needs to read
 * and write files by their paths. A Markdown file opened with mdBun from a file manager is
 * shown, and "Open folder…" picks a folder to show, which is then the one mdBun starts on.
 * "Your name…" and "Editor…" set what `md --name` and `md --editor` set on a computer; the
 * editor is another app, or a command that Termux runs. "Help" shows mdBun's own documents,
 * which the app carries: this app's page first, which links to the manual.
 */
public class MainActivity extends Activity {
    private static final int PICK_FOLDER = 1;
    private static final int MENU_FOLDER = 1, MENU_BROWSER = 2, MENU_LOG = 3, MENU_STOP = 4, MENU_LICENCES = 5,
        MENU_NAME = 6, MENU_EDITOR = 7, MENU_HELP = 8;
    /** The app's own page among mdBun's documents, which the server shows (HELP_URL in server.ts). */
    private static final String HELP = "/__help/android/README.md";
    /** How an editor is asked to open a file: as Markdown before plain text, to edit before to show. */
    private static final String[] EDITOR_TYPES = {"text/markdown", "text/plain"};
    private static final String[] EDITOR_ACTIONS = {Intent.ACTION_EDIT, Intent.ACTION_VIEW};

    private static final String TERMUX = "com.termux";
    private static final String TERMUX_BIN = "/data/data/com.termux/files/usr/bin/";
    /** Android's permission, which Termux defines, to have Termux run a command. */
    private static final String TERMUX_RUN = "com.termux.permission.RUN_COMMAND";
    /** An app's package, as the editor's setting names one; anything else is a command (ANDROID_APP in server.ts). */
    private static final Pattern APP = Pattern.compile("[A-Za-z]\\w*(?:\\.[A-Za-z_]\\w*)+(?:/[\\w.$]+)?");

    /** The window while it is to be seen: only then may the app start another (see openInEditor). */
    static volatile MainActivity front;

    private final Handler ui = new Handler(Looper.getMainLooper());
    private WebView web;
    private LinearLayout gate;
    private TextView gateText;
    private Button gateButton;
    /** A file to show once the server answers (from Open with). */
    private Intent pending;
    private boolean ready;
    private boolean waiting;
    /** The dialog that asks which editor, while it is open. */
    private AlertDialog asking;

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
    protected void onStart() {
        super.onStart();
        front = this;
    }

    @Override
    protected void onStop() {
        if (front == this) front = null;
        super.onStop();
    }

    @Override
    protected void onDestroy() {
        // (answers the server, if it is waiting to hear which editor)
        if (asking != null) asking.dismiss();
        super.onDestroy();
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
        menu.add(0, MENU_NAME, 0, "Your name…");
        menu.add(0, MENU_EDITOR, 0, "Editor…");
        menu.add(0, MENU_HELP, 0, "Help");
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
            case MENU_NAME:
                askName();
                return true;
            case MENU_EDITOR:
                pickEditor(true, set -> {
                    if (set != null) toast("The Editor button opens a file in " + editorName(set) + ".");
                });
                return true;
            case MENU_HELP:
                if (ready) web.loadUrl("http://localhost:" + ServerService.PORT + HELP);
                else toast("Help is shown once mdBun has started.");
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

    /** "Your name…": whose the changes made from a page are (as `md --name` sets). */
    private void askName() {
        EditText input = new EditText(this);
        input.setSingleLine();
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PERSON_NAME
            | InputType.TYPE_TEXT_FLAG_CAP_WORDS);
        input.setHint("Your name");
        input.setText(ServerService.setting(this, "name"));
        input.setSelection(input.getText().length());
        FrameLayout box = new FrameLayout(this);
        int pad = (int) (20 * getResources().getDisplayMetrics().density);
        box.setPadding(pad, 0, pad, 0);
        box.addView(input);
        new AlertDialog.Builder(this)
            .setTitle("Your name")
            .setMessage("The changes you make from a page are marked as yours, with this name. "
                + "Leave it empty to set none.")
            .setView(box)
            .setPositiveButton("Set", (d, which) -> {
                try {
                    ServerService.set(this, "name", input.getText().toString());
                } catch (IOException e) {
                    toast("The name couldn't be kept: " + e.getMessage());
                    return;
                }
                String now = ServerService.setting(this, "name");
                toast(now.isEmpty() ? "No name is set." : "Your changes are marked as made by " + now + ".");
            })
            .setNegativeButton("Cancel", null)
            .show();
    }

    /** The apps that offer to open a Markdown or a text file, by package, with their names. */
    private Map<String, String> editors() {
        PackageManager pm = getPackageManager();
        Uri sample = FileShare.uriOf("/note.md");
        Map<String, String> found = new HashMap<>();
        for (String type : EDITOR_TYPES) {
            for (String action : EDITOR_ACTIONS) {
                Intent ask = new Intent(action).setDataAndType(sample, type);
                for (ResolveInfo r : pm.queryIntentActivities(ask, PackageManager.MATCH_DEFAULT_ONLY)) {
                    String app = r.activityInfo.packageName;
                    // (not Termux as an app that opens a file: see askTermuxCommand)
                    if (!app.equals(getPackageName()) && !app.equals(TERMUX)) {
                        found.put(app, String.valueOf(r.activityInfo.applicationInfo.loadLabel(pm)));
                    }
                }
            }
        }
        return found;
    }

    private String labelOf(String app) {
        try {
            PackageManager pm = getPackageManager();
            return String.valueOf(pm.getApplicationInfo(app, 0).loadLabel(pm));
        } catch (Exception e) {
            return app;
        }
    }

    /** What is set as the editor, as the reader knows it: an app's name, or a command in Termux. */
    private String editorName(String set) {
        return APP.matcher(set).matches() ? labelOf(set) : "Termux, with " + set;
    }

    private boolean hasTermux() {
        try {
            getPackageManager().getPackageInfo(TERMUX, 0);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    private boolean setEditor(String value) {
        try {
            ServerService.set(this, "editor", value);
            return true;
        } catch (IOException e) {
            toast("The editor couldn't be kept: " + e.getMessage());
            return false;
        }
    }

    /**
     * "Editor…": what the page's Editor button opens a file in (as `md --editor` sets). It is
     * an app, picked from those that offer to open such a file, or, where Termux is installed,
     * a command for Termux to run (see askTermuxCommand). Then: what was set, or null if
     * nothing was. From the menu, what is set can also be forgotten.
     */
    private void pickEditor(boolean fromMenu, Consumer<String> then) {
        Map<String, String> found = editors();
        List<String> apps = new ArrayList<>(found.keySet());
        apps.sort((a, b) -> found.get(a).compareToIgnoreCase(found.get(b)));
        List<String> names = new ArrayList<>();
        for (String app : apps) names.add(found.get(app));
        String set = ServerService.setting(this, "editor");
        boolean command = !set.isEmpty() && !APP.matcher(set).matches();
        boolean termux = hasTermux();
        if (termux) names.add(command ? "Termux, with " + set + "…" : "Termux, with nvim or another editor in it…");
        boolean[] picked = {false};

        AlertDialog.Builder dialog = new AlertDialog.Builder(this).setNegativeButton("Cancel", null);
        if (names.isEmpty()) {
            dialog.setTitle("Editor").setMessage("No app on this phone offers to open a Markdown or a text file. "
                + "Install an editor for text, and it will be listed here.");
        } else {
            dialog.setTitle("The Editor button opens a file in");
            int now = command && termux ? apps.size() : apps.indexOf(set);
            dialog.setSingleChoiceItems(names.toArray(new String[0]), now, (d, which) -> {
                // (then: here, or after the dialog that follows)
                picked[0] = true;
                d.dismiss();
                if (which == apps.size()) askTermuxCommand(fromMenu, command ? set : "nvim", then);
                else then.accept(setEditor(apps.get(which)) ? apps.get(which) : null);
            });
        }
        if (fromMenu && !set.isEmpty()) {
            dialog.setNeutralButton("Forget", (d, which) -> {
                if (setEditor("")) toast("No editor is set: the Editor button will ask which.");
            });
        }
        dialog.setOnDismissListener(d -> {
            if (asking == d) asking = null;
            if (!picked[0]) then.accept(null);
        });
        AlertDialog shown = dialog.show();
        if (!fromMenu) asking = shown;
    }

    /**
     * An editor that runs in Termux, as nvim: the command that Termux is to run. The server
     * adds the file to it, and the line (see openFromApp in server.ts, and runInTermux).
     * Opening the file "with Termux" as with any app would not do: Termux then makes a copy
     * of the file in its ~/downloads and edits the copy.
     */
    private void askTermuxCommand(boolean fromMenu, String start, Consumer<String> then) {
        EditText input = new EditText(this);
        input.setSingleLine();
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        input.setTypeface(Typeface.MONOSPACE);
        input.setText(start);
        input.setSelection(input.getText().length());
        FrameLayout box = new FrameLayout(this);
        int pad = (int) (20 * getResources().getDisplayMetrics().density);
        box.setPadding(pad, 0, pad, 0);
        box.addView(input);
        boolean[] set = {false};
        AlertDialog shown = new AlertDialog.Builder(this)
            .setTitle("Editor in Termux")
            .setMessage("The command that edits a file in Termux, such as nvim or micro. mdBun adds the file "
                + "and the line to it.\n\nTermux has to be told to take commands from other apps, with this line in "
                + "~/.termux/termux.properties:\n\nallow-external-apps = true\n\nAndroid then asks you to let mdBun "
                + "run commands in Termux.")
            .setView(box)
            .setPositiveButton("Set", (d, which) -> {
                String command = input.getText().toString().trim();
                if (command.isEmpty()) return;
                if (APP.matcher(command).matches()) {
                    toast("A command with a dot in its name is taken for an app: write its whole path.");
                    return;
                }
                if (!setEditor(command)) return;
                set[0] = true;
                // (asked for now; from the Editor button, runInTermux asks in a moment)
                if (fromMenu && checkSelfPermission(TERMUX_RUN) != PackageManager.PERMISSION_GRANTED) {
                    requestPermissions(new String[] {TERMUX_RUN}, 0);
                }
                then.accept(ServerService.setting(this, "editor"));
            })
            .setNegativeButton("Cancel", null)
            .setOnDismissListener(d -> {
                if (asking == d) asking = null;
                if (!set[0]) then.accept(null);
            })
            .show();
        if (!fromMenu) asking = shown;
    }

    /**
     * The page's Editor button, where the editor is an app, as the server asks for it (see
     * ServerService.answerEditor). Then: "ok" and the editor's name, or why not. With no
     * editor set, the reader is asked which: then "picked", for the server to ask again with
     * what is now set. So too where Termux is set as an app that opens a file, as could be
     * picked once: it would edit a copy (see askTermuxCommand).
     */
    void openInEditor(String path, String app, Consumer<String> then) {
        if (!app.isEmpty() && !app.equals(TERMUX)) {
            then.accept(startEditor(path, app));
            return;
        }
        pickEditor(false, picked -> then.accept(picked == null ? "No editor was picked." : "picked"));
    }

    /**
     * The page's Editor button, where the editor is a command in Termux (see
     * ServerService.answerTermux): Termux is asked to run it in a new session of its terminal,
     * as it lets other apps ask (its RUN_COMMAND), and to say to `said` how that went. Null if
     * it was asked, or else why it wasn't.
     *
     * Termux takes this only from an app that Android's permission for it was given, and
     * only if its own settings allow it, which it says to `said` if they don't. Its window is
     * opened from here, since Termux can bring it to the front itself only where it is let
     * draw over other apps.
     */
    String runInTermux(String[] command, PendingIntent said) {
        if (!hasTermux()) {
            return "Termux isn't installed. Pick another editor under Editor… in mdBun's menu (⋮).";
        }
        if (checkSelfPermission(TERMUX_RUN) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[] {TERMUX_RUN}, 0);
            return "mdBun needs Android's permission to run commands in Termux. Allow it, then press Editor again. "
                + "If Android didn't ask, it is in Android's settings for the mdBun app, under Permissions, "
                + "Additional permissions.";
        }
        // (Termux looks for a program by its path, not on its PATH)
        String program = command[0].contains("/") ? command[0] : TERMUX_BIN + command[0];
        Intent run = new Intent("com.termux.RUN_COMMAND")
            .setClassName(TERMUX, "com.termux.app.RunCommandService")
            .putExtra("com.termux.RUN_COMMAND_PATH", program)
            .putExtra("com.termux.RUN_COMMAND_ARGUMENTS", Arrays.copyOfRange(command, 1, command.length))
            .putExtra("com.termux.RUN_COMMAND_BACKGROUND", false)
            // (0: the new session is the one shown)
            .putExtra("com.termux.RUN_COMMAND_SESSION_ACTION", "0")
            .putExtra("com.termux.RUN_COMMAND_PENDING_INTENT", said);
        try {
            // (as a foreground service, which Termux makes of it: one of an app that isn't
            // running may not be started otherwise)
            startForegroundService(run);
        } catch (Exception e) {
            return "Termux couldn't be asked to run the editor: " + e.getMessage();
        }
        try {
            Intent window = getPackageManager().getLaunchIntentForPackage(TERMUX);
            if (window != null) startActivity(window);
        } catch (Exception e) {
            // (the session is there when Termux is opened by hand)
        }
        return null;
    }

    /**
     * Android is asked to show the file in the app, which is let read and write it (see
     * FileShare), in a task of its own, as an app started from the launcher has. An app can't
     * be told a line, so the file opens as the app opens files.
     */
    private String startEditor(String path, String app) {
        String name = labelOf(app);
        Uri file = FileShare.uriOf(path);
        for (String type : EDITOR_TYPES) {
            for (String action : EDITOR_ACTIONS) {
                try {
                    startActivity(new Intent(action).setDataAndType(file, type).setPackage(app).addFlags(
                        Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION
                            | Intent.FLAG_GRANT_WRITE_URI_PERMISSION));
                    return "ok " + name;
                } catch (ActivityNotFoundException e) {
                    // (not asked this way: the next)
                } catch (Exception e) {
                    return name + " couldn't be started: " + e.getMessage();
                }
            }
        }
        return name + " has nothing that opens this file, or is no longer installed. "
            + "Pick another under Editor… in mdBun's menu (⋮).";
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
