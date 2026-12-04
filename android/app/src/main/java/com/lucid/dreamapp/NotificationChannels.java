package com.lucid.dreamapp;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.ContentResolver;
import android.content.Context;
import android.media.AudioAttributes;
import android.net.Uri;
import android.util.Log;

/**
 * 알림 채널 정의. 채널 ID 는 src/lib/notifications.ts 의 CHANNEL 과 반드시 같아야 합니다.
 *
 * WBTB 알람과 소리 신호는 "알람" 용도(USAGE_ALARM)로 만들어서
 * 휴대폰이 무음/진동 모드여도 알람 음량으로 울리게 합니다.
 * (채널의 소리는 한 번 만들면 바꿀 수 없으므로, 소리를 바꿀 때는 ID 의 버전을 올리세요.)
 */
public final class NotificationChannels {

    private static final String TAG = "LucidChannels";

    private NotificationChannels() {}

    public static void ensure(Context context) {
        try {
            NotificationManager nm = context.getSystemService(NotificationManager.class);
            if (nm == null) {
                return;
            }
            create(nm, context, "lucid_rc_v1", "현실 확인 알림",
                "낮 동안 무작위 시각에 울리는 현실 확인 알림",
                NotificationManager.IMPORTANCE_DEFAULT, "lucid_rc", AudioAttributes.USAGE_NOTIFICATION, true);
            create(nm, context, "lucid_morning_v1", "아침 꿈 일기 알림",
                "아침에 꿈을 기록하도록 알려 주는 알림",
                NotificationManager.IMPORTANCE_DEFAULT, "lucid_rc", AudioAttributes.USAGE_NOTIFICATION, false);
            create(nm, context, "lucid_wbtb_v1", "WBTB 알람",
                "잠든 뒤 정해진 시간에 깨워 주는 부드러운 알람 (알람 음량 사용)",
                NotificationManager.IMPORTANCE_HIGH, "lucid_wbtb", AudioAttributes.USAGE_ALARM, true);
            create(nm, context, "lucid_cue_soft_v1", "소리 신호 (작게)",
                "REM 수면 구간에 조용히 울리는 루시드 신호 (알람 음량 사용)",
                NotificationManager.IMPORTANCE_DEFAULT, "lucid_cue_soft", AudioAttributes.USAGE_ALARM, false);
            create(nm, context, "lucid_cue_medium_v1", "소리 신호 (보통)",
                "REM 수면 구간에 울리는 루시드 신호 (알람 음량 사용)",
                NotificationManager.IMPORTANCE_DEFAULT, "lucid_cue_medium", AudioAttributes.USAGE_ALARM, false);
            create(nm, context, "lucid_cue_loud_v1", "소리 신호 (크게)",
                "REM 수면 구간에 울리는 루시드 신호 (알람 음량 사용)",
                NotificationManager.IMPORTANCE_DEFAULT, "lucid_cue_loud", AudioAttributes.USAGE_ALARM, false);
        } catch (Exception e) {
            Log.w(TAG, "알림 채널을 만들지 못했습니다", e);
        }
    }

    private static void create(
        NotificationManager nm,
        Context context,
        String id,
        String name,
        String description,
        int importance,
        String rawSound,
        int usage,
        boolean vibrate
    ) {
        NotificationChannel channel = new NotificationChannel(id, name, importance);
        channel.setDescription(description);
        channel.enableVibration(vibrate);
        channel.enableLights(false);
        channel.setShowBadge(false);
        AudioAttributes attributes = new AudioAttributes.Builder()
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .setUsage(usage)
            .build();
        Uri sound = Uri.parse(
            ContentResolver.SCHEME_ANDROID_RESOURCE + "://" + context.getPackageName() + "/raw/" + rawSound
        );
        channel.setSound(sound, attributes);
        nm.createNotificationChannel(channel);
    }
}
