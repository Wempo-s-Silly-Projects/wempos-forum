-- MySQL dump 10.13  Distrib 5.7.44, for Linux (x86_64)
--
-- Host: localhost    Database: pretend_forum
-- Made-up test data for Wempo's Forum (tests/import-forums*.test.ts).
-- phpBB 3.0 with the table prefix oldbb_, column-less INSERTs.
-- ------------------------------------------------------

/*!40101 SET @OLD_CHARACTER_SET_CLIENT=@@CHARACTER_SET_CLIENT */;
/*!40101 SET NAMES utf8 */;
/*!40014 SET @OLD_UNIQUE_CHECKS=@@UNIQUE_CHECKS, UNIQUE_CHECKS=0 */;

--
-- Table structure for table `oldbb_acl_users`
--

/*!40101 SET @saved_cs_client     = @@character_set_client */;
CREATE TABLE `oldbb_acl_users` (
  `user_id` mediumint(8) unsigned NOT NULL DEFAULT '0',
  `forum_id` mediumint(8) unsigned NOT NULL DEFAULT '0',
  `auth_option_id` mediumint(8) unsigned NOT NULL DEFAULT '0',
  `auth_role_id` mediumint(8) unsigned NOT NULL DEFAULT '0',
  `auth_setting` tinyint(2) NOT NULL DEFAULT '0',
  KEY `user_id` (`user_id`)
) ENGINE=MyISAM DEFAULT CHARSET=utf8 COLLATE=utf8_bin;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `oldbb_acl_users` WRITE;
/*!40000 ALTER TABLE `oldbb_acl_users` DISABLE KEYS */;
INSERT INTO `oldbb_acl_users` VALUES (2,0,0,5,0),(2,1,20,0,1);
/*!40000 ALTER TABLE `oldbb_acl_users` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `oldbb_forums`
--

CREATE TABLE `oldbb_forums` (
  `forum_id` mediumint(8) unsigned NOT NULL AUTO_INCREMENT,
  `parent_id` mediumint(8) unsigned NOT NULL DEFAULT '0',
  `forum_name` varchar(255) COLLATE utf8_bin NOT NULL DEFAULT '',
  `forum_type` tinyint(4) NOT NULL DEFAULT '0',
  `forum_password` varchar(40) COLLATE utf8_bin NOT NULL DEFAULT '',
  PRIMARY KEY (`forum_id`)
) ENGINE=MyISAM AUTO_INCREMENT=3 DEFAULT CHARSET=utf8 COLLATE=utf8_bin;

LOCK TABLES `oldbb_forums` WRITE;
INSERT INTO `oldbb_forums` VALUES (1,0,'Café corner',1,''),(2,0,'Old \"news\"',1,'');
UNLOCK TABLES;

--
-- Table structure for table `oldbb_posts`
--

CREATE TABLE `oldbb_posts` (
  `post_id` mediumint(8) unsigned NOT NULL AUTO_INCREMENT,
  `topic_id` mediumint(8) unsigned NOT NULL DEFAULT '0',
  `forum_id` mediumint(8) unsigned NOT NULL DEFAULT '0',
  `poster_id` mediumint(8) unsigned NOT NULL DEFAULT '0',
  `post_time` int(11) unsigned NOT NULL DEFAULT '0',
  `post_approved` tinyint(1) unsigned NOT NULL DEFAULT '1',
  `post_username` varchar(255) COLLATE utf8_bin NOT NULL DEFAULT '',
  `post_subject` varchar(255) CHARACTER SET utf8 COLLATE utf8_unicode_ci NOT NULL DEFAULT '',
  `post_text` mediumtext COLLATE utf8_bin NOT NULL,
  `bbcode_uid` varchar(8) COLLATE utf8_bin NOT NULL DEFAULT '',
  `post_edit_time` int(11) unsigned NOT NULL DEFAULT '0',
  PRIMARY KEY (`post_id`),
  KEY `topic_id` (`topic_id`),
  FULLTEXT KEY `post_text` (`post_text`)
) ENGINE=MyISAM AUTO_INCREMENT=5 DEFAULT CHARSET=utf8 COLLATE=utf8_bin;

LOCK TABLES `oldbb_posts` WRITE;
/*!40000 ALTER TABLE `oldbb_posts` DISABLE KEYS */;
INSERT INTO `oldbb_posts` VALUES (1,1,1,2,1300000000,1,'','First!','[b:abc12345]Bold[/b:abc12345] and [quote=&quot;Bob&quot;:abc12345]quoted [i:abc12345]it[/i:abc12345][/quote:abc12345] <!-- s:) --><img src=\"{SMILIES_PATH}/icon_e_smile.gif\" alt=\":)\" title=\"Smile\" /><!-- s:) --> see <!-- m --><a class=\"postlink\" href=\"http://example.com/a?b=1&amp;c=2\">http://example.com/a?b=1&amp;c=2</a><!-- m --> literal [b]not bold[/b]\n[list:abc12345][*:abc12345]a[/*:m:abc12345][*:abc12345]b[/*:m:abc12345][/list:u:abc12345]\n[code:abc12345]x &lt; y &#91;b&#93;[/code:abc12345]\n[url=http://example.com/x:abc12345]link text[/url:abc12345] [img:abc12345]http://example.com/p.png[/img:abc12345]','abc12345',1300000300),(2,1,1,3,1300000100,1,'','Re: First!','Tab\there, back\\\\slash, 100% \"sure\", it''s fine','',0),(3,2,2,1,1300000200,1,'Old Guest','News','[color=#FF0000:def67890]red[/color:def67890] [size=150:def67890]big[/size:def67890] [u:def67890]under[/u:def67890]','def67890',0),(4,2,2,3,1300000300,0,'','Re: News','waiting for a moderator','',0);
/*!40000 ALTER TABLE `oldbb_posts` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `oldbb_topics`
--

CREATE TABLE `oldbb_topics` (
  `topic_id` mediumint(8) unsigned NOT NULL AUTO_INCREMENT,
  `forum_id` mediumint(8) unsigned NOT NULL DEFAULT '0',
  `topic_approved` tinyint(1) unsigned NOT NULL DEFAULT '1',
  `topic_title` varchar(255) CHARACTER SET utf8 COLLATE utf8_unicode_ci NOT NULL DEFAULT '',
  `topic_type` tinyint(3) NOT NULL DEFAULT '0',
  `topic_first_post_id` mediumint(8) unsigned NOT NULL DEFAULT '0',
  PRIMARY KEY (`topic_id`)
) ENGINE=MyISAM AUTO_INCREMENT=3 DEFAULT CHARSET=utf8 COLLATE=utf8_bin;

LOCK TABLES `oldbb_topics` WRITE;
INSERT INTO `oldbb_topics` VALUES (1,1,1,'First!',1,1),(2,2,1,'News &amp; notes',0,3);
UNLOCK TABLES;

--
-- Table structure for table `oldbb_users`
--

CREATE TABLE `oldbb_users` (
  `user_id` mediumint(8) unsigned NOT NULL AUTO_INCREMENT,
  `user_type` tinyint(2) NOT NULL DEFAULT '0',
  `username` varchar(255) COLLATE utf8_bin NOT NULL DEFAULT '',
  `user_regdate` int(11) unsigned NOT NULL DEFAULT '0',
  `user_sig` mediumtext COLLATE utf8_bin NOT NULL,
  PRIMARY KEY (`user_id`)
) ENGINE=MyISAM AUTO_INCREMENT=4 DEFAULT CHARSET=utf8 COLLATE=utf8_bin;

LOCK TABLES `oldbb_users` WRITE;
INSERT INTO `oldbb_users` VALUES (1,2,'Anonymous',0,''),(2,3,'Zoë',1290000000,'sig; with semicolon'),(3,0,'Bob',1290000100,_binary 0x68692074686572653b);
UNLOCK TABLES;
/*!40101 SET CHARACTER_SET_CLIENT=@OLD_CHARACTER_SET_CLIENT */;

-- Dump completed on 2026-12-01 10:00:00

CREATE TABLE `oldbb_acl_groups` (
  `group_id` mediumint(8) UNSIGNED NOT NULL,
  `forum_id` mediumint(8) UNSIGNED NOT NULL,
  `auth_option_id` mediumint(8) UNSIGNED NOT NULL,
  `auth_role_id` mediumint(8) UNSIGNED NOT NULL,
  `auth_setting` tinyint(2) NOT NULL
);
INSERT INTO `oldbb_acl_groups` VALUES (1, 1, 0, 17, 0), (1, 2, 0, 17, 0), (1, 3, 0, 17, 0), (1, 4, 0, 17, 0), (1, 5, 0, 17, 0), (1, 6, 0, 17, 0), (1, 7, 0, 17, 0), (1, 8, 0, 17, 0), (1, 9, 0, 17, 0);
CREATE TABLE `oldbb_acl_options` (
  `auth_option_id` mediumint(8) UNSIGNED NOT NULL,
  `auth_option` varchar(50) NOT NULL
);
INSERT INTO `oldbb_acl_options` VALUES (13, 'f_list'), (20, 'f_read');
CREATE TABLE `oldbb_acl_roles_data` (
  `role_id` mediumint(8) UNSIGNED NOT NULL,
  `auth_option_id` mediumint(8) UNSIGNED NOT NULL,
  `auth_setting` tinyint(2) NOT NULL
);
INSERT INTO `oldbb_acl_roles_data` VALUES (17, 13, 1), (17, 20, 1);
CREATE TABLE `oldbb_user_group` (
  `group_id` mediumint(8) UNSIGNED NOT NULL,
  `user_id` mediumint(8) UNSIGNED NOT NULL,
  `group_leader` tinyint(1) UNSIGNED NOT NULL,
  `user_pending` tinyint(1) UNSIGNED NOT NULL
);
INSERT INTO `oldbb_user_group` VALUES (1, 1, 0, 0);
