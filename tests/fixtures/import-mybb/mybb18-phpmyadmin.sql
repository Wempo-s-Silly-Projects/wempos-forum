-- phpMyAdmin SQL Dump
-- version 5.2.1
-- https://www.phpmyadmin.net/
--
-- Made-up test data for Wempo's Forum (tests/import-mybb*.test.ts).
-- MyBB 1.8 tables (trimmed columns), phpMyAdmin "Export" style.

SET SQL_MODE = "NO_AUTO_VALUE_ON_ZERO";
START TRANSACTION;
SET time_zone = "+00:00";

/*!40101 SET NAMES utf8mb4 */;

-- --------------------------------------------------------

--
-- Table structure for table `mybb_attachments`
--

CREATE TABLE `mybb_attachments` (
  `aid` int(10) UNSIGNED NOT NULL,
  `pid` int(10) UNSIGNED NOT NULL DEFAULT 0,
  `posthash` varchar(50) NOT NULL DEFAULT '',
  `uid` int(10) UNSIGNED NOT NULL DEFAULT 0,
  `filename` varchar(255) NOT NULL DEFAULT '',
  `filetype` varchar(120) NOT NULL DEFAULT '',
  `filesize` int(10) NOT NULL DEFAULT 0,
  `attachname` varchar(255) NOT NULL DEFAULT '',
  `downloads` int(10) UNSIGNED NOT NULL DEFAULT 0,
  `dateuploaded` int(10) UNSIGNED NOT NULL DEFAULT 0,
  `visible` tinyint(1) NOT NULL DEFAULT 0,
  `thumbnail` varchar(120) NOT NULL DEFAULT ''
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

--
-- Dumping data for table `mybb_attachments`
--

INSERT INTO `mybb_attachments` (`aid`, `pid`, `posthash`, `uid`, `filename`, `filetype`, `filesize`, `attachname`, `downloads`, `dateuploaded`, `visible`, `thumbnail`) VALUES
(1, 4, '', 3, 'chart.png', 'image/png', 2048, '202311/post_3_1700001000_aaaa.attach', 2, 1700001000, 1, ''),
(2, 4, '', 3, 'data.zip', 'application/zip', 9000, '202311/post_3_1700001000_bbbb.attach', 0, 1700001000, 1, ''),
(3, 2, '', 2, 'secret.jpg', 'image/jpeg', 100, '202311/post_2_1700000100_cccc.attach', 0, 1700000100, 0, ''),
(4, 0, 'deadbeef', 2, 'never-posted.png', 'image/png', 100, '202311/post_2_0_dddd.attach', 0, 1700000100, 1, '');

-- --------------------------------------------------------

--
-- Table structure for table `mybb_forums`
--

CREATE TABLE `mybb_forumpermissions` (
  `pid` int(10) UNSIGNED NOT NULL,
  `fid` int(10) UNSIGNED NOT NULL DEFAULT 0,
  `gid` int(10) UNSIGNED NOT NULL DEFAULT 0,
  `canview` tinyint(1) NOT NULL DEFAULT 0,
  `canviewthreads` tinyint(1) NOT NULL DEFAULT 0,
  `canonlyviewownthreads` tinyint(1) NOT NULL DEFAULT 0
);

CREATE TABLE `mybb_forums` (
  `fid` smallint(5) UNSIGNED NOT NULL,
  `name` varchar(120) NOT NULL DEFAULT '',
  `description` text NOT NULL,
  `linkto` varchar(180) NOT NULL DEFAULT '',
  `type` char(1) NOT NULL DEFAULT '',
  `pid` smallint(5) UNSIGNED NOT NULL DEFAULT 0,
  `disporder` smallint(5) UNSIGNED NOT NULL DEFAULT 0,
  `active` tinyint(1) NOT NULL DEFAULT 0,
  `password` varchar(50) NOT NULL DEFAULT ''
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT INTO `mybb_forums` (`fid`, `name`, `description`, `linkto`, `type`, `pid`, `disporder`, `active`, `password`) VALUES
(1, 'General & Stuff', '', '', 'c', 0, 1, 1, ''),
(2, 'Chit Chat', 'talk here', '', 'f', 1, 1, 1, ''),
(3, 'News', '', '', 'f', 1, 2, 1, ''),
(4, 'Our Shop', '', 'https://shop.example.org', 'f', 1, 3, 1, '');

-- --------------------------------------------------------

--
-- Table structure for table `mybb_polls`
--

CREATE TABLE `mybb_polls` (
  `pid` int(10) UNSIGNED NOT NULL,
  `tid` int(10) UNSIGNED NOT NULL DEFAULT 0,
  `question` varchar(200) NOT NULL DEFAULT '',
  `options` text NOT NULL,
  `votes` text NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT INTO `mybb_polls` (`pid`, `tid`, `question`, `options`, `votes`) VALUES
(1, 2, 'Do you like it?', 'Yes||~|~||No', '3||~|~||1');

-- --------------------------------------------------------

--
-- Table structure for table `mybb_posts`
--

CREATE TABLE `mybb_posts` (
  `pid` int(10) UNSIGNED NOT NULL,
  `tid` int(10) UNSIGNED NOT NULL DEFAULT 0,
  `replyto` int(10) UNSIGNED NOT NULL DEFAULT 0,
  `fid` smallint(5) UNSIGNED NOT NULL DEFAULT 0,
  `subject` varchar(120) NOT NULL DEFAULT '',
  `uid` int(10) UNSIGNED NOT NULL DEFAULT 0,
  `username` varchar(80) NOT NULL DEFAULT '',
  `dateline` int(10) UNSIGNED NOT NULL DEFAULT 0,
  `message` text NOT NULL,
  `ipaddress` varbinary(16) NOT NULL DEFAULT '',
  `edituid` int(10) UNSIGNED NOT NULL DEFAULT 0,
  `edittime` int(10) UNSIGNED NOT NULL DEFAULT 0,
  `visible` tinyint(1) NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

--
-- Dumping data for table `mybb_posts`
--

INSERT INTO `mybb_posts` (`pid`, `tid`, `replyto`, `fid`, `subject`, `uid`, `username`, `dateline`, `message`, `ipaddress`, `edituid`, `edittime`, `visible`) VALUES
(1, 1, 0, 2, 'Hello world', 1, 'Admin', 1700000000, '[b]Welcome[/b] to [url=https://example.org]the site[/url]\r\n[list]\r\n[*]one\r\n[*]two\r\n[/list]', 0x7f000001, 1, 1700000500, 1),
(2, 1, 1, 2, 'RE: Hello world', 2, 'Bob', 1700000100, '[quote=\'Admin\' pid=\'1\' dateline=\'1700000000\']Welcome[/quote]\nthanks [i]a lot[/i] [img]https://img.example.org/x.png[/img]', 0x7f000001, 0, 0, 1),
(3, 1, 1, 2, 'RE: Hello world', 0, 'Drive-by', 1700000200, '[quote=\'Bob\' pid=\'2\' dateline=\'1700000100\']thanks[/quote]\n[s]me[/s] too [video=youtube]https://www.youtube.com/watch?v=abc123[/video]', 0x7f000001, 0, 0, 1),
(4, 2, 0, 3, 'Big news', 3, 'Banned Bert', 1700001000, '[size=large][color=red]Big[/color][/size] [u]day[/u] [align=center]centred[/align]\n[code]x < y[/code]', '', 0, 0, 1),
(5, 2, 4, 3, 'RE: Big news', 2, 'Bob', 1700001100, '', '', 0, 0, 1),
(6, 3, 0, 2, 'Hidden thread', 2, 'Bob', 1700001200, 'nobody sees this', '', 0, 0, 1),
(7, 1, 1, 2, 'RE: Hello world', 2, 'Bob', 1700000300, 'deleted words', '', 0, 0, -1),
(8, 5, 0, 2, 'Waiting room', 2, 'Bob', 1700002000, 'needs approval', '', 0, 0, 0),
(9, 5, 8, 2, 'RE: Waiting room', 1, 'Admin', 1700002100, 'reply survives', '', 0, 0, 1),
(10, 99, 0, 2, 'Lost', 1, 'Admin', 1700003000, 'thread row gone', '', 0, 0, 1);

-- --------------------------------------------------------

--
-- Table structure for table `mybb_threads`
--

CREATE TABLE `mybb_threads` (
  `tid` int(10) UNSIGNED NOT NULL,
  `fid` smallint(5) UNSIGNED NOT NULL DEFAULT 0,
  `subject` varchar(120) NOT NULL DEFAULT '',
  `uid` int(10) UNSIGNED NOT NULL DEFAULT 0,
  `dateline` int(10) UNSIGNED NOT NULL DEFAULT 0,
  `firstpost` int(10) UNSIGNED NOT NULL DEFAULT 0,
  `poll` int(10) UNSIGNED NOT NULL DEFAULT 0,
  `closed` varchar(30) NOT NULL DEFAULT '',
  `sticky` tinyint(1) NOT NULL DEFAULT 0,
  `visible` tinyint(1) NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT INTO `mybb_threads` (`tid`, `fid`, `subject`, `uid`, `dateline`, `firstpost`, `poll`, `closed`, `sticky`, `visible`) VALUES
(1, 2, 'Hello world', 1, 1700000000, 1, 0, '1', 1, 1),
(2, 3, 'Big news', 3, 1700001000, 4, 1, '', 0, 1),
(3, 2, 'Hidden thread', 2, 1700001200, 6, 0, '', 0, -1),
(4, 2, 'Hello world', 1, 1700000000, 1, 0, 'moved|1', 0, 1),
(5, 2, 'Waiting room', 2, 1700002000, 8, 0, '', 0, 1);

-- --------------------------------------------------------

--
-- Table structure for table `mybb_users`
--

CREATE TABLE `mybb_usergroups` (
  `gid` smallint(5) UNSIGNED NOT NULL,
  `title` varchar(120) NOT NULL DEFAULT '',
  `canview` tinyint(1) NOT NULL DEFAULT 0,
  `canviewthreads` tinyint(1) NOT NULL DEFAULT 0
);
INSERT INTO `mybb_usergroups` (`gid`, `title`, `canview`, `canviewthreads`) VALUES
(1, 'Guests', 1, 1),
(2, 'Registered', 1, 1);

CREATE TABLE `mybb_users` (
  `uid` int(10) UNSIGNED NOT NULL,
  `username` varchar(120) NOT NULL DEFAULT '',
  `password` varchar(120) NOT NULL DEFAULT '',
  `salt` varchar(10) NOT NULL DEFAULT '',
  `loginkey` varchar(50) NOT NULL DEFAULT '',
  `email` varchar(220) NOT NULL DEFAULT '',
  `usergroup` smallint(5) UNSIGNED NOT NULL DEFAULT 0,
  `regdate` int(10) UNSIGNED NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT INTO `mybb_users` (`uid`, `username`, `password`, `salt`, `loginkey`, `email`, `usergroup`, `regdate`) VALUES
(1, 'Admin', '0123456789abcdef0123456789abcdef', 'Ab3dEf7h', 'k1', 'admin@example.invalid', 4, 1600000000),
(2, 'Bob', '$2y$10$fake-test-hash-abcdef', '', 'k2', 'bob@example.invalid', 2, 1600000100),
(3, 'Banned Bert', 'fedcba9876543210fedcba9876543210', 'zzzz9999', 'k3', 'bert@example.invalid', 7, 1600000200),
(4, 'Lurker', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'qqqq1111', 'k4', 'lurk@example.invalid', 2, 1600000300);

COMMIT;
