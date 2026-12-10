package io.github.jonygelvez.entrenos;

import android.content.Context;
import android.os.Build;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import android.view.WindowManager;
import com.getcapacitor.JSArray;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Pequeño puente propio entre la app web y Android para dos cosas que el
 * WebView no hace bien solo: mantener la pantalla encendida (cronómetros)
 * y vibrar con patrones (Kegel, vacío, descansos).
 * Desde JavaScript: Capacitor.registerPlugin('Nativo').pantalla({ encendida: true })
 */
@CapacitorPlugin(name = "Nativo")
public class NativoPlugin extends Plugin {

    @PluginMethod
    public void pantalla(PluginCall call) {
        boolean encendida = Boolean.TRUE.equals(call.getBoolean("encendida", false));
        getActivity().runOnUiThread(() -> {
            if (encendida) {
                getActivity().getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            } else {
                getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void vibrar(PluginCall call) {
        try {
            JSArray arr = call.getArray("patron", new JSArray());
            // Patrón web: [vibra, pausa, vibra, ...]. Android: [espera, vibra, pausa, ...]
            long[] patron = new long[arr.length() + 1];
            patron[0] = 0;
            for (int i = 0; i < arr.length(); i++) patron[i + 1] = arr.getLong(i);
            Vibrator v;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                VibratorManager vm = (VibratorManager) getContext().getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
                v = vm.getDefaultVibrator();
            } else {
                v = (Vibrator) getContext().getSystemService(Context.VIBRATOR_SERVICE);
            }
            if (v != null && v.hasVibrator() && patron.length > 1) {
                v.vibrate(VibrationEffect.createWaveform(patron, -1));
            }
            call.resolve();
        } catch (Exception e) {
            call.reject("No se pudo vibrar", e);
        }
    }
}
