package com.lucid.dreamapp;

import android.content.Intent;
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
        dropReplayedNotificationTap(savedInstanceState);
        super.onCreate(savedInstanceState);
        // 앱은 항상 어두운 배경이므로, 시스템 테마와 상관없이 상태바/내비게이션바 아이콘을 밝게 고정합니다.
        EdgeToEdge.enable(
            this,
            SystemBarStyle.dark(Color.TRANSPARENT),
            SystemBarStyle.dark(Color.TRANSPARENT)
        );
        // 알림 채널(알람 스트림으로 울리는 WBTB 알람·소리 신호 포함)을 준비합니다.
        NotificationChannels.ensure(this);
        applyTextZoom();
    }

    /**
     * 안드로이드는 액티비티를 다시 만들 때(프로세스가 정리된 뒤 복원, 최근 앱 목록에서 다시 열기)
     * 처음 띄웠던 인텐트를 그대로 다시 전달합니다. 알림을 눌러 연 적이 있으면 그 알림이 또 '눌린' 것처럼
     * 처리되어 엉뚱한 화면으로 가거나 오늘 밤 WBTB 알람이 취소될 수 있으므로, 그런 경우에는 알림 정보를 지웁니다.
     */
    private void dropReplayedNotificationTap(Bundle savedInstanceState) {
        Intent intent = getIntent();
        if (intent == null) return;
        boolean fromHistory = (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0;
        if (savedInstanceState != null || fromHistory) {
            // @capacitor/local-notifications 의 LocalNotificationManager.NOTIFICATION_INTENT_KEY
            intent.removeExtra("LocalNotificationId");
        }
    }

    /**
     * 시스템 글자 크기 설정을 따르되, 화면 배치가 깨지지 않는 범위(85%~130%)로 제한합니다.
     * (WebView 는 기본적으로 시스템 글자 배율을 그대로 적용해 200% 까지 커질 수 있습니다.)
     */
    private void applyTextZoom() {
        if (getBridge() == null || getBridge().getWebView() == null) return;
        float scale = getResources().getConfiguration().fontScale;
        int zoom = Math.round(Math.max(0.85f, Math.min(scale, 1.3f)) * 100f);
        getBridge().getWebView().getSettings().setTextZoom(zoom);
    }
}
