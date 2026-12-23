package com.nakorly.gymtime;

import android.service.notification.NotificationListenerService;

/**
 * Deliberately empty.
 *
 * Android only tells an app which song is playing if the user has granted it
 * "notification access", and that permission is tied to a service like this
 * one. Gym Time never reads notifications: it uses the access solely to ask
 * the system for the current track (see GymTimePlugin.activeController).
 * The feature is off until the user turns it on in Settings.
 */
public class NowPlayingService extends NotificationListenerService {}
