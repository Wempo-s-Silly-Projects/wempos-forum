# phpBB Backup Script
# Dump of tables for phpbb_
# DATE : 01-12-2026 10:00:00 GMT
#
# Made-up test data for Wempo's Forum (tests/import-forums*.test.ts).
#
# Table: phpbb_attachments
DROP TABLE IF EXISTS phpbb_attachments;
CREATE TABLE phpbb_attachments (
  attach_id mediumint(8) UNSIGNED NOT NULL auto_increment,
  post_msg_id mediumint(8) UNSIGNED DEFAULT '0' NOT NULL,
  topic_id mediumint(8) UNSIGNED DEFAULT '0' NOT NULL,
  in_message tinyint(1) UNSIGNED DEFAULT '0' NOT NULL,
  poster_id mediumint(8) UNSIGNED DEFAULT '0' NOT NULL,
  is_orphan tinyint(1) UNSIGNED DEFAULT '1' NOT NULL,
  physical_filename varchar(255) DEFAULT '' NOT NULL,
  real_filename varchar(255) DEFAULT '' NOT NULL,
  mimetype varchar(100) DEFAULT '' NOT NULL,
  filesize int(20) UNSIGNED DEFAULT '0' NOT NULL,
  PRIMARY KEY (attach_id),
  KEY post_msg_id (post_msg_id)
) CHARACTER SET `utf8` COLLATE `utf8_bin`;

INSERT INTO phpbb_attachments (attach_id, post_msg_id, topic_id, in_message, poster_id, is_orphan, physical_filename, real_filename, mimetype, filesize) VALUES (1, 5, 2, 0, 2, 0, '2_aa11', 'sunset.png', 'image/png', 20480);
INSERT INTO phpbb_attachments (attach_id, post_msg_id, topic_id, in_message, poster_id, is_orphan, physical_filename, real_filename, mimetype, filesize) VALUES (2, 4, 2, 0, 3, 0, '3_bb22', 'cat &amp; dog.jpg', 'image/jpeg', 10240), (3, 11, 2, 0, 4, 0, '4_cc33', 'notes.zip', 'application/zip', 999), (4, 0, 0, 0, 3, 1, '3_dd44', 'never-posted.png', 'image/png', 50);

# Table: phpbb_config
DROP TABLE IF EXISTS phpbb_config;
CREATE TABLE phpbb_config (
  config_name varchar(255) DEFAULT '' NOT NULL,
  config_value varchar(255) DEFAULT '' NOT NULL,
  PRIMARY KEY (config_name)
) CHARACTER SET `utf8` COLLATE `utf8_bin`;

INSERT INTO phpbb_config (config_name, config_value) VALUES ('sitename', 'Pretend Pals; a test forum'), ('board_contact', 'nobody@example.invalid');

# Table: phpbb_forums
DROP TABLE IF EXISTS phpbb_forums;
CREATE TABLE phpbb_forums (
  forum_id mediumint(8) UNSIGNED NOT NULL auto_increment,
  parent_id mediumint(8) UNSIGNED DEFAULT '0' NOT NULL,
  forum_name varchar(255) DEFAULT '' NOT NULL,
  forum_desc text NOT NULL,
  forum_type tinyint(4) DEFAULT '0' NOT NULL,
  forum_link varchar(255) DEFAULT '' NOT NULL,
  forum_password varchar(255) DEFAULT '' NOT NULL,
  PRIMARY KEY (forum_id)
) CHARACTER SET `utf8` COLLATE `utf8_bin`;

INSERT INTO phpbb_forums (forum_id, parent_id, forum_name, forum_desc, forum_type, forum_link, forum_password) VALUES (1, 0, 'General Stuff', '', 0, '', ''), (2, 1, 'Announcements', 'News from the team', 1, '', ''), (3, 1, 'Chit &amp; chat', '', 1, '', ''), (4, 0, 'Our chat room', '', 2, 'https://chat.example.invalid/', '');

# Table: phpbb_posts
DROP TABLE IF EXISTS phpbb_posts;
CREATE TABLE phpbb_posts (
  post_id mediumint(8) UNSIGNED NOT NULL auto_increment,
  topic_id mediumint(8) UNSIGNED DEFAULT '0' NOT NULL,
  forum_id mediumint(8) UNSIGNED DEFAULT '0' NOT NULL,
  poster_id mediumint(8) UNSIGNED DEFAULT '0' NOT NULL,
  post_time int(11) UNSIGNED DEFAULT '0' NOT NULL,
  post_visibility tinyint(3) DEFAULT '0' NOT NULL,
  post_username varchar(255) DEFAULT '' NOT NULL,
  post_subject varchar(255) DEFAULT '' NOT NULL,
  post_text mediumtext NOT NULL,
  bbcode_uid varchar(8) DEFAULT '' NOT NULL,
  post_edit_time int(11) UNSIGNED DEFAULT '0' NOT NULL,
  PRIMARY KEY (post_id),
  KEY topic_id (topic_id)
) CHARACTER SET `utf8` COLLATE `utf8_bin`;

INSERT INTO phpbb_posts (post_id, topic_id, forum_id, poster_id, post_time, post_visibility, post_username, post_subject, post_text, bbcode_uid, post_edit_time) VALUES (1, 1, 2, 2, 1700000000, 1, '', 'Welcome!', '<r><B><s>[b]</s>Hello &amp; welcome<e>[/b]</e></B> to the <URL url=\"https://example.org/rules\"><s>[url=https://example.org/rules]</s>rules<e>[/url]</e></URL> <E>:)</E><br/>\n<QUOTE author=\"bob\"><s>[quote=bob]</s>old words<e>[/quote]</e></QUOTE>\n<LIST><s>[list]</s><LI><s>[*]</s>one</LI><LI><s>[*]</s>two</LI><e>[/list]</e></LIST>\n<CODE><s>[code]</s>if (a &lt; b) { x(); }<e>[/code]</e></CODE></r>', '2f8xk1qz', 1700000500), (2, 1, 2, 3, 1700000100, 1, '', 'Re: Welcome!', '<r>it\'s me, \"bob\" <I><s>[i]</s>again<e>[/i]</e></I><br/>\nlook: <IMG src=\"https://img.example.org/far.png\"><s>[img]</s>https://img.example.org/far.png<e>[/img]</e></IMG></r>', '2f8xk1qz', 0);
INSERT INTO phpbb_posts (post_id, topic_id, forum_id, poster_id, post_time, post_visibility, post_username, post_subject, post_text, bbcode_uid, post_edit_time) VALUES (3, 1, 2, 1, 1700000200, 1, 'Drive-by Dave', 'Re: Welcome!', '<t>just passing; through</t>', '', 0), (4, 2, 3, 3, 1700001000, 1, '', 'Re: Pics', '<r>my pet <ATTACHMENT filename=\"cat &amp;amp; dog.jpg\" index=\"0\"><s>[attachment=0]</s>cat &amp;amp; dog.jpg<e>[/attachment]</e></ATTACHMENT></r>', 'aa', 0), (5, 2, 3, 2, 1700002000, 1, '', 'Pics', '<r><ATTACHMENT filename=\"sunset.png\" index=\"0\"><s>[attachment=0]</s>sunset.png<e>[/attachment]</e></ATTACHMENT><br/>\nPost your pictures <S><s>[s]</s>here<e>[/s]</e></S> <U><s>[u]</s>please<e>[/u]</e></U></r>', 'aa', 0), (6, 2, 3, 3, 1700003000, 0, '', 'Re: Pics', '<t>spam spam</t>', '', 0), (7, 3, 3, 3, 1700004000, 1, '', 'Hidden', '<t>in a hidden topic</t>', '', 0), (8, 4, 0, 2, 1700005000, 1, '', 'Global', '<t>Server move tonight</t>', '', 0), (9, 99, 3, 3, 1700006000, 1, '', 'Lost', '<t>my topic is gone</t>', '', 0), (10, 2, 3, 3, 1700007000, 1, '', 'Re: Pics', '<t></t>', '', 0), (11, 2, 3, 4, 1700008000, 1, '', 'Re: Pics', '<r>video: <YOUTUBE id=\"abcDEF12345\" url=\"https://www.youtube.com/watch?v=abcDEF12345\">https://www.youtube.com/watch?v=abcDEF12345</YOUTUBE></r>', '', 0);

# Table: phpbb_topics
DROP TABLE IF EXISTS phpbb_topics;
CREATE TABLE phpbb_topics (
  topic_id mediumint(8) UNSIGNED NOT NULL auto_increment,
  forum_id mediumint(8) UNSIGNED DEFAULT '0' NOT NULL,
  topic_title varchar(255) DEFAULT '' NOT NULL,
  topic_type tinyint(3) DEFAULT '0' NOT NULL,
  topic_visibility tinyint(3) DEFAULT '0' NOT NULL,
  topic_first_post_id mediumint(8) UNSIGNED DEFAULT '0' NOT NULL,
  PRIMARY KEY (topic_id)
) CHARACTER SET `utf8` COLLATE `utf8_bin`;

INSERT INTO phpbb_topics (topic_id, forum_id, topic_title, topic_type, topic_visibility, topic_first_post_id) VALUES (1, 2, 'Welcome!', 2, 1, 1), (2, 3, 'Pics &amp; more', 0, 1, 5), (3, 3, 'Hidden', 0, 0, 7), (4, 0, 'Global news', 3, 1, 8);

# Table: phpbb_users
DROP TABLE IF EXISTS phpbb_users;
CREATE TABLE phpbb_users (
  user_id mediumint(8) UNSIGNED NOT NULL auto_increment,
  user_type tinyint(2) DEFAULT '0' NOT NULL,
  username varchar(255) DEFAULT '' NOT NULL,
  username_clean varchar(255) DEFAULT '' NOT NULL,
  user_regdate int(11) UNSIGNED DEFAULT '0' NOT NULL,
  PRIMARY KEY (user_id)
) CHARACTER SET `utf8` COLLATE `utf8_bin`;

INSERT INTO phpbb_users (user_id, user_type, username, username_clean, user_regdate) VALUES (1, 2, 'Anonymous', 'anonymous', 0), (2, 3, 'Admin &amp; Co', 'admin & co', 1690000000), (3, 0, 'bob', 'bob', 1690000100), (4, 2, 'Testbot [Bot]', 'testbot [bot]', 1690000200), (5, 1, 'never_posted', 'never_posted', 1690000300);

CREATE TABLE phpbb_acl_groups (
  group_id mediumint(8) UNSIGNED NOT NULL,
  forum_id mediumint(8) UNSIGNED NOT NULL,
  auth_option_id mediumint(8) UNSIGNED NOT NULL,
  auth_role_id mediumint(8) UNSIGNED NOT NULL,
  auth_setting tinyint(2) NOT NULL
);
INSERT INTO phpbb_acl_groups VALUES (1, 1, 0, 17, 0), (1, 2, 0, 17, 0), (1, 3, 0, 17, 0), (1, 4, 0, 17, 0);
CREATE TABLE phpbb_acl_options (
  auth_option_id mediumint(8) UNSIGNED NOT NULL,
  auth_option varchar(50) NOT NULL
);
INSERT INTO phpbb_acl_options VALUES (13, 'f_list'), (20, 'f_read');
CREATE TABLE phpbb_acl_roles_data (
  role_id mediumint(8) UNSIGNED NOT NULL,
  auth_option_id mediumint(8) UNSIGNED NOT NULL,
  auth_setting tinyint(2) NOT NULL
);
INSERT INTO phpbb_acl_roles_data VALUES (17, 13, 1), (17, 20, 1);
CREATE TABLE phpbb_acl_users (
  user_id mediumint(8) UNSIGNED NOT NULL,
  forum_id mediumint(8) UNSIGNED NOT NULL,
  auth_option_id mediumint(8) UNSIGNED NOT NULL,
  auth_role_id mediumint(8) UNSIGNED NOT NULL,
  auth_setting tinyint(2) NOT NULL
);
CREATE TABLE phpbb_user_group (
  group_id mediumint(8) UNSIGNED NOT NULL,
  user_id mediumint(8) UNSIGNED NOT NULL,
  group_leader tinyint(1) UNSIGNED NOT NULL,
  user_pending tinyint(1) UNSIGNED NOT NULL
);
INSERT INTO phpbb_user_group VALUES (1, 1, 0, 0);
