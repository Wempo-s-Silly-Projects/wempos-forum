// Copyright 2026 ItsWempo
//
// This file is part of Wempo's Forum.
//
// Wempo's Forum is free software: you can redistribute it and/or modify it
// under the terms of the GNU Affero General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// This program is distributed in the hope that it will be useful, but
// WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU Affero General Public License for more details.
//
// You should have received a copy of the
// GNU Affero General Public License along with this program.  If not,
// see <https://www.gnu.org/licenses/>.
// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 ItsWempo

//! "Download my data": the same ZIP as `public/js/members/account.js` makes.
//! Everything the forum answers is in data.json, the parts people look for have
//! a file of their own, and the member's own pictures come along. It's put
//! together in a file only this user can read, and that file goes away with the
//! last `Export` of it.

use std::io::Write;
use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use serde_json::{json, Value};
use tempfile::{NamedTempFile, TempPath};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipWriter};

use crate::error::ForumError;
use crate::picture::{self, Picture};

const FILE_NAME: &str = "wempos-forum-data.zip";
/// What a file is called until somebody says where it goes.
pub const PREFIX: &str = "wempos-forum-data-";

const LEFT_BEHIND: Duration = Duration::from_secs(24 * 60 * 60);

#[derive(Debug, Clone)]
pub struct Export {
    /// What to call it.
    pub name: String,
    /// So many pictures couldn't be loaded.
    pub missing: u64,
    file: Arc<TempPath>,
}

impl Export {
    /// A picture the app made.
    pub(crate) fn of(picture: &Picture) -> Result<Self, ForumError> {
        let mut file = temporary()?;
        file.write_all(&picture.bytes).map_err(not_written)?;
        Ok(Self {
            name: picture.name.clone(),
            missing: 0,
            file: Arc::new(file.into_temp_path()),
        })
    }

    /// Copy it from here. It's gone when this `Export` is.
    pub fn path(&self) -> &Path {
        &self.file
    }
}

/// Puts it there, all of it or nothing: what had that name stays until it's done.
pub fn put(export: &Export, there: &Path) -> std::io::Result<()> {
    let folder = there.parent().unwrap_or_else(|| Path::new("."));
    let mut file = tempfile::Builder::new()
        .prefix(PREFIX)
        .tempfile_in(folder)?;
    std::io::copy(&mut std::fs::File::open(export.path())?, &mut file)?;
    file.persist(there).map(drop).map_err(|error| error.error)
}

/// Files of an app that was stopped before it could remove them. A younger one
/// may belong to another window that's still open.
pub fn clean_up(folder: &Path) -> std::io::Result<()> {
    for file in std::fs::read_dir(folder)? {
        let file = file?;
        let name = file.file_name();
        let is_ours = name
            .to_str()
            .is_some_and(|name| name.starts_with(PREFIX) && name.ends_with(".zip"));
        if !is_ours {
            continue;
        }
        let changed = file.metadata()?.modified()?;
        if changed.elapsed().is_ok_and(|age| age > LEFT_BEHIND) {
            std::fs::remove_file(file.path())?;
        }
    }
    Ok(())
}

impl PartialEq for Export {
    fn eq(&self, other: &Self) -> bool {
        Arc::ptr_eq(&self.file, &other.file)
    }
}

/// The files with words in them.
fn texts(data: &Value) -> [(&'static str, Value); 6] {
    let posts = |replies: bool| {
        let posts = data["posts"].as_array().into_iter().flatten();
        let posts = posts.filter(|post| post["parentId"].is_null() != replies);
        posts.cloned().collect::<Value>()
    };
    let list = |name: &str| match &data[name] {
        Value::Null => json!([]),
        list => list.clone(),
    };
    let profile = json!({ "profile": data["profile"], "settings": data["settings"] });
    [
        ("data.json", data.clone()),
        ("profile.json", profile),
        ("posts.json", posts(false)),
        ("replies.json", posts(true)),
        ("chat-messages.json", list("chatMessages")),
        ("direct-messages.json", list("directMessages")),
    ]
}

fn is_upload(id: &str) -> bool {
    let parts: Vec<usize> = id.split('-').map(str::len).collect();
    let letters = |letter: char| matches!(letter, '-' | '0'..='9' | 'a'..='f');
    parts == [8, 4, 4, 4, 12] && id.chars().all(letters)
}

fn extension(kind: Option<&str>) -> &'static str {
    match kind {
        Some("image/png") => ".png",
        Some("image/jpeg") => ".jpg",
        Some("image/webp") => ".webp",
        Some("image/gif") => ".gif",
        Some("application/x-poly-world") => ".poly",
        _ => ".img",
    }
}

/// The member's own pictures and nothing else: where they are, and what they're
/// called in the file. The avatar gets its ending when it's here.
pub(crate) fn pictures(data: &Value) -> Vec<(String, String)> {
    let uploads = data["uploads"].as_array().into_iter().flatten();
    let mut all: Vec<(String, String)> = uploads
        .filter_map(|upload| {
            let id = upload["id"].as_str().filter(|id| is_upload(id))?;
            let name = format!("images/uploads/{id}{}", extension(upload["mime"].as_str()));
            Some((format!("/api/attachments/{id}"), name))
        })
        .collect();
    let profile = &data["profile"];
    let has_face = profile["avatarStatus"]
        .as_str()
        .is_some_and(|it| !it.is_empty());
    if let Some(id) = profile["id"].as_i64().filter(|id| *id > 0 && has_face) {
        all.push((format!("/api/avatars/{id}"), "images/avatar".to_owned()));
    }
    all
}

/// The file while it's being put together. Everything in it is as it came: the
/// pictures don't get smaller, and the words aren't many.
pub(crate) struct Writer {
    zip: ZipWriter<std::fs::File>,
    file: TempPath,
}

fn not_written(error: impl std::fmt::Display) -> ForumError {
    ForumError::Server(format!("couldn't write the file: {error}"))
}

/// `clean_up` knows it by its name.
fn temporary() -> Result<NamedTempFile, ForumError> {
    let mut named = tempfile::Builder::new();
    named
        .prefix(PREFIX)
        .suffix(".zip")
        .tempfile()
        .map_err(not_written)
}

impl Writer {
    pub(crate) fn new(data: &Value) -> Result<Self, ForumError> {
        let (open, file) = temporary()?.into_parts();
        let zip = ZipWriter::new(open);
        let mut writer = Self { zip, file };
        for (name, content) in texts(data) {
            let text = serde_json::to_vec_pretty(&content).map_err(not_written)?;
            writer.add(name, &text)?;
        }
        Ok(writer)
    }

    pub(crate) fn add(&mut self, name: &str, bytes: &[u8]) -> Result<(), ForumError> {
        let as_is = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
        self.zip.start_file(name, as_is).map_err(not_written)?;
        self.zip.write_all(bytes).map_err(not_written)
    }

    pub(crate) fn add_picture(&mut self, name: &str, bytes: &[u8]) -> Result<(), ForumError> {
        if name.ends_with("/avatar") {
            return self.add(&format!("{name}{}", extension(picture::kind(bytes))), bytes);
        }
        self.add(name, bytes)
    }

    pub(crate) fn finish(self, missing: u64) -> Result<Export, ForumError> {
        self.zip.finish().map_err(not_written)?;
        let file = Arc::new(self.file);
        let name = FILE_NAME.to_owned();
        Ok(Export {
            name,
            missing,
            file,
        })
    }
}

#[cfg(test)]
mod tests {
    use std::time::SystemTime;

    use super::*;

    #[test]
    fn it_gets_there_whole_and_old_ones_go() {
        let folder = tempfile::tempdir().expect("a folder");
        let there = folder.path().join("mine.zip");
        std::fs::write(&there, "what was here").expect("written");
        let export = Writer::new(&json!({}))
            .and_then(|it| it.finish(0))
            .expect("a file");
        put(&export, &there).expect("put there");
        let zip = std::fs::read(export.path()).expect("still here");
        assert_eq!(std::fs::read(&there).expect("a file"), zip);
        assert!(put(&export, &folder.path().join("no/such.zip")).is_err());

        let old = folder.path().join(format!("{PREFIX}old.zip"));
        let young = folder.path().join(format!("{PREFIX}young.zip"));
        std::fs::write(&young, "").expect("written");
        let file = std::fs::File::create(&old).expect("written");
        let then = SystemTime::now() - 2 * LEFT_BEHIND;
        file.set_modified(then).expect("older");
        clean_up(folder.path()).expect("cleaned");
        assert!(!old.exists() && young.exists() && there.exists());
    }
    use std::io::Read;

    const ID: &str = "0a1b2c3d-1111-2222-3333-0123456789ab";

    fn data() -> Value {
        json!({
            "profile": { "id": 7, "username": "moss", "avatarStatus": "approved" },
            "settings": { "theme": "dark" },
            "posts": [{ "id": 1, "parentId": null }, { "id": 2, "parentId": 1 }],
            "uploads": [
                { "id": ID, "mime": "image/png" },
                { "id": "../../me", "mime": "image/png" },
            ],
        })
    }

    #[test]
    fn it_has_the_words_and_the_pictures() {
        let mut writer = Writer::new(&data()).unwrap();
        writer
            .add_picture("images/avatar", b"GIF89a and more")
            .unwrap();
        let export = writer.finish(1).unwrap();
        let path = export.path().to_owned();
        let mut zip = zip::ZipArchive::new(std::fs::File::open(&path).unwrap()).unwrap();
        let mut read = |name: &str| {
            let mut text = String::new();
            let mut file = zip.by_name(name).unwrap();
            file.read_to_string(&mut text).unwrap();
            text
        };
        let json = |text: String| serde_json::from_str::<Value>(&text).unwrap();
        assert_eq!(json(read("data.json")), data());
        assert_eq!(json(read("profile.json"))["settings"]["theme"], "dark");
        assert_eq!(json(read("posts.json"))[0]["id"], 1);
        assert_eq!(json(read("replies.json"))[0]["id"], 2);
        assert_eq!(json(read("chat-messages.json")), json!([]));
        assert_eq!(read("images/avatar.gif"), "GIF89a and more");
        drop(export);
        assert!(!path.exists(), "nothing stays behind");
    }

    #[test]
    fn only_own_pictures_and_never_another_address() {
        let all = pictures(&data());
        let addresses: Vec<&str> = all.iter().map(|(address, _)| address.as_str()).collect();
        assert_eq!(
            addresses,
            [&format!("/api/attachments/{ID}"), "/api/avatars/7"]
        );
        assert_eq!(all[0].1, format!("images/uploads/{ID}.png"));
        assert_eq!(pictures(&json!({})), []);
    }
}
