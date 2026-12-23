package io.github.colinkeenan.mdbun;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;

import java.io.File;
import java.io.FileNotFoundException;

/**
 * A file of the phone's, as another app is given it: by an address of mdBun's own
 * (content://io.github.colinkeenan.mdbun.files/storage/…/note.md), which Android lets only the
 * app that was handed it read and write. That is how the page's "Editor" button gives a file
 * to the editor (see MainActivity.startEditor): Android refuses to hand an app a bare path.
 * No app can ask for a file here on its own (the provider is not exported).
 */
public class FileShare extends ContentProvider {
    static final String AUTHORITY = "io.github.colinkeenan.mdbun.files";

    private static final int WRITE = ParcelFileDescriptor.MODE_WRITE_ONLY | ParcelFileDescriptor.MODE_CREATE;
    private static final int READ_WRITE = ParcelFileDescriptor.MODE_READ_WRITE | ParcelFileDescriptor.MODE_CREATE;

    static Uri uriOf(String path) {
        return new Uri.Builder().scheme("content").authority(AUTHORITY).path(path).build();
    }

    private static File fileOf(Uri uri) throws FileNotFoundException {
        String path = uri.getPath();
        if (path == null) throw new FileNotFoundException(String.valueOf(uri));
        return new File(path);
    }

    @Override
    public boolean onCreate() {
        return true;
    }

    @Override
    public String getType(Uri uri) {
        String path = String.valueOf(uri.getPath()).toLowerCase();
        return path.endsWith(".md") || path.endsWith(".markdown") ? "text/markdown" : "text/plain";
    }

    /**
     * To write ("w") is to write the file anew, as apps that save over a file expect:
     * Android's own reading of "w" (from 10) leaves the end of a longer file standing.
     */
    @Override
    public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        int how;
        if ("r".equals(mode)) how = ParcelFileDescriptor.MODE_READ_ONLY;
        else if ("w".equals(mode) || "wt".equals(mode)) how = WRITE | ParcelFileDescriptor.MODE_TRUNCATE;
        else if ("wa".equals(mode)) how = WRITE | ParcelFileDescriptor.MODE_APPEND;
        else if ("rw".equals(mode)) how = READ_WRITE;
        else if ("rwt".equals(mode)) how = READ_WRITE | ParcelFileDescriptor.MODE_TRUNCATE;
        else throw new FileNotFoundException("Not a way to open a file: " + mode);
        return ParcelFileDescriptor.open(fileOf(uri), how);
    }

    /** The file's name and size, which apps ask for; and where it is ("_data"), which some do. */
    @Override
    public Cursor query(Uri uri, String[] projection, String selection, String[] args, String order) {
        File file;
        try {
            file = fileOf(uri);
        } catch (FileNotFoundException e) {
            return null;
        }
        String[] columns = projection != null ? projection
            : new String[] {OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE};
        Object[] row = new Object[columns.length];
        for (int i = 0; i < columns.length; i++) {
            if (OpenableColumns.DISPLAY_NAME.equals(columns[i])) row[i] = file.getName();
            else if (OpenableColumns.SIZE.equals(columns[i])) row[i] = file.length();
            else if ("_data".equals(columns[i])) row[i] = file.getPath();
        }
        MatrixCursor cursor = new MatrixCursor(columns, 1);
        cursor.addRow(row);
        return cursor;
    }

    @Override
    public Uri insert(Uri uri, ContentValues values) {
        throw new UnsupportedOperationException();
    }

    @Override
    public int update(Uri uri, ContentValues values, String selection, String[] args) {
        throw new UnsupportedOperationException();
    }

    @Override
    public int delete(Uri uri, String selection, String[] args) {
        throw new UnsupportedOperationException();
    }
}
