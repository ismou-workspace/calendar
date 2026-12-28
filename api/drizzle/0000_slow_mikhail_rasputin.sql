CREATE TABLE `app_keys` (
	`kid` text PRIMARY KEY NOT NULL,
	`private_jwk` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `app_sessions` (
	`token_hash` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`account_email` text NOT NULL,
	`account_name` text NOT NULL,
	`account_avatar` text NOT NULL,
	`account_locale` text DEFAULT 'en' NOT NULL,
	`compact_rows` integer DEFAULT false NOT NULL,
	`reduced_motion` integer DEFAULT false NOT NULL,
	`notification_level` text DEFAULT 'important' NOT NULL,
	`administrator` integer DEFAULT false NOT NULL,
	`permissions` text NOT NULL,
	`id_token` text NOT NULL,
	`sid` text NOT NULL,
	`access_token` text NOT NULL,
	`refresh_token` text,
	`access_token_expires_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `app_sessions_expires_at_index` ON `app_sessions` (`expires_at`);--> statement-breakpoint
CREATE INDEX `app_sessions_sid_index` ON `app_sessions` (`sid`);--> statement-breakpoint
CREATE TABLE `app_sign_in_attempts` (
	`state` text PRIMARY KEY NOT NULL,
	`code_verifier` text NOT NULL,
	`return_path` text NOT NULL,
	`expires_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `calendar_colors` (
	`calendar_id` text NOT NULL,
	`account_id` text NOT NULL,
	`color` text NOT NULL,
	PRIMARY KEY(`calendar_id`, `account_id`),
	FOREIGN KEY (`calendar_id`) REFERENCES `calendars`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `calendar_colors_account_id_index` ON `calendar_colors` (`account_id`);--> statement-breakpoint
CREATE TABLE `calendar_events` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`calendar_id` text NOT NULL,
	`title` text NOT NULL,
	`description` text,
	`location` text,
	`all_day` integer NOT NULL,
	`starts_at` integer NOT NULL,
	`ends_at` integer NOT NULL,
	`last_ends_at` integer,
	`time_zone` text NOT NULL,
	`recurrence` text,
	`exceptions` text NOT NULL,
	`guests` text DEFAULT '[]' NOT NULL,
	`series_id` text,
	`series_start` integer,
	`uid` text NOT NULL,
	`recurrence_id` integer,
	`sequence` integer DEFAULT 0 NOT NULL,
	`organizer` text,
	`organizer_sender` text,
	`organizer_address` text,
	`invited_address` text,
	`answer` text,
	`stamp` integer,
	`told` text,
	`cancelled` integer DEFAULT false NOT NULL,
	`import_batch` text,
	`deleted_at` integer,
	`created_by_account_id` text NOT NULL,
	`created_by_app_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `calendar_events_owner_index` ON `calendar_events` (`owner_id`);--> statement-breakpoint
CREATE INDEX `calendar_events_calendar_index` ON `calendar_events` (`calendar_id`);--> statement-breakpoint
CREATE INDEX `calendar_events_range_index` ON `calendar_events` (`starts_at`,`last_ends_at`);--> statement-breakpoint
CREATE INDEX `calendar_events_series_index` ON `calendar_events` (`series_id`,`series_start`);--> statement-breakpoint
CREATE INDEX `calendar_events_import_index` ON `calendar_events` (`import_batch`);--> statement-breakpoint
CREATE UNIQUE INDEX `calendar_events_uid_index` ON `calendar_events` (`owner_id`,`uid`,case when "series_start" is null then -1 else "series_start" end,case when "recurrence_id" is null then -1 else "recurrence_id" end) WHERE "calendar_events"."deleted_at" is null;--> statement-breakpoint
CREATE TABLE `calendars` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`name` text NOT NULL,
	`color` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer
);
--> statement-breakpoint
CREATE INDEX `calendars_owner_id_index` ON `calendars` (`owner_id`);--> statement-breakpoint
CREATE TABLE `event_reminders` (
	`event_id` text NOT NULL,
	`account_id` text NOT NULL,
	`reminder` text NOT NULL,
	PRIMARY KEY(`event_id`, `account_id`),
	FOREIGN KEY (`event_id`) REFERENCES `calendar_events`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `hidden_calendars` (
	`account_id` text NOT NULL,
	`type` text NOT NULL,
	`provider_id` text NOT NULL,
	`owner_id` text NOT NULL,
	`calendar_id` text NOT NULL,
	PRIMARY KEY(`account_id`, `type`, `provider_id`, `owner_id`, `calendar_id`)
);
--> statement-breakpoint
CREATE TABLE `invitation_outbox` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`event_id` text NOT NULL,
	`batch` text NOT NULL,
	`method` text NOT NULL,
	`recipients` text NOT NULL,
	`from` text,
	`snapshot` text NOT NULL,
	`told` text,
	`language` text NOT NULL,
	`state` text NOT NULL,
	`attempts` integer NOT NULL,
	`next_at` integer NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `invitation_outbox_event_index` ON `invitation_outbox` (`event_id`);--> statement-breakpoint
CREATE INDEX `invitation_outbox_due_index` ON `invitation_outbox` (`state`,`next_at`);--> statement-breakpoint
CREATE TABLE `preferences` (
	`account_id` text PRIMARY KEY NOT NULL,
	`week_start` text DEFAULT 'monday' NOT NULL,
	`event_length` integer DEFAULT 60 NOT NULL,
	`birthdays` integer DEFAULT true NOT NULL,
	`birthdays_color` text DEFAULT 'butter' NOT NULL,
	`reminder` text DEFAULT '1-hour' NOT NULL,
	`time_zone` text,
	`device_time_zone` text,
	`language` text DEFAULT 'en' NOT NULL
);
--> statement-breakpoint
CREATE TABLE `sent_reminders` (
	`event_id` text NOT NULL,
	`account_id` text NOT NULL,
	`occurrence_start` integer NOT NULL,
	`sent_at` integer NOT NULL,
	PRIMARY KEY(`event_id`, `account_id`, `occurrence_start`)
);
