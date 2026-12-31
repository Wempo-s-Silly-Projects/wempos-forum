-- phpMyAdmin SQL Dump
-- version 5.2.1
-- https://www.phpmyadmin.net/
--
-- Made-up test data for Wempo's Forum (tests/import-forums*.test.ts).
-- XenForo 2.2 tables, phpMyAdmin "Export" style.

SET SQL_MODE = "NO_AUTO_VALUE_ON_ZERO";
START TRANSACTION;
SET time_zone = "+00:00";

/*!40101 SET @OLD_CHARACTER_SET_CLIENT=@@CHARACTER_SET_CLIENT */;
/*!40101 SET NAMES utf8mb4 */;

-- --------------------------------------------------------

--
-- Table structure for table `xf_attachment`
--

CREATE TABLE `xf_attachment` (
  `attachment_id` int(10) UNSIGNED NOT NULL,
  `data_id` int(10) UNSIGNED NOT NULL,
  `content_type` varbinary(25) NOT NULL,
  `content_id` int(10) UNSIGNED NOT NULL,
  `attach_date` int(10) UNSIGNED NOT NULL,
  `temp_hash` varchar(32) NOT NULL DEFAULT '',
  `unassociated` tinyint(3) UNSIGNED NOT NULL,
  `view_count` int(10) UNSIGNED NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Dumping data for table `xf_attachment`
--

INSERT INTO `xf_attachment` (`attachment_id`, `data_id`, `content_type`, `content_id`, `attach_date`, `temp_hash`, `unassociated`, `view_count`) VALUES
(1, 1, 0x706f7374, 1, 1710000000, '', 0, 3),
(2, 2, 0x706f7374, 2, 1710000100, '', 0, 0),
(3, 3, 0x636f6e766572736174696f6e5f6d657373616765, 9, 1710000200, '', 0, 0),
(4, 1, 0x706f7374, 0, 1710000300, 'abc', 1, 0);

-- --------------------------------------------------------

--
-- Table structure for table `xf_attachment_data`
--

CREATE TABLE `xf_attachment_data` (
  `data_id` int(10) UNSIGNED NOT NULL,
  `user_id` int(10) UNSIGNED NOT NULL,
  `upload_date` int(10) UNSIGNED NOT NULL,
  `filename` varchar(100) NOT NULL,
  `file_size` int(10) UNSIGNED NOT NULL,
  `file_hash` varchar(32) NOT NULL,
  `width` int(10) UNSIGNED NOT NULL DEFAULT 0,
  `height` int(10) UNSIGNED NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

INSERT INTO `xf_attachment_data` (`data_id`, `user_id`, `upload_date`, `filename`, `file_size`, `file_hash`, `width`, `height`) VALUES
(1, 1, 1710000000, 'beach.JPG', 34567, 'd41d8cd98f00b204e9800998ecf8427e', 800, 600),
(2, 2, 1710000100, 'rules.pdf', 4567, 'd41d8cd98f00b204e9800998ecf8427f', 0, 0),
(3, 2, 1710000200, 'secret.png', 99, 'd41d8cd98f00b204e9800998ecf84280', 10, 10);

-- --------------------------------------------------------

--
-- Table structure for table `xf_node`
--

CREATE TABLE `xf_node` (
  `node_id` int(10) UNSIGNED NOT NULL,
  `title` varchar(50) NOT NULL,
  `description` text NOT NULL,
  `node_type_id` varbinary(25) NOT NULL,
  `parent_node_id` int(10) UNSIGNED NOT NULL DEFAULT 0,
  `display_order` int(10) UNSIGNED NOT NULL DEFAULT 1
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

INSERT INTO `xf_node` (`node_id`, `title`, `description`, `node_type_id`, `parent_node_id`, `display_order`) VALUES
(1, 'Main', '', 0x43617465676f7279, 0, 1),
(2, 'General discussion', 'Talk about anything; really', 0x466f72756d, 1, 1),
(3, 'News & Updates', '', 0x466f72756d, 1, 2),
(4, 'About us', '', 0x50616765, 0, 3),
(5, 'Our shop', '', 0x4c696e6b466f72756d, 0, 4);

-- --------------------------------------------------------

--
-- Table structure for table `xf_post`
--

CREATE TABLE `xf_post` (
  `post_id` int(10) UNSIGNED NOT NULL,
  `thread_id` int(10) UNSIGNED NOT NULL,
  `user_id` int(10) UNSIGNED NOT NULL,
  `username` varchar(50) NOT NULL,
  `post_date` int(10) UNSIGNED NOT NULL,
  `message` mediumtext NOT NULL,
  `ip_id` int(10) UNSIGNED NOT NULL DEFAULT 0,
  `message_state` enum('visible','moderated','deleted') NOT NULL DEFAULT 'visible',
  `attach_count` smallint(5) UNSIGNED NOT NULL DEFAULT 0,
  `position` int(10) UNSIGNED NOT NULL,
  `last_edit_date` int(10) UNSIGNED NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

INSERT INTO `xf_post` (`post_id`, `thread_id`, `user_id`, `username`, `post_date`, `message`, `ip_id`, `message_state`, `attach_count`, `position`, `last_edit_date`) VALUES
(1, 1, 1, 'Ada', 1710000000, '[B]Hi[/B] [I]all[/I]\n[QUOTE=\"Bob, post: 9, member: 2\"]earlier[/QUOTE]\n[SPOILER]twist[/SPOILER] [URL=\'https://example.net\']site[/URL]\n[ATTACH type=\"full\" alt=\"1\"]1[/ATTACH]', 0, 'visible', 1, 0, 1710000900),
(2, 1, 2, 'Bob', 1710000100, '[MEDIA=youtube]dQw4w9WgXcQ[/MEDIA]\n[LIST=1]\n[*]x\n[*]y\n[/LIST]', 0, 'visible', 1, 1, 0),
(3, 1, 0, 'Guesty', 1710000200, '[CODE=php]<?php echo \"hi\"; ?>[/CODE]', 0, 'visible', 0, 2, 0),
(4, 2, 1, 'Ada', 1710000300, 'Big day! [IMG]https://example.net/p.jpg[/IMG] thanks [USER=2]@Bob[/USER]', 0, 'visible', 0, 0, 0),
(5, 2, 2, 'Bob', 1710000400, 'needs approval', 0, 'moderated', 0, 1, 0);
INSERT INTO `xf_post` (`post_id`, `thread_id`, `user_id`, `username`, `post_date`, `message`, `ip_id`, `message_state`, `attach_count`, `position`, `last_edit_date`) VALUES
(6, 3, 2, 'Bob', 1710000500, 'buy stuff', 0, 'visible', 0, 0, 0),
(7, 1, 3, 'Gone Member', 1710000600, 'unclosed [B]bold and [i]mixed[/I] case', 0, 'visible', 0, 3, 0);

-- --------------------------------------------------------

--
-- Table structure for table `xf_thread`
--

CREATE TABLE `xf_thread` (
  `thread_id` int(10) UNSIGNED NOT NULL,
  `node_id` int(10) UNSIGNED NOT NULL,
  `title` varchar(150) NOT NULL,
  `user_id` int(10) UNSIGNED NOT NULL,
  `post_date` int(10) UNSIGNED NOT NULL,
  `sticky` tinyint(3) UNSIGNED NOT NULL DEFAULT 0,
  `discussion_state` enum('visible','moderated','deleted') NOT NULL DEFAULT 'visible',
  `discussion_type` varchar(50) NOT NULL DEFAULT '',
  `first_post_id` int(10) UNSIGNED NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

INSERT INTO `xf_thread` (`thread_id`, `node_id`, `title`, `user_id`, `post_date`, `sticky`, `discussion_state`, `discussion_type`, `first_post_id`) VALUES
(1, 2, 'My First Thread!', 1, 1710000000, 1, 'visible', 'discussion', 1),
(2, 3, 'Launch day', 1, 1710000300, 0, 'visible', 'discussion', 4),
(3, 2, 'Spam', 2, 1710000500, 0, 'deleted', 'discussion', 6),
(4, 2, 'Moved somewhere', 1, 1710000700, 0, 'visible', 'redirect', 0);

-- --------------------------------------------------------

--
-- Table structure for table `xf_user`
--

CREATE TABLE `xf_user` (
  `user_id` int(10) UNSIGNED NOT NULL,
  `username` varchar(50) NOT NULL,
  `email` varchar(120) NOT NULL,
  `register_date` int(10) UNSIGNED NOT NULL DEFAULT 0,
  `user_state` enum('valid','email_confirm','moderated') NOT NULL DEFAULT 'valid'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

INSERT INTO `xf_user` (`user_id`, `username`, `email`, `register_date`, `user_state`) VALUES
(1, 'Ada', 'ada@example.invalid', 1700000000, 'valid'),
(2, 'Bob', 'bob@example.invalid', 1700000100, 'valid');

--
-- Indexes for table `xf_post`
--
ALTER TABLE `xf_post`
  ADD PRIMARY KEY (`post_id`),
  ADD KEY `thread_id_post_date` (`thread_id`,`post_date`);
COMMIT;

/*!40101 SET CHARACTER_SET_CLIENT=@OLD_CHARACTER_SET_CLIENT */;

CREATE TABLE `xf_permission_entry` (
  `permission_entry_id` int(10) UNSIGNED NOT NULL,
  `user_group_id` int(10) UNSIGNED NOT NULL,
  `user_id` int(10) UNSIGNED NOT NULL,
  `permission_group_id` varbinary(25) NOT NULL,
  `permission_id` varbinary(25) NOT NULL,
  `permission_value` enum('unset','allow','deny','use_int') NOT NULL
);
INSERT INTO `xf_permission_entry` VALUES
(1, 1, 0, 0x67656e6572616c, 0x76696577, 'allow'),
(2, 1, 0, 0x67656e6572616c, 0x766965774e6f6465, 'allow'),
(3, 1, 0, 0x666f72756d, 0x766965774f7468657273, 'allow'),
(4, 1, 0, 0x666f72756d, 0x76696577436f6e74656e74, 'allow');

CREATE TABLE `xf_permission_entry_content` (
  `permission_entry_id` int(10) UNSIGNED NOT NULL,
  `content_type` varbinary(25) NOT NULL,
  `content_id` int(10) UNSIGNED NOT NULL,
  `user_group_id` int(10) UNSIGNED NOT NULL,
  `user_id` int(10) UNSIGNED NOT NULL,
  `permission_group_id` varbinary(25) NOT NULL,
  `permission_id` varbinary(25) NOT NULL,
  `permission_value` enum('unset','reset','content_allow','deny','use_int') NOT NULL
);
