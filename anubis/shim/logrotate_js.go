// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 ItsWempo

// go-logrotate ships chown() for unix and windows only. WebAssembly has no
// file owners, so this is the same no-op its windows file has.
package logrotate

import "os"

func chown(_ string, _ os.FileInfo) error { return nil }
