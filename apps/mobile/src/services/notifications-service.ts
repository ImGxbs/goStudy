/**
 * Local notifications adapter (Stage 7) over expo-notifications.
 *
 * Verified against official Expo docs (SDK 58): remote/push
 * notifications are unavailable in Expo Go on Android since SDK 53
 * and need a development build; LOCAL (scheduled) notifications
 * remain available in Expo Go. This app only ever schedules local
 * notifications — no push token, no server, no account.
 *
 * The module is loaded lazily inside try/catch: if the native
 * module is unavailable in some runtime, planning keeps working
 * and the UI reports reminders as unavailable instead of crashing
 * at startup. Android 13+ needs a notification channel before the
 * permission prompt appears, so the channel is created first.
 * Exact-alarm/battery-optimization limits make delivery
 * best-effort (risk R5) — records never depend on notifications.
 */
import { logBestEffortFailure } from "./diagnostics-service";
import { Platform } from "react-native";

import {
  parseScheduledTriggerMs,
  type DesiredNotification,
  type NotificationPort,
  type ScheduledReminder,
} from "./planning-logic";

interface NotificationsModule {
  setNotificationHandler(handler: {
    handleNotification: () => Promise<{
      shouldShowBanner: boolean;
      shouldShowList: boolean;
      shouldPlaySound: boolean;
      shouldSetBadge: boolean;
    }>;
  }): void;
  setNotificationChannelAsync(
    channelId: string,
    channel: { name: string; importance: number; vibrationPattern?: number[] },
  ): Promise<unknown>;
  getPermissionsAsync(): Promise<{ granted: boolean; canAskAgain: boolean }>;
  requestPermissionsAsync(): Promise<{ granted: boolean; canAskAgain: boolean }>;
  scheduleNotificationAsync(request: {
    identifier: string;
    content: { title: string; body: string; sound?: boolean };
    trigger: { type: string; date: Date; channelId?: string };
  }): Promise<string>;
  cancelScheduledNotificationAsync(identifier: string): Promise<void>;
  getAllScheduledNotificationsAsync(): Promise<
    {
      identifier: string;
      content?: { title?: string | null; body?: string | null } | null;
      trigger?: unknown;
    }[]
  >;
  AndroidImportance: { HIGH: number };
  SchedulableTriggerInputTypes: { DATE: string };
}

let cached: NotificationsModule | null | undefined;

function loadModule(): NotificationsModule | null {
  if (cached !== undefined) return cached;
  try {
    // Lazy require so a missing native module degrades this feature
    // instead of taking down app startup (see header).
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    cached = require("expo-notifications") as NotificationsModule;
  } catch {
    cached = null;
  }
  return cached;
}

export type ReminderPermission = "granted" | "denied" | "undetermined" | "unavailable";

const CHANNEL_ID = "study-reminders";
let handlerReady = false;

async function ensureChannel(mod: NotificationsModule, channelName: string): Promise<void> {
  if (!handlerReady) {
    mod.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      }),
    });
    handlerReady = true;
  }
  if (Platform.OS === "android") {
    await mod.setNotificationChannelAsync(CHANNEL_ID, {
      name: channelName,
      importance: mod.AndroidImportance.HIGH,
      vibrationPattern: [0, 250, 250, 250],
    });
  }
}

export async function reminderPermission(channelName: string): Promise<ReminderPermission> {
  const mod = loadModule();
  if (!mod) return "unavailable";
  try {
    await ensureChannel(mod, channelName);
    const result = await mod.getPermissionsAsync();
    if (result.granted) return "granted";
    return result.canAskAgain ? "undetermined" : "denied";
  } catch (error) {
    logBestEffortFailure("notifications_permission_read_failed", error);
    return "unavailable";
  }
}

/** Ask for permission (localized explanation is shown by the UI first). */
export async function requestReminderPermission(channelName: string): Promise<ReminderPermission> {
  const mod = loadModule();
  if (!mod) return "unavailable";
  try {
    await ensureChannel(mod, channelName);
    const result = await mod.requestPermissionsAsync();
    return result.granted ? "granted" : "denied";
  } catch (error) {
    logBestEffortFailure("notifications_permission_request_failed", error);
    return "unavailable";
  }
}

/**
 * NotificationPort backed by expo-notifications, or null when the
 * native module is unavailable. Scheduling with a deterministic
 * identifier replaces any previous notification with that id.
 */
export function notificationPort(channelName: string): NotificationPort | null {
  const mod = loadModule();
  if (!mod) return null;
  return {
    async schedule(notification: DesiredNotification): Promise<void> {
      await ensureChannel(mod, channelName);
      await mod.scheduleNotificationAsync({
        identifier: notification.identifier,
        content: { title: notification.title, body: notification.body, sound: true },
        trigger: {
          type: mod.SchedulableTriggerInputTypes.DATE,
          date: new Date(notification.fireAtMs),
          channelId: CHANNEL_ID,
        },
      });
    },
    async cancel(identifier: string): Promise<void> {
      await mod.cancelScheduledNotificationAsync(identifier);
    },
    async scheduledIdentifiers(): Promise<string[]> {
      const scheduled = await mod.getAllScheduledNotificationsAsync();
      return scheduled.map((entry) => entry.identifier);
    },
  };
}

/**
 * Slice 5 notification budget: studying today cancels the pending
 * retention nudge immediately (presence kept = no nudge today),
 * even if the student never returns to Home to re-sync. The next
 * Home/Progresso sync schedules the next eligible day. Best-effort.
 */
export async function cancelRetentionNotifications(): Promise<void> {
  const mod = loadModule();
  if (!mod) return;
  try {
    const scheduled = await mod.getAllScheduledNotificationsAsync();
    for (const entry of scheduled) {
      if (entry.identifier.startsWith("retention-")) {
        await mod.cancelScheduledNotificationAsync(entry.identifier);
      }
    }
  } catch (error) {
    logBestEffortFailure("retention_notification_cancel_failed", error);
  }
}

/**
 * Lembretes C: what is actually scheduled on this device, read
 * back from the OS scheduler — the screen's queue is this list,
 * never a re-derived promise. Null when the module is unavailable
 * (distinct from an empty queue). Entries whose trigger carries
 * no readable instant are dropped rather than guessed.
 */
export async function scheduledReminders(): Promise<ScheduledReminder[] | null> {
  const mod = loadModule();
  if (!mod) return null;
  try {
    const scheduled = await mod.getAllScheduledNotificationsAsync();
    const entries: ScheduledReminder[] = [];
    for (const entry of scheduled) {
      const fireAtMs = parseScheduledTriggerMs(entry.trigger);
      if (fireAtMs === null) continue;
      entries.push({
        identifier: entry.identifier,
        title: entry.content?.title ?? "",
        body: entry.content?.body ?? "",
        fireAtMs,
      });
    }
    return entries.sort((a, b) => a.fireAtMs - b.fireAtMs);
  } catch (error) {
    logBestEffortFailure("notifications_scheduled_read_failed", error);
    return null;
  }
}

/**
 * Lembretes C "Testar aviso": one immediate conference ping so
 * "ativados" is verifiable (sound, channel, battery) instead of
 * faith. Outside every managed prefix, so sync never cancels it
 * and it never joins the queue; fires ~2s out so the student can
 * lower the app / lock the screen and still catch it.
 */
export async function sendTestReminder(
  channelName: string,
  title: string,
  body: string,
): Promise<boolean> {
  const mod = loadModule();
  if (!mod) return false;
  try {
    await ensureChannel(mod, channelName);
    await mod.scheduleNotificationAsync({
      identifier: `test-${Date.now()}`,
      content: { title, body, sound: true },
      trigger: {
        type: mod.SchedulableTriggerInputTypes.DATE,
        date: new Date(Date.now() + 2000),
        channelId: CHANNEL_ID,
      },
    });
    return true;
  } catch (error) {
    logBestEffortFailure("notifications_test_send_failed", error);
    return false;
  }
}
