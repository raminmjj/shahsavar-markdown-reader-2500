package ir.markdownreader.fixture;

import android.app.Activity;
import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Intent;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.Bundle;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;

public class OpenWithFixture extends Activity {
    private static final String MIME = "application/octet-stream";

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        Uri uri = Uri.parse("content://ir.markdownreader.fixture.documents/" +
            getIntent().getStringExtra("document"));
        Intent view = new Intent(Intent.ACTION_VIEW)
            .setPackage(getIntent().getStringExtra("reader"))
            .setDataAndType(uri, MIME)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        startActivity(view);
        finish();
    }

    public static class Documents extends ContentProvider {
        @Override public boolean onCreate() { return true; }
        @Override public String getType(Uri uri) { return MIME; }

        @Override
        public Cursor query(Uri uri, String[] projection, String selection, String[] args, String order) {
            String name = switch (uri.getLastPathSegment()) {
                case "101" -> "cold.start.MD";
                case "102" -> "warm.start.markdown";
                default -> "unsupported.txt";
            };
            MatrixCursor cursor = new MatrixCursor(new String[]{OpenableColumns.DISPLAY_NAME});
            cursor.addRow(new Object[]{name});
            return cursor;
        }

        @Override
        public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
            String document = switch (uri.getLastPathSegment()) {
                case "101" -> "# Cold Markdown document\n\n"
                    + "A long document for testing the toolbar while scrolling.\n\n".repeat(75)
                    + "End of the scroll test document.";
                case "102" -> "# Warm Markdown document";
                default -> throw new FileNotFoundException();
            };
            File file = new File(getContext().getCacheDir(), uri.getLastPathSegment());
            try (FileOutputStream stream = new FileOutputStream(file)) {
                stream.write(document.getBytes(StandardCharsets.UTF_8));
            } catch (IOException error) {
                throw new FileNotFoundException(error.getMessage());
            }
            return ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY);
        }

        @Override public Uri insert(Uri uri, ContentValues values) { throw new UnsupportedOperationException(); }
        @Override public int update(Uri uri, ContentValues values, String selection, String[] args) {
            throw new UnsupportedOperationException();
        }
        @Override public int delete(Uri uri, String selection, String[] args) {
            throw new UnsupportedOperationException();
        }
    }
}
