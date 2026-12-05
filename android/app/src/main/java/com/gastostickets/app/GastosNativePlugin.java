package com.gastostickets.app;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.ContentValues;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.DocumentsContract;
import android.provider.OpenableColumns;
import android.provider.Settings;
import android.util.Base64;

import androidx.activity.result.ActivityResult;
import androidx.core.content.FileProvider;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import org.json.JSONObject;

/**
 * Funciones nativas propias:
 *  - pickFile: elegir un archivo (informe .xlsx de un técnico) y devolver su contenido.
 *  - openUrl: abrir un enlace fuera de la app.
 *  - shareFiles: compartir el informe (PDF y Excel) por WhatsApp, correo...
 *  - installApk: descargar una actualización e iniciar su instalación.
 */
@CapacitorPlugin(name = "GastosNative")
public class GastosNativePlugin extends Plugin {

    private static final int MAX_FILE_BYTES = 40 * 1024 * 1024;
    private static final int MAX_APK_BYTES = 80 * 1024 * 1024;

    /** Fondo de ventana claro e iconos oscuros en las barras del sistema. */
    static void applyAppearance(Activity activity) {
        activity.getWindow().setBackgroundDrawable(new android.graphics.drawable.ColorDrawable(0xFFF4F5F2));
        androidx.core.view.WindowInsetsControllerCompat c = androidx.core.view.WindowCompat.getInsetsController(activity.getWindow(), activity.getWindow().getDecorView());
        c.setAppearanceLightStatusBars(true);
        c.setAppearanceLightNavigationBars(true);
    }

    @PluginMethod
    public void pickFile(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("*/*");
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        startActivityForResult(call, intent, "pickResult");
    }

    @ActivityCallback
    private void pickResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) {
            JSObject r = new JSObject();
            r.put("cancelled", true);
            call.resolve(r);
            return;
        }
        Uri uri = result.getData().getData();
        try {
            String name = "";
            Cursor c = getContext().getContentResolver().query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null);
            if (c != null) {
                try {
                    if (c.moveToFirst()) name = c.getString(0);
                } finally {
                    c.close();
                }
            }
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            InputStream in = getContext().getContentResolver().openInputStream(uri);
            if (in == null) {
                call.reject("No se pudo abrir el archivo");
                return;
            }
            try {
                byte[] buf = new byte[16384];
                int n;
                while ((n = in.read(buf)) > 0) {
                    out.write(buf, 0, n);
                    if (out.size() > MAX_FILE_BYTES) {
                        call.reject("El archivo es demasiado grande");
                        return;
                    }
                }
            } finally {
                in.close();
            }
            JSObject r = new JSObject();
            r.put("cancelled", false);
            r.put("name", name == null ? "" : name);
            r.put("uri", uri.toString());
            r.put("data", Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP));
            call.resolve(r);
        } catch (Exception e) {
            call.reject("No se pudo leer el archivo: " + e.getMessage());
        }
    }



    /**
     * Comparte uno o varios archivos (el PDF y el Excel del informe).
     * Se hace aquí y no con el plugin Share porque, con varios archivos, ese plugin
     * no da permiso de lectura a la app de destino y WhatsApp no recibe nada.
     */
    @PluginMethod
    public void shareFiles(PluginCall call) {
        final Activity activity = getActivity();
        if (activity == null) {
            call.reject("La app no está en primer plano");
            return;
        }
        JSArray files = call.getArray("files");
        String title = call.getString("title", "");
        if (files == null || files.length() == 0) {
            call.reject("No hay archivos que compartir");
            return;
        }
        try {
            File dir = new File(activity.getCacheDir(), "informes");
            if (!dir.exists()) dir.mkdirs();
            File[] old = dir.listFiles();
            if (old != null) for (File f : old) f.delete();
            ArrayList<Uri> uris = new ArrayList<>();
            ClipData clip = null;
            String type = null;
            for (int i = 0; i < files.length(); i++) {
                JSONObject o = files.getJSONObject(i);
                String name = o.getString("name");
                String mime = o.optString("mime", "application/octet-stream");
                if (!name.matches("[A-Za-z0-9_.\\-]+")) throw new Exception("Nombre de archivo no válido: " + name);
                byte[] bytes = Base64.decode(o.getString("data"), Base64.DEFAULT);
                File f = new File(dir, name);
                OutputStream os = new FileOutputStream(f);
                try {
                    os.write(bytes);
                } finally {
                    os.close();
                }
                Uri uri = FileProvider.getUriForFile(activity, activity.getPackageName() + ".fileprovider", f);
                uris.add(uri);
                if (clip == null) clip = ClipData.newRawUri(name, uri);
                else clip.addItem(new ClipData.Item(uri));
                type = type == null ? mime : (type.equals(mime) ? type : "*/*");
            }
            Intent send = new Intent(uris.size() > 1 ? Intent.ACTION_SEND_MULTIPLE : Intent.ACTION_SEND);
            send.setType(type);
            if (uris.size() > 1) send.putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris);
            else send.putExtra(Intent.EXTRA_STREAM, uris.get(0));
            if (title != null && !title.isEmpty()) send.putExtra(Intent.EXTRA_SUBJECT, title);
            send.setClipData(clip);
            send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            Intent chooser = Intent.createChooser(send, "Enviar informe");
            chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            activity.startActivity(chooser);
            call.resolve();
        } catch (Exception e) {
            call.reject("No se pudo compartir: " + e.getMessage());
        }
    }

    @PluginMethod
    public void openUrl(PluginCall call) {
        String url = call.getString("url");
        if (url == null || !(url.startsWith("https://") || url.startsWith("http://") || url.startsWith("sms:"))) {
            call.reject("Enlace no válido");
            return;
        }
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (ActivityNotFoundException e) {
            call.reject("No hay ninguna aplicación para abrir el enlace");
        }
    }

    @PluginMethod
    public void installApk(final PluginCall call) {
        final String url = call.getString("url");
        if (url == null || !url.startsWith("https://")) {
            call.reject("Enlace no válido");
            return;
        }
        final Activity activity = getActivity();
        if (activity == null) {
            call.reject("La app no está en primer plano");
            return;
        }
        // Android pide un permiso especial para instalar APK desde una app.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !activity.getPackageManager().canRequestPackageInstalls()) {
            try {
                Intent s = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + activity.getPackageName()));
                activity.startActivity(s);
            } catch (Exception e) {
                call.reject("No se pudo abrir el permiso de instalación: " + e);
                return;
            }
            JSObject r = new JSObject();
            r.put("needsPermission", true);
            call.resolve(r);
            return;
        }
        new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    File dir = new File(activity.getCacheDir(), "updates");
                    if (!dir.exists()) dir.mkdirs();
                    File[] old = dir.listFiles();
                    if (old != null) for (File f : old) f.delete();
                    final File apk = new File(dir, "gastos-update.apk");

                    HttpURLConnection conn = null;
                    String current = url;
                    for (int i = 0; i < 6; i++) {
                        conn = (HttpURLConnection) new URL(current).openConnection();
                        conn.setInstanceFollowRedirects(false);
                        conn.setConnectTimeout(15000);
                        conn.setReadTimeout(30000);
                        int code = conn.getResponseCode();
                        if (code >= 300 && code < 400) {
                            String loc = conn.getHeaderField("Location");
                            conn.disconnect();
                            if (loc == null || !loc.startsWith("https://")) throw new Exception("Redirección no válida");
                            current = loc;
                            conn = null;
                            continue;
                        }
                        if (code != 200) throw new Exception("El servidor respondió " + code);
                        break;
                    }
                    if (conn == null) throw new Exception("Sin respuesta");
                    long total = 0;
                    InputStream in = conn.getInputStream();
                    OutputStream out = new FileOutputStream(apk);
                    try {
                        byte[] buf = new byte[32768];
                        int n;
                        while ((n = in.read(buf)) > 0) {
                            out.write(buf, 0, n);
                            total += n;
                            if (total > MAX_APK_BYTES) throw new Exception("Archivo demasiado grande");
                        }
                    } finally {
                        out.close();
                        in.close();
                        conn.disconnect();
                    }
                    if (total < 100000) throw new Exception("Descarga incompleta (" + total + " bytes)");
                    final Uri apkUri = FileProvider.getUriForFile(activity, activity.getPackageName() + ".fileprovider", apk);
                    final long size = total;
                    activity.runOnUiThread(new Runnable() {
                        @Override
                        public void run() {
                            try {
                                Intent install = new Intent(Intent.ACTION_VIEW);
                                install.setDataAndType(apkUri, "application/vnd.android.package-archive");
                                install.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                                activity.startActivity(install);
                                JSObject r = new JSObject();
                                r.put("started", true);
                                r.put("bytes", size);
                                call.resolve(r);
                            } catch (Exception e) {
                                call.reject("No se pudo abrir el instalador: " + e);
                            }
                        }
                    });
                } catch (Exception e) {
                    call.reject("No se pudo descargar la actualización: " + e);
                }
            }
        }).start();
    }
}
