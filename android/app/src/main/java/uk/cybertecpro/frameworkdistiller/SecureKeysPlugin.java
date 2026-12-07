package uk.cybertecpro.frameworkdistiller;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.Map;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Stores the user's AI API keys encrypted with an AES-256-GCM key held in the Android
 * Keystore (the key never leaves the Keystore). Ciphertext lives in a private
 * SharedPreferences file. Replaces plain WebView localStorage for keys.
 */
@CapacitorPlugin(name = "SecureKeys")
public class SecureKeysPlugin extends Plugin {
    private static final String KEYSTORE = "AndroidKeyStore";
    private static final String ALIAS = "fd-api-keys-v1";
    private static final String PREFS = "fd_secure_keys";
    private static final int IV_BYTES = 12;
    private static final int TAG_BITS = 128;

    private SecretKey key() throws Exception {
        KeyStore ks = KeyStore.getInstance(KEYSTORE);
        ks.load(null);
        if (ks.containsAlias(ALIAS)) {
            return ((KeyStore.SecretKeyEntry) ks.getEntry(ALIAS, null)).getSecretKey();
        }
        KeyGenerator gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE);
        gen.init(new KeyGenParameterSpec.Builder(ALIAS,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build());
        return gen.generateKey();
    }

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private String encrypt(String plain) throws Exception {
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.ENCRYPT_MODE, key());
        byte[] iv = c.getIV();
        byte[] ct = c.doFinal(plain.getBytes(StandardCharsets.UTF_8));
        ByteBuffer buf = ByteBuffer.allocate(iv.length + ct.length);
        buf.put(iv).put(ct);
        return Base64.encodeToString(buf.array(), Base64.NO_WRAP);
    }

    private String decrypt(String stored) throws Exception {
        byte[] all = Base64.decode(stored, Base64.NO_WRAP);
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(TAG_BITS, all, 0, IV_BYTES));
        byte[] pt = c.doFinal(all, IV_BYTES, all.length - IV_BYTES);
        return new String(pt, StandardCharsets.UTF_8);
    }

    @PluginMethod
    public void getAll(PluginCall call) {
        JSObject values = new JSObject();
        for (Map.Entry<String, ?> e : prefs().getAll().entrySet()) {
            if (!(e.getValue() instanceof String)) continue;
            try {
                values.put(e.getKey(), decrypt((String) e.getValue()));
            } catch (Exception ex) {
                // Unreadable entry (e.g. Keystore reset after a device restore): drop it so the
                // app asks for the key again instead of failing every time.
                prefs().edit().remove(e.getKey()).apply();
            }
        }
        JSObject ret = new JSObject();
        ret.put("values", values);
        call.resolve(ret);
    }

    @PluginMethod
    public void set(PluginCall call) {
        String name = call.getString("name");
        String value = call.getString("value");
        if (name == null || name.isEmpty() || value == null) {
            call.reject("name and value are required");
            return;
        }
        try {
            prefs().edit().putString(name, encrypt(value)).commit();
            call.resolve();
        } catch (Exception ex) {
            call.reject("Could not store the key securely: " + ex.getMessage());
        }
    }

    @PluginMethod
    public void remove(PluginCall call) {
        String name = call.getString("name");
        if (name != null) prefs().edit().remove(name).commit();
        call.resolve();
    }
}
