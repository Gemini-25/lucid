package com.lucid.dreamapp;

import android.app.Activity;
import android.view.WindowManager;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * 웹 코드(src/lib/platform.ts)에서 호출하는 작은 네이티브 기능 모음.
 * - keepAwake / allowSleep: 안내 세션 중 화면이 꺼지지 않게 합니다.
 */
@CapacitorPlugin(name = "LucidNative")
public class LucidNativePlugin extends Plugin {

    @PluginMethod
    public void keepAwake(PluginCall call) {
        setKeepScreenOn(true);
        call.resolve();
    }

    @PluginMethod
    public void allowSleep(PluginCall call) {
        setKeepScreenOn(false);
        call.resolve();
    }

    private void setKeepScreenOn(final boolean on) {
        final Activity activity = getActivity();
        if (activity == null) {
            return;
        }
        activity.runOnUiThread(() -> {
            try {
                if (on) {
                    activity.getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                } else {
                    activity.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                }
            } catch (Exception ignored) {
                // 화면 유지 실패는 치명적이지 않으므로 무시합니다.
            }
        });
    }
}
