-- MySQL dump 10.13  Distrib 8.0.36, for Linux (x86_64)
--
-- Made-up test data for Wempo's Forum (tests/import-flarum*.test.ts).
-- Flarum 1.8 tables (trimmed columns), no prefix, mysqldump style,
-- with flarum/tags, flarum/nicknames, flarum/approval, fof/upload, fof/polls.

/*!40101 SET @OLD_CHARACTER_SET_CLIENT=@@CHARACTER_SET_CLIENT */;
/*!40101 SET NAMES utf8mb4 */;

DROP TABLE IF EXISTS `discussion_tag`;
CREATE TABLE `discussion_tag` (
  `discussion_id` int unsigned NOT NULL,
  `tag_id` int unsigned NOT NULL,
  `created_at` datetime DEFAULT NULL,
  PRIMARY KEY (`discussion_id`,`tag_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

LOCK TABLES `discussion_tag` WRITE;
INSERT INTO `discussion_tag` VALUES (1,1,NULL),(1,2,NULL),(2,4,NULL),(3,3,NULL),(4,1,NULL),(5,1,NULL),(7,1,NULL),(8,5,NULL);
UNLOCK TABLES;

DROP TABLE IF EXISTS `discussions`;
CREATE TABLE `discussions` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `title` varchar(200) NOT NULL,
  `comment_count` int NOT NULL DEFAULT '1',
  `post_number_index` int unsigned NOT NULL DEFAULT '0',
  `created_at` datetime NOT NULL,
  `user_id` int unsigned DEFAULT NULL,
  `first_post_id` int unsigned DEFAULT NULL,
  `hidden_at` datetime DEFAULT NULL,
  `slug` varchar(255) NOT NULL,
  `is_private` tinyint(1) NOT NULL DEFAULT '0',
  `is_approved` tinyint(1) NOT NULL DEFAULT '1',
  `is_sticky` tinyint(1) NOT NULL DEFAULT '0',
  `is_locked` tinyint(1) NOT NULL DEFAULT '0',
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

LOCK TABLES `discussions` WRITE;
INSERT INTO `discussions` VALUES (1,'Hello Flarum',3,4,'2024-01-01 10:00:00',1,1,NULL,'hello-flarum',0,1,1,0),(2,'Release notes',1,3,'2024-01-02 09:00:00',1,4,NULL,'release-notes',0,1,0,1),(3,'Staff only',1,1,'2024-01-03 09:00:00',1,6,NULL,'staff-only',0,1,0,0),(4,'Hidden one',1,1,'2024-01-04 09:00:00',2,7,'2024-01-05 00:00:00','hidden-one',0,1,0,0),(5,'Unapproved',1,1,'2024-01-04 10:00:00',2,8,NULL,'unapproved',0,0,0,0),(6,'No tags',1,1,'2024-01-06 09:00:00',NULL,9,NULL,'no-tags',0,1,0,0),(7,'Private chat',1,1,'2024-01-07 09:00:00',1,10,NULL,'private-chat',1,1,0,0),(8,'Mixed tags',1,1,'2024-01-08 09:00:00',1,13,NULL,'',0,1,0,0);
UNLOCK TABLES;

DROP TABLE IF EXISTS `fof_upload_files`;
CREATE TABLE `fof_upload_files` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `actor_id` int unsigned DEFAULT NULL,
  `discussion_id` int unsigned DEFAULT NULL,
  `post_id` int unsigned DEFAULT NULL,
  `base_name` varchar(255) NOT NULL,
  `path` varchar(255) DEFAULT NULL,
  `url` varchar(255) NOT NULL,
  `type` varchar(255) NOT NULL,
  `size` int NOT NULL,
  `upload_method` varchar(255) DEFAULT NULL,
  `created_at` datetime DEFAULT NULL,
  `uuid` varchar(255) DEFAULT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

LOCK TABLES `fof_upload_files` WRITE;
INSERT INTO `fof_upload_files` VALUES (1,1,2,4,'a.png','2024-01-02/a.png','https://cdn.example.org/files/a.png','image/png',1234,'local','2024-01-02 09:00:00','u-1'),(2,1,2,4,'b.pdf','2024-01-02/b.pdf','https://cdn.example.org/files/b.pdf','application/pdf',999,'local','2024-01-02 09:00:00','u-2'),(3,1,NULL,NULL,'never.png','x/never.png','https://cdn.example.org/files/never.png','image/png',5,'local',NULL,'u-3');
UNLOCK TABLES;

CREATE TABLE `group_permission` (
  `group_id` int unsigned NOT NULL,
  `permission` varchar(100) NOT NULL
);
INSERT INTO `group_permission` (`group_id`, `permission`) VALUES (2,'viewForum'),(3,'viewForum'),(4,'tag3.viewForum');

DROP TABLE IF EXISTS `polls`;
CREATE TABLE `polls` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `question` varchar(255) NOT NULL,
  `discussion_id` int unsigned NOT NULL,
  `user_id` int unsigned DEFAULT NULL,
  `public_poll` tinyint(1) NOT NULL DEFAULT '0',
  `end_date` datetime DEFAULT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

LOCK TABLES `polls` WRITE;
INSERT INTO `polls` VALUES (1,'Ship it?',2,1,0,NULL);
UNLOCK TABLES;

DROP TABLE IF EXISTS `posts`;
CREATE TABLE `posts` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `discussion_id` int unsigned NOT NULL,
  `number` int unsigned DEFAULT NULL,
  `created_at` datetime NOT NULL,
  `user_id` int unsigned DEFAULT NULL,
  `type` varchar(100) DEFAULT NULL,
  `content` mediumtext,
  `edited_at` datetime DEFAULT NULL,
  `edited_user_id` int unsigned DEFAULT NULL,
  `hidden_at` datetime DEFAULT NULL,
  `hidden_user_id` int unsigned DEFAULT NULL,
  `ip_address` varchar(45) DEFAULT NULL,
  `is_private` tinyint(1) NOT NULL DEFAULT '0',
  `is_approved` tinyint(1) NOT NULL DEFAULT '1',
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

LOCK TABLES `posts` WRITE;
INSERT INTO `posts` VALUES (1,1,1,'2024-01-01 10:00:00',1,'comment','<r><p><STRONG><s>**</s>Welcome<e>**</e></STRONG> to <URL url=\"https://example.org\"><s>[</s>the site<e>](https://example.org)</e></URL></p>\n\n<LIST><LI><s>* </s>one</LI>\n<LI><s>* </s>two</LI></LIST></r>','2024-01-01 11:00:00',1,NULL,NULL,'127.0.0.1',0,1),(2,1,2,'2024-01-01 10:05:00',2,'comment','<r><p><POSTMENTION discussionid=\"1\" displayname=\"The Admin\" id=\"1\" number=\"1\">@\"The Admin\"#p1</POSTMENTION> thanks <EM><s>*</s>a lot<e>*</e></EM> <C><s>`</s>code<e>`</e></C></p></r>',NULL,NULL,NULL,NULL,NULL,0,1),(3,1,3,'2024-01-01 10:06:00',3,'discussionRenamed','[\"Hello\",\"Hello Flarum\"]',NULL,NULL,NULL,NULL,NULL,0,1),(4,2,1,'2024-01-02 09:00:00',1,'comment','<r><H2><s>## </s>Version 2</H2>\n<p>See <USERMENTION displayname=\"bob\" id=\"2\">@bob</USERMENTION> <IMG alt=\"pic\" src=\"https://img.example.org/p.png\"><s>![</s>pic<e>](https://img.example.org/p.png)</e></IMG><br/>\n<UPL-IMAGE-PREVIEW url=\"https://cdn.example.org/files/a.png\"><s>[upl-image-preview url=https://cdn.example.org/files/a.png]</s></UPL-IMAGE-PREVIEW></p>\n\n<QUOTE><i>&gt; </i><p>quoted &amp; kept</p></QUOTE></r>',NULL,NULL,NULL,NULL,NULL,0,1),(5,2,2,'2024-01-02 09:10:00',2,'comment','<t>hidden reply</t>',NULL,NULL,'2024-01-02 10:00:00',1,NULL,0,1),(6,3,1,'2024-01-03 09:00:00',1,'comment','<t>staff stuff</t>',NULL,NULL,NULL,NULL,NULL,0,1),(7,4,1,'2024-01-04 09:00:00',2,'comment','<t>was hidden</t>',NULL,NULL,NULL,NULL,NULL,0,1),(8,5,1,'2024-01-04 10:00:00',2,'comment','<t>waiting</t>',NULL,NULL,NULL,NULL,NULL,0,0),(9,6,1,'2024-01-06 09:00:00',NULL,'comment','<t>plain text &amp; more</t>',NULL,NULL,NULL,NULL,NULL,0,1),(10,7,1,'2024-01-07 09:00:00',1,'comment','<t>just us</t>',NULL,NULL,NULL,NULL,NULL,0,1),(11,1,4,'2024-01-01 10:10:00',3,'comment','<r><p><POSTMENTION discussionid=\"1\" displayname=\"bob\" id=\"2\" number=\"2\">@\"bob\"#p2</POSTMENTION> old style <POSTMENTION discussionid=\"9\" id=\"50\" number=\"1\">@zed#50</POSTMENTION> <TAGMENTION id=\"1\" slug=\"general\" tagname=\"General\">#general</TAGMENTION></p></r>',NULL,NULL,NULL,NULL,NULL,0,1),(12,2,3,'2024-01-02 09:20:00',1,'comment','<t>unapproved reply</t>',NULL,NULL,NULL,NULL,NULL,0,0),(13,8,1,'2024-01-08 09:00:00',1,'comment','<r><CODE lang=\"js\"><s>```js</s><i>\n</i>if (a &lt; b) go();<e>\n```</e></CODE></r>',NULL,NULL,NULL,NULL,NULL,0,1),(14,1,5,'2024-01-01 10:20:00',2,'comment','<t></t>',NULL,NULL,NULL,NULL,NULL,0,1);
UNLOCK TABLES;

DROP TABLE IF EXISTS `tags`;
CREATE TABLE `tags` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `name` varchar(100) NOT NULL,
  `slug` varchar(100) NOT NULL,
  `parent_id` int unsigned DEFAULT NULL,
  `position` int DEFAULT NULL,
  `is_restricted` tinyint(1) NOT NULL DEFAULT '0',
  `is_hidden` tinyint(1) NOT NULL DEFAULT '0',
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

LOCK TABLES `tags` WRITE;
INSERT INTO `tags` VALUES (1,'General','general',NULL,0,0,0),(2,'Help','help',1,0,0,0),(3,'Staff','staff',NULL,1,1,0),(4,'Announcements','announcements',NULL,2,0,0),(5,'Misc','misc',NULL,NULL,0,0);
UNLOCK TABLES;

DROP TABLE IF EXISTS `users`;
CREATE TABLE `users` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `username` varchar(100) NOT NULL,
  `nickname` varchar(255) DEFAULT NULL,
  `email` varchar(150) NOT NULL,
  `is_email_confirmed` tinyint(1) NOT NULL DEFAULT '0',
  `password` varchar(100) NOT NULL,
  `preferences` blob,
  `joined_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

LOCK TABLES `users` WRITE;
INSERT INTO `users` VALUES (1,'admin','The Admin','admin@example.invalid',1,'$2y$10$fake-test-hash-admina',NULL,'2023-01-01 00:00:00'),(2,'bob',NULL,'bob@example.invalid',1,'$2y$10$fake-test-hash-bobbob',NULL,'2023-02-01 12:30:00'),(3,'carol','','carol@example.invalid',0,'',NULL,NULL);
UNLOCK TABLES;
