-- phpMyAdmin SQL Dump
-- version 5.2.1
-- https://www.phpmyadmin.net/
--
-- Made-up test data for Wempo's Forum (tests/import-flarum*.test.ts).
-- Flarum 2.x tables (trimmed columns) with a configured "flarum_" prefix:
-- posts.created_via (2.x), no discussions.post_number_index (dropped in
-- 2.x), no nicknames extension, fof_upload_file_posts link table, fof/polls
-- with post_id.

SET SQL_MODE = "NO_AUTO_VALUE_ON_ZERO";
START TRANSACTION;
SET time_zone = "+00:00";

CREATE TABLE `flarum_discussion_tag` (
  `discussion_id` int(10) UNSIGNED NOT NULL,
  `tag_id` int(10) UNSIGNED NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT INTO `flarum_discussion_tag` (`discussion_id`, `tag_id`) VALUES
(1, 1);

CREATE TABLE `flarum_discussions` (
  `id` int(10) UNSIGNED NOT NULL,
  `title` varchar(200) NOT NULL,
  `comment_count` int(11) NOT NULL DEFAULT 1,
  `created_at` datetime NOT NULL,
  `user_id` int(10) UNSIGNED DEFAULT NULL,
  `first_post_id` int(10) UNSIGNED DEFAULT NULL,
  `hidden_at` datetime DEFAULT NULL,
  `slug` varchar(255) NOT NULL,
  `is_private` tinyint(1) NOT NULL DEFAULT 0,
  `is_sticky` tinyint(1) NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT INTO `flarum_discussions` (`id`, `title`, `comment_count`, `created_at`, `user_id`, `first_post_id`, `hidden_at`, `slug`, `is_private`, `is_sticky`) VALUES
(1, 'Two point oh', 2, '2026-01-01 08:00:00', 1, 1, NULL, 'two-point-oh', 0, 0);

CREATE TABLE `flarum_fof_upload_file_posts` (
  `file_id` int(10) UNSIGNED NOT NULL,
  `post_id` int(10) UNSIGNED NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT INTO `flarum_fof_upload_file_posts` (`file_id`, `post_id`) VALUES
(1, 2);

CREATE TABLE `flarum_fof_upload_files` (
  `id` int(10) UNSIGNED NOT NULL,
  `actor_id` int(10) UNSIGNED DEFAULT NULL,
  `base_name` varchar(255) NOT NULL,
  `path` varchar(255) DEFAULT NULL,
  `url` varchar(255) NOT NULL,
  `type` varchar(255) NOT NULL,
  `size` int(11) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT INTO `flarum_fof_upload_files` (`id`, `actor_id`, `base_name`, `path`, `url`, `type`, `size`) VALUES
(1, 2, 'c.jpg', '2026-01-01/c.jpg', 'assets/files/2026-01-01/c.jpg', 'image/jpeg', 4321);

CREATE TABLE `flarum_group_permission` (
  `group_id` int unsigned NOT NULL,
  `permission` varchar(100) NOT NULL
);
INSERT INTO `flarum_group_permission` (`group_id`, `permission`) VALUES (2,'viewForum'),(3,'viewForum'),(4,'tag3.viewForum');

CREATE TABLE `flarum_polls` (
  `id` int(10) UNSIGNED NOT NULL,
  `question` varchar(255) NOT NULL,
  `post_id` int(10) UNSIGNED DEFAULT NULL,
  `user_id` int(10) UNSIGNED DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT INTO `flarum_polls` (`id`, `question`, `post_id`, `user_id`) VALUES
(1, 'Best version?', 1, 1);

CREATE TABLE `flarum_posts` (
  `id` int(10) UNSIGNED NOT NULL,
  `discussion_id` int(10) UNSIGNED NOT NULL,
  `number` int(10) UNSIGNED DEFAULT NULL,
  `created_at` datetime NOT NULL,
  `user_id` int(10) UNSIGNED DEFAULT NULL,
  `type` varchar(100) DEFAULT NULL,
  `content` mediumtext DEFAULT NULL,
  `edited_at` datetime DEFAULT NULL,
  `hidden_at` datetime DEFAULT NULL,
  `is_private` tinyint(1) NOT NULL DEFAULT 0,
  `created_via` varchar(50) DEFAULT NULL,
  `created_via_name` varchar(100) DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT INTO `flarum_posts` (`id`, `discussion_id`, `number`, `created_at`, `user_id`, `type`, `content`, `edited_at`, `hidden_at`, `is_private`, `created_via`, `created_via_name`) VALUES
(2, 1, 2, '2026-01-01 08:30:00', 2, 'comment', '<r><p><POSTMENTION discussionid="1" displayname="ann" id="1" number="1">@"ann"#p1</POSTMENTION> nice <DEL><s>~~</s>old<e>~~</e></DEL> <ISPOILER><s>&gt;!</s>secret<e>!&lt;</e></ISPOILER></p>\n<p><UPL-IMAGE-PREVIEW url="https://two.example/assets/files/2026-01-01/c.jpg"><s>[upl-image-preview url=https://two.example/assets/files/2026-01-01/c.jpg]</s></UPL-IMAGE-PREVIEW></p></r>', NULL, NULL, 0, 'api', 'Mobile app'),
(1, 1, 1, '2026-01-01 08:00:00', 1, 'comment', '<r><p>First in <STRONG><s>__</s>two<e>__</e></STRONG></p>\n<p><UPL-IMAGE-PREVIEW url="https://elsewhere.example/z.png"><s>[upl-image-preview url=https://elsewhere.example/z.png]</s></UPL-IMAGE-PREVIEW></p></r>', '2026-01-01 09:00:00', NULL, 0, NULL, NULL),
(3, 1, 3, '2026-01-01 09:00:00', 1, 'discussionStickied', '{"sticky":true}', NULL, NULL, 0, NULL, NULL);

CREATE TABLE `flarum_tags` (
  `id` int(10) UNSIGNED NOT NULL,
  `name` varchar(100) NOT NULL,
  `slug` varchar(100) NOT NULL,
  `parent_id` int(10) UNSIGNED DEFAULT NULL,
  `position` int(11) DEFAULT NULL,
  `is_restricted` tinyint(1) NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT INTO `flarum_tags` (`id`, `name`, `slug`, `parent_id`, `position`, `is_restricted`) VALUES
(1, 'Lounge', 'lounge', NULL, 0, 0);

CREATE TABLE `flarum_users` (
  `id` int(10) UNSIGNED NOT NULL,
  `username` varchar(100) NOT NULL,
  `email` varchar(254) NOT NULL,
  `password` varchar(100) NOT NULL,
  `preferences` json DEFAULT NULL,
  `joined_at` datetime DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT INTO `flarum_users` (`id`, `username`, `email`, `password`, `preferences`, `joined_at`) VALUES
(1, 'ann', 'ann@example.invalid', '$2y$10$fake-test-hash-annann', '{}', '2025-12-01 00:00:00'),
(2, 'ben', 'ben@example.invalid', '$2y$10$fake-test-hash-benben', NULL, '2025-12-02 00:00:00');

COMMIT;
