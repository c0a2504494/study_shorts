package com.studyshorts.app

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import java.util.Calendar

/**
 * Daily study reminder. Uses inexact alarms (setAndAllowWhileIdle) so no
 * SCHEDULE_EXACT_ALARM permission is needed; the receiver reschedules the
 * next day each time it fires, and BootReceiver re-arms after reboot.
 */
object ReminderScheduler {
    private const val KEY_MINUTES = "reminderMinutes" // -1 = off
    private const val CHANNEL_ID = "study_reminder"
    private const val REQ_CODE = 7001
    const val NOTIFY_ID = 7001

    fun minutesOfDay(context: Context): Int =
        prefs(context).getInt(KEY_MINUTES, -1)

    fun timeString(context: Context): String {
        val m = minutesOfDay(context)
        return if (m < 0) "" else "%02d:%02d".format(m / 60, m % 60)
    }

    fun setTime(context: Context, minutes: Int) {
        prefs(context).edit().putInt(KEY_MINUTES, minutes).apply()
        if (minutes < 0) cancel(context) else schedule(context, minutes)
    }

    fun schedule(context: Context, minutes: Int) {
        val trigger = Calendar.getInstance().apply {
            set(Calendar.HOUR_OF_DAY, minutes / 60)
            set(Calendar.MINUTE, minutes % 60)
            set(Calendar.SECOND, 0)
            set(Calendar.MILLISECOND, 0)
            if (timeInMillis <= System.currentTimeMillis()) add(Calendar.DAY_OF_YEAR, 1)
        }
        alarmManager(context).setAndAllowWhileIdle(
            AlarmManager.RTC_WAKEUP, trigger.timeInMillis, pendingIntent(context))
    }

    fun cancel(context: Context) {
        alarmManager(context).cancel(pendingIntent(context))
    }

    private fun pendingIntent(context: Context): PendingIntent =
        PendingIntent.getBroadcast(
            context, REQ_CODE,
            Intent(context, ReminderReceiver::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)

    private fun alarmManager(context: Context) =
        context.getSystemService(Context.ALARM_SERVICE) as AlarmManager

    private fun prefs(context: Context) =
        context.getSharedPreferences("studyshorts", Context.MODE_PRIVATE)
}

class ReminderReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        showNotification(context)
        val m = ReminderScheduler.minutesOfDay(context)
        if (m >= 0) ReminderScheduler.schedule(context, m)
    }

    private fun showNotification(context: Context) {
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.createNotificationChannel(
            NotificationChannel(
                ReminderScheduler.CHANNEL_ID,
                context.getString(R.string.reminder_channel_name),
                NotificationManager.IMPORTANCE_DEFAULT))
        val open = PendingIntent.getActivity(
            context, 0,
            Intent(context, MainActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val notification = Notification.Builder(context, ReminderScheduler.CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(context.getString(R.string.app_name))
            .setContentText(context.getString(R.string.reminder_text))
            .setContentIntent(open)
            .setAutoCancel(true)
            .build()
        nm.notify(ReminderScheduler.NOTIFY_ID, notification)
    }
}

class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_BOOT_COMPLETED) return
        val m = ReminderScheduler.minutesOfDay(context)
        if (m >= 0) ReminderScheduler.schedule(context, m)
    }
}
