CREATE TABLE `research_notes` (
	`id` int AUTO_INCREMENT NOT NULL,
	`userId` int NOT NULL,
	`workspace` enum('scenario','strategy','contribution','advisor','selection') NOT NULL,
	`title` varchar(100) NOT NULL,
	`settingsJson` text NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `research_notes_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `research_notes` ADD CONSTRAINT `research_notes_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `research_notes_user_workspace_updated_idx` ON `research_notes` (`userId`,`workspace`,`updatedAt`);