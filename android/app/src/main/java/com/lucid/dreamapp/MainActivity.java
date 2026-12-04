package com.lucid.dreamapp;

import android.graphics.Color;
import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import androidx.activity.SystemBarStyle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // 로컬 플러그인은 super.onCreate() 전에 등록해야 합니다.
        registerPlugin(LucidNativePlugin.class);
        super.onCreate(savedInstanceState);
        // 앱은 항상 어두운 배경이므로, 시스템 테마와 상관없이 상태바/내비게이션바 아이콘을 밝게 고정합니다.
        EdgeToEdge.enable(
            this,
            SystemBarStyle.dark(Color.TRANSPARENT),
            SystemBarStyle.dark(Color.TRANSPARENT)
        );
        // 알림 채널(알람 스트림으로 울리는 WBTB 알람·소리 신호 포함)을 준비합니다.
        NotificationChannels.ensure(this);
    }
}
