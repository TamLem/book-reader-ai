ALTER TABLE `highlights` MODIFY COLUMN `color` varchar(16) NOT NULL DEFAULT 'yellow';--> statement-breakpoint
ALTER TABLE `notes` MODIFY COLUMN `tags` varchar(512);--> statement-breakpoint
ALTER TABLE `books` ADD `fileHash` varchar(64);--> statement-breakpoint
ALTER TABLE `books` DROP COLUMN `storageKey`;--> statement-breakpoint
ALTER TABLE `books` DROP COLUMN `storageUrl`;--> statement-breakpoint
ALTER TABLE `chatMessages` DROP COLUMN `quotedText`;--> statement-breakpoint
ALTER TABLE `notes` DROP COLUMN `highlightId`;--> statement-breakpoint
ALTER TABLE `notes` DROP COLUMN `isAiGenerated`;